import sharp from 'sharp';

import { getPrisma } from '../prisma';
import { parseList, serialiseProduct } from '../serializers';
import type { StoreProduct } from '../types';
import { analyseImage, groqIsConfigured, type ImageAnalysis } from './groq';
import { indexProduct, needsIndexing, storedSignatures } from './product-index';
import { rankProducts } from './rank';
import { compareSignatures, computeSignature, type ImageSignature } from './signature';

/** Products fingerprinted during a search before answering; the rest wait. */
const inlineIndexLimit = 8;
const inlineIndexBudgetMs = 5_000;
const maxCatalogSize = 500;

export type VisualSearchResult = {
  engine: 'hybrid' | 'visual';
  analysis: {
    isProduct: boolean;
    label: string;
    category: string | null;
    colors: string[];
  } | null;
  products: Array<StoreProduct & { matchScore: number }>;
  /** Products still waiting for fingerprints; they are processed after the response. */
  pendingIndex: number;
};

/** A smaller JPEG for the vision model: enough detail, fewer bytes to send. */
function toModelJpeg(bytes: Uint8Array) {
  return sharp(bytes, { failOn: 'none', limitInputPixels: 50_000_000 })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize(768, 768, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 80 })
    .toBuffer();
}

function bestMatch(query: ImageSignature, signatures: ImageSignature[] | null) {
  if (!signatures || signatures.length === 0) return null;
  return Math.max(...signatures.map((signature) => compareSignatures(query, signature).total));
}

function summarise(analysis: ImageAnalysis | null): VisualSearchResult['analysis'] {
  if (!analysis) return null;
  const label = analysis.itemType || analysis.keywords[0] || analysis.category || '';
  return {
    isProduct: analysis.isProduct,
    label: label ? label.charAt(0).toUpperCase() + label.slice(1) : '',
    category: analysis.category,
    colors: analysis.colors,
  };
}

/**
 * Finds catalog products that look like the photo. Throws
 * UnreadableImageError when the bytes are not a decodable image.
 */
export async function visualSearch(bytes: Uint8Array, { limit = 12 } = {}): Promise<VisualSearchResult> {
  const productsPromise = getPrisma().product.findMany({
    where: { isArchived: false },
    include: { visualIndex: true },
    orderBy: { id: 'asc' },
    take: maxCatalogSize,
  });
  const signaturePromise = computeSignature(bytes);
  // Keep the promise handled even if fingerprinting fails first.
  productsPromise.catch(() => undefined);

  const analysisPromise = groqIsConfigured()
    ? Promise.all([toModelJpeg(bytes), productsPromise])
        .then(([jpeg, products]) =>
          analyseImage(jpeg, Array.from(new Set(products.map((product) => product.category))).sort()),
        )
        .catch(() => null)
    : Promise.resolve(null);

  const query = await signaturePromise;
  const products = await productsPromise;

  // Fingerprint a few products that have none yet while the model works, so
  // a new catalog still gets visual results on its first search.
  const signatures = new Map<number, ImageSignature[] | null>(
    products.map((product) => [product.id, storedSignatures(product)]),
  );
  const pending = products.filter((product) => needsIndexing(product));
  const startedAt = Date.now();
  let processed = 0;
  while (
    processed < Math.min(pending.length, inlineIndexLimit) &&
    Date.now() - startedAt < inlineIndexBudgetMs
  ) {
    const batch = pending.slice(processed, Math.min(processed + 4, inlineIndexLimit));
    processed += batch.length;
    const results = await Promise.all(batch.map((product) => indexProduct(product)));
    batch.forEach((product, index) => signatures.set(product.id, results[index]));
  }

  const analysis = await analysisPromise;
  const ranked = rankProducts(
    products.map((product) => ({
      product: {
        id: product.id,
        name: product.name,
        category: product.category,
        description: product.description,
        tags: parseList(product.tags),
        colors: parseList(product.colors),
        record: product,
      },
      visual: bestMatch(query, signatures.get(product.id) ?? null),
    })),
    analysis,
    { limit },
  );

  return {
    engine: analysis ? 'hybrid' : 'visual',
    analysis: summarise(analysis),
    products: ranked.map(({ product, score }) => ({
      ...serialiseProduct(product.record),
      matchScore: score,
    })),
    pendingIndex: pending.length - processed,
  };
}

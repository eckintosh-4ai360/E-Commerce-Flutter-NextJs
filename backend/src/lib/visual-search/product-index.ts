import type { Product, ProductVisualIndex } from '@prisma/client';

import { getPrisma } from '../prisma';
import { parseList } from '../serializers';
import { loadProductImage } from './image-source';
import {
  computeSignature,
  isImageSignature,
  SIGNATURE_VERSION,
  type ImageSignature,
} from './signature';

/** The main photo plus the first extra photo, which is often another angle. */
const photosPerProduct = 2;

type IndexableProduct = Pick<Product, 'id' | 'imagePath' | 'galleryImages'> & {
  visualIndex: ProductVisualIndex | null;
};

export function indexedImagePaths(product: Pick<Product, 'imagePath' | 'galleryImages'>) {
  return Array.from(
    new Set([product.imagePath, ...parseList(product.galleryImages)].map((value) => value.trim())),
  )
    .filter(Boolean)
    .slice(0, photosPerProduct);
}

function sameList(a: string[], b: string[]) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/**
 * The fingerprints stored for a product, or null when they are missing or
 * were computed from photos the product no longer uses. An empty list means
 * the photos were tried and could not be read.
 */
export function storedSignatures(product: IndexableProduct): ImageSignature[] | null {
  const index = product.visualIndex;
  if (!index || index.version !== SIGNATURE_VERSION) {
    return null;
  }
  if (!sameList(parseList(index.sources), indexedImagePaths(product))) {
    return null;
  }
  try {
    const images: unknown = JSON.parse(index.images);
    return Array.isArray(images) ? images.filter(isImageSignature) : null;
  } catch {
    return null;
  }
}

/**
 * Products whose photos could not be read are retried only when the caller
 * asks, and only if that failure is older than `retryFailedBefore`, so a
 * rebuild that runs in several requests tries each broken photo once.
 */
export function needsIndexing(
  product: IndexableProduct,
  { retryFailedBefore }: { retryFailedBefore?: Date } = {},
) {
  const signatures = storedSignatures(product);
  if (signatures === null) return true;
  return (
    signatures.length === 0 &&
    retryFailedBefore !== undefined &&
    product.visualIndex !== null &&
    product.visualIndex.updatedAt < retryFailedBefore
  );
}

/** Computes and saves the fingerprints of one product's photos. */
export async function indexProduct(product: Pick<Product, 'id' | 'imagePath' | 'galleryImages'>) {
  const sources = indexedImagePaths(product);
  const images: ImageSignature[] = [];
  for (const source of sources) {
    try {
      images.push(await computeSignature(await loadProductImage(source)));
    } catch (error) {
      console.warn(`[visual-search] Could not fingerprint ${source} for product ${product.id}`, error);
    }
  }

  const data = {
    version: SIGNATURE_VERSION,
    sources: JSON.stringify(sources),
    images: JSON.stringify(images),
  };
  try {
    await getPrisma().productVisualIndex.upsert({
      where: { productId: product.id },
      create: { productId: product.id, ...data },
      update: data,
    });
  } catch (error) {
    // The product may have been deleted while its photos were processed.
    console.warn(`[visual-search] Could not save fingerprints for product ${product.id}`, error);
    return null;
  }
  return images;
}

/** Re-fingerprints one product, looked up fresh so its latest photos are used. */
export async function reindexProductById(id: number) {
  const product = await getPrisma().product.findUnique({
    where: { id },
    select: { id: true, imagePath: true, galleryImages: true, isArchived: true },
  });
  if (product && !product.isArchived) {
    await indexProduct(product);
  }
}

/**
 * Fingerprints products that have none, or stale ones, a few at a time until
 * the limit or the time budget runs out.
 */
export async function indexPendingProducts({
  limit,
  budgetMs,
  retryFailedBefore,
  concurrency = 4,
}: {
  limit: number;
  budgetMs: number;
  retryFailedBefore?: Date;
  concurrency?: number;
}) {
  const startedAt = Date.now();
  const products = await getPrisma().product.findMany({
    where: { isArchived: false },
    select: { id: true, imagePath: true, galleryImages: true, visualIndex: true },
    orderBy: { id: 'asc' },
  });
  const pending = products.filter((product) => needsIndexing(product, { retryFailedBefore }));

  let indexed = 0;
  let failed = 0;
  let next = 0;
  while (next < pending.length && indexed + failed < limit && Date.now() - startedAt < budgetMs) {
    const batch = pending.slice(next, Math.min(next + concurrency, next + limit - indexed - failed));
    next += batch.length;
    const results = await Promise.all(batch.map((product) => indexProduct(product)));
    for (const images of results) {
      if (images && images.length > 0) indexed += 1;
      else failed += 1;
    }
  }

  return {
    total: products.length,
    indexed,
    failed,
    remaining: pending.length - next,
  };
}

let backgroundRun: Promise<unknown> | null = null;

/**
 * Fingerprints waiting products after a response has been sent. One run at a
 * time per server instance, so a burst of searches does not repeat the work.
 */
export function indexPendingInBackground() {
  if (!backgroundRun) {
    backgroundRun = indexPendingProducts({ limit: 60, budgetMs: 45_000 })
      .catch((error) => console.error('[visual-search] Background indexing failed', error))
      .finally(() => {
        backgroundRun = null;
      });
  }
  return backgroundRun;
}

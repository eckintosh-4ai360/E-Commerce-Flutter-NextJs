import type { ImageAnalysis } from './groq';

/** The product fields ranking reads; tags and colors are already parsed. */
export type RankableProduct = {
  id: number;
  name: string;
  category: string;
  description: string;
  tags: string[];
  colors: string[];
};

export type RankedProduct<P extends RankableProduct> = {
  product: P;
  score: number;
  visual: number | null;
  semantic: number | null;
};

const stopwords = new Set([
  'a', 'an', 'and', 'the', 'for', 'with', 'of', 'in', 'on', 'to', 'by', 'or',
  'item', 'product', 'style', 'stylish', 'new', 'quality', 'premium', 'classic',
]);

/** Lowercase words, without stopwords, with plurals folded (watches → watch). */
export function terms(text: string) {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 2 && !stopwords.has(word))
    .map((word) => {
      if (word.length <= 3 || word.endsWith('ss')) return word;
      if (/(ches|shes|sses|xes)$/.test(word)) return word.slice(0, -2);
      if (word.endsWith('s')) return word.slice(0, -1);
      return word;
    });
}

/**
 * How well a product's listing matches what the model saw, from 0 to 1:
 * the right category, the item's name and keywords appearing in the listing,
 * and a listed color that matches.
 */
export function semanticScore(product: RankableProduct, analysis: ImageAnalysis) {
  const parts: Array<{ weight: number; score: number }> = [];

  if (analysis.category) {
    parts.push({
      weight: 0.45,
      score: product.category.trim().toLowerCase() === analysis.category.toLowerCase() ? 1 : 0,
    });
  }

  // The item's own name counts double; keywords add synonyms and details.
  const wanted = new Map<string, number>();
  for (const term of terms(analysis.keywords.join(' '))) wanted.set(term, 1);
  for (const term of terms(analysis.itemType)) wanted.set(term, 2);
  if (wanted.size > 0) {
    const strong = new Set(terms([product.name, product.category, ...product.tags].join(' ')));
    const weak = new Set(terms(product.description));
    let found = 0;
    let possible = 0;
    for (const [term, weight] of wanted) {
      possible += weight;
      if (strong.has(term)) found += weight;
      else if (weak.has(term)) found += weight * 0.5;
    }
    // Two or three matching words already mean a strong match.
    parts.push({ weight: 0.4, score: Math.min(1, (found / possible) * 2) });
  }

  if (analysis.colors.length > 0 && product.colors.length > 0) {
    const listed = new Set(terms(product.colors.join(' ')));
    parts.push({
      weight: 0.15,
      score: analysis.colors.some((color) => terms(color).some((term) => listed.has(term))) ? 1 : 0,
    });
  }

  const weight = parts.reduce((sum, part) => sum + part.weight, 0);
  return weight > 0 ? parts.reduce((sum, part) => sum + part.weight * part.score, 0) / weight : 0;
}

/** What an unrelated product typically scores visually; used when a product has no fingerprint yet. */
const unknownVisual = 0.3;

/**
 * Orders products by visual similarity, blended with the listing match when
 * the photo was analysed. Results well below the best match are dropped, but
 * a few are always kept so the shopper has something to look at.
 */
export function rankProducts<P extends RankableProduct>(
  candidates: Array<{ product: P; visual: number | null }>,
  analysis: ImageAnalysis | null,
  { limit = 12, minimum = 4 } = {},
): RankedProduct<P>[] {
  const scored = candidates
    .map(({ product, visual }): RankedProduct<P> | null => {
      if (!analysis) {
        return visual === null ? null : { product, score: visual, visual, semantic: null };
      }
      const semantic = semanticScore(product, analysis);
      const score = 0.5 * (visual ?? unknownVisual) + 0.5 * semantic;
      return { product, score, visual, semantic };
    })
    .filter((item): item is RankedProduct<P> => item !== null)
    .sort((a, b) => b.score - a.score || a.product.id - b.product.id);

  const best = scored[0]?.score ?? 0;
  return scored
    .filter((item, index) => index < minimum || item.score >= best * 0.6)
    .slice(0, limit)
    .map((item) => ({ ...item, score: Math.round(item.score * 1000) / 1000 }));
}

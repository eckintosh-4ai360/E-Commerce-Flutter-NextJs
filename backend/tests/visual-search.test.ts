import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import sharp from 'sharp';

import { analyseImage, matchCategory, parseAnalysis, type ImageAnalysis } from '@/lib/visual-search/groq';
import { detectImageType, smallCloudinaryUrl } from '@/lib/visual-search/image-source';
import { indexedImagePaths, needsIndexing, storedSignatures } from '@/lib/visual-search/product-index';
import { rankProducts, semanticScore, terms, type RankableProduct } from '@/lib/visual-search/rank';
import {
  compareSignatures,
  computeSignature,
  isImageSignature,
  SIGNATURE_VERSION,
  UnreadableImageError,
} from '@/lib/visual-search/signature';

const productPhoto = (name: string) =>
  readFileSync(path.join(process.cwd(), 'public', 'products', name));

const catalogPhotos = [
  'chic-crossbody.jpg',
  'classic-shoulder-bag.jpg',
  'ladies-top.jpg',
  'luxury-watch.jpg',
  'modern-satchel.jpg',
  'premium-leather-tote.jpg',
  'premium-slippers.jpg',
  'sporty-jersey.jpg',
];

test('a cropped, recompressed photo on a new background finds its product first', async () => {
  const catalog = await Promise.all(
    catalogPhotos.map(async (name) => ({ name, signature: await computeSignature(productPhoto(name)) })),
  );

  for (const name of catalogPhotos) {
    const original = productPhoto(name);
    const { width = 0, height = 0 } = await sharp(original).metadata();
    // Roughly what a shopper's own photo or screenshot looks like.
    const shopperPhoto = await sharp(original)
      .extract({
        left: Math.round(width * 0.08),
        top: Math.round(height * 0.06),
        width: Math.round(width * 0.84),
        height: Math.round(height * 0.86),
      })
      .resize(300, 300, { fit: 'contain', background: '#9a9a9a' })
      .extend({ top: 40, bottom: 40, left: 40, right: 40, background: '#8f8a84' })
      .modulate({ brightness: 0.92 })
      .jpeg({ quality: 55 })
      .toBuffer();

    const query = await computeSignature(shopperPhoto);
    const ranked = catalog
      .map((item) => ({ name: item.name, score: compareSignatures(query, item.signature).total }))
      .sort((a, b) => b.score - a.score);
    assert.equal(ranked[0].name, name, `expected ${name} first, got ${JSON.stringify(ranked.slice(0, 3))}`);
  }
});

test('the same photo scores as a near-exact match and unrelated photos score lower', async () => {
  const watch = await computeSignature(productPhoto('luxury-watch.jpg'));
  const watchAgain = await computeSignature(
    await sharp(productPhoto('luxury-watch.jpg')).resize(160).webp({ quality: 50 }).toBuffer(),
  );
  const slippers = await computeSignature(productPhoto('premium-slippers.jpg'));

  assert.ok(compareSignatures(watch, watchAgain).total >= 0.95);
  assert.ok(compareSignatures(watch, slippers).total < 0.5);
  assert.equal(compareSignatures(watch, watch).total, 1);
});

test('signatures survive a JSON round trip and reject malformed data', async () => {
  const signature = await computeSignature(productPhoto('sporty-jersey.jpg'));
  assert.ok(isImageSignature(JSON.parse(JSON.stringify(signature))));
  assert.equal(isImageSignature({ ...signature, color: [1, 2, 3] }), false);
  assert.equal(isImageSignature({ ...signature, hash: 'not-a-hash' }), false);
  assert.equal(isImageSignature(null), false);
});

test('plain single-color images and transparent PNGs are handled', async () => {
  const plain = await sharp({
    create: { width: 50, height: 50, channels: 3, background: '#cc2200' },
  }).png().toBuffer();
  const transparent = await sharp({
    create: { width: 80, height: 40, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  }).png().toBuffer();

  assert.ok(isImageSignature(await computeSignature(plain)));
  assert.ok(isImageSignature(await computeSignature(transparent)));
});

test('unreadable bytes raise UnreadableImageError', async () => {
  const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02, 0x03]);
  await assert.rejects(computeSignature(fakeJpeg), UnreadableImageError);
});

test('image types are detected from their bytes', () => {
  assert.equal(detectImageType(productPhoto('luxury-watch.jpg')), 'jpeg');
  assert.equal(detectImageType(Buffer.from('89504e470d0a1a0a0000', 'hex')), 'png');
  assert.equal(detectImageType(Buffer.from('RIFF0000WEBPVP8 ', 'latin1')), 'webp');
  assert.equal(detectImageType(Buffer.from('0000001c66747970617669660000', 'hex')), 'avif');
  assert.equal(detectImageType(Buffer.from('0000001c66747970686569630000', 'hex')), null);
  assert.equal(detectImageType(Buffer.from('<svg></svg>')), null);
});

test('Cloudinary photos are requested small; other hosts are left alone', () => {
  assert.equal(
    smallCloudinaryUrl(new URL('https://res.cloudinary.com/demo/image/upload/v1/globacart-gh/products/bag.jpg')).toString(),
    'https://res.cloudinary.com/demo/image/upload/c_limit,w_384,h_384,f_jpg,q_80/v1/globacart-gh/products/bag.jpg',
  );
  assert.equal(
    smallCloudinaryUrl(new URL('https://example.com/image/upload/bag.jpg')).toString(),
    'https://example.com/image/upload/bag.jpg',
  );
});

test('model replies are parsed leniently and categories must exist in the store', () => {
  const categories = ['Bags', 'Watches', 'Clothing'];
  const analysis = parseAnalysis(
    '```json\n{"isProduct": true, "category": "bags", "itemType": "Crossbody Bag", "colors": ["Brown", 4], "keywords": ["handbag", "leather"], "description": "A brown bag."}\n```',
    categories,
  );
  assert.deepEqual(analysis, {
    isProduct: true,
    category: 'Bags',
    itemType: 'crossbody bag',
    colors: ['brown'],
    keywords: ['handbag', 'leather'],
    description: 'A brown bag.',
  });

  assert.equal(parseAnalysis('{"category": "Shoes", "itemType": "sneaker"}', categories)?.category, null);
  assert.equal(parseAnalysis('not json', categories), null);
  assert.equal(matchCategory('  WATCHES ', categories), 'Watches');
});

test('terms fold plurals and drop filler words', () => {
  assert.deepEqual(terms('Premium Watches, bags & Dresses for the glasses'), [
    'watch', 'bag', 'dress', 'glass',
  ]);
});

const products: RankableProduct[] = [
  { id: 1, name: 'Chic Crossbody', category: 'Bags', description: 'Brown leather bag', tags: ['handbag'], colors: ['Brown'] },
  { id: 2, name: 'Luxury Watch', category: 'Watches', description: 'Gold wrist watch', tags: [], colors: ['Gold'] },
  { id: 3, name: 'Sporty Jersey', category: 'Clothing', description: 'Football jersey', tags: ['sport'], colors: [] },
];

const bagAnalysis: ImageAnalysis = {
  isProduct: true,
  category: 'Bags',
  itemType: 'crossbody bag',
  colors: ['brown'],
  keywords: ['handbag', 'leather', 'purse'],
  description: '',
};

test('the listing match favours the right kind of item', () => {
  assert.ok(semanticScore(products[0], bagAnalysis) > 0.9);
  assert.ok(semanticScore(products[1], bagAnalysis) < 0.1);
});

test('with an analysis, the right category beats a closer color match', () => {
  const ranked = rankProducts(
    [
      { product: products[0], visual: 0.45 },
      { product: products[1], visual: 0.7 },
      { product: products[2], visual: null },
    ],
    bagAnalysis,
  );
  assert.equal(ranked[0].product.id, 1);
  assert.equal(ranked.length, 3);
});

test('without an analysis, ranking is visual and skips products without fingerprints', () => {
  const ranked = rankProducts(
    [
      { product: products[0], visual: 0.45 },
      { product: products[1], visual: 0.7 },
      { product: products[2], visual: null },
    ],
    null,
  );
  assert.deepEqual(ranked.map((item) => item.product.id), [2, 1]);
});

test('weak results are trimmed, but a few are always kept', () => {
  const many = Array.from({ length: 10 }, (_, index) => ({
    product: { ...products[0], id: index + 1 },
    visual: index === 0 ? 0.95 : 0.2,
  }));
  assert.equal(rankProducts(many, null, { minimum: 4 }).length, 4);
  assert.equal(rankProducts(many, null, { minimum: 2, limit: 1 }).length, 1);
});

test('stored fingerprints go stale when the photos or the format change', async () => {
  const signature = await computeSignature(productPhoto('luxury-watch.jpg'));
  const product = {
    id: 9,
    imagePath: '/products/luxury-watch.jpg',
    galleryImages: JSON.stringify(['/products/luxury-watch-side.jpg', '/products/third.jpg']),
  };
  assert.deepEqual(indexedImagePaths(product), ['/products/luxury-watch.jpg', '/products/luxury-watch-side.jpg']);

  const index = {
    productId: 9,
    version: SIGNATURE_VERSION,
    sources: JSON.stringify(indexedImagePaths(product)),
    images: JSON.stringify([signature]),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };
  assert.equal(storedSignatures({ ...product, visualIndex: index })?.length, 1);
  assert.equal(needsIndexing({ ...product, visualIndex: index }), false);
  assert.equal(needsIndexing({ ...product, visualIndex: null }), true);
  assert.equal(needsIndexing({ ...product, imagePath: '/products/new.jpg', visualIndex: index }), true);
  assert.equal(needsIndexing({ ...product, visualIndex: { ...index, version: SIGNATURE_VERSION + 1 } }), true);

  const failed = { ...index, images: '[]' };
  assert.equal(needsIndexing({ ...product, visualIndex: failed }), false);
  assert.equal(
    needsIndexing({ ...product, visualIndex: failed }, { retryFailedBefore: new Date('2026-02-01T00:00:00Z') }),
    true,
  );
  assert.equal(
    needsIndexing({ ...product, visualIndex: failed }, { retryFailedBefore: new Date('2025-12-01T00:00:00Z') }),
    false,
  );
});

test('Groq is asked for JSON without thinking, and skipped for a while after a rate limit', async (t) => {
  const previousKey = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = 'test-key';
  t.after(() => {
    if (previousKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousKey;
  });

  const requests: Array<Record<string, unknown>> = [];
  let reply = new Response(
    JSON.stringify({
      choices: [{ message: { content: '{"isProduct":true,"category":"Watches","itemType":"wrist watch","colors":["gold"],"keywords":["watch"],"description":"A watch."}' } }],
    }),
    { status: 200 },
  );
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)));
    return reply;
  });

  const jpeg = new Uint8Array([0xff, 0xd8, 0xff]);
  const analysis = await analyseImage(jpeg, ['Bags', 'Watches']);
  assert.equal(analysis?.category, 'Watches');
  assert.equal(requests[0].model, 'qwen/qwen3.8-27b');
  assert.equal(requests[0].reasoning_effort, 'none');
  assert.deepEqual(requests[0].response_format, { type: 'json_object' });

  reply = new Response('{"error":{"message":"Rate limit"}}', {
    status: 429,
    headers: { 'retry-after': '30' },
  });
  t.mock.method(console, 'warn', () => undefined);
  assert.equal(await analyseImage(jpeg, ['Bags']), null);
  assert.equal(requests.length, 2);
  // Paused: no request is made at all.
  assert.equal(await analyseImage(jpeg, ['Bags']), null);
  assert.equal(requests.length, 2);
});

import { z } from 'zod';

import { requireAdmin } from '@/lib/auth';
import { jsonResponse, privateNoStoreHeaders, readJson, route } from '@/lib/http';
import { getPrisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { groqIsConfigured } from '@/lib/visual-search/groq';
import { indexPendingProducts, storedSignatures } from '@/lib/visual-search/product-index';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** How many active products have usable fingerprints. */
export const GET = route(async (request) => {
  await requireAdmin(request);
  const products = await getPrisma().product.findMany({
    where: { isArchived: false },
    select: { id: true, imagePath: true, galleryImages: true, visualIndex: true },
  });

  let indexed = 0;
  let failed = 0;
  for (const product of products) {
    const signatures = storedSignatures(product);
    if (signatures === null) continue;
    if (signatures.length > 0) indexed += 1;
    else failed += 1;
  }

  return jsonResponse(
    {
      total: products.length,
      indexed,
      failed,
      pending: products.length - indexed - failed,
      groqConfigured: groqIsConfigured(),
    },
    { headers: privateNoStoreHeaders },
  );
});

const rebuildSchema = z.object({
  // Returned by the first call of a rebuild; later calls send it back so
  // each unreadable photo is retried once per rebuild.
  startedAt: z.iso.datetime().optional(),
});

/** Fingerprints the next batch of products; call again while `remaining` > 0. */
export const POST = route(async (request) => {
  const admin = await requireAdmin(request);
  rateLimit(`admin:visual-index:${admin.email}`, { limit: 30, windowMs: 60_000 });
  const { startedAt } = await readJson(request, rebuildSchema);

  const runStartedAt = startedAt ? new Date(startedAt) : new Date();
  const result = await indexPendingProducts({
    limit: 40,
    budgetMs: 40_000,
    retryFailedBefore: runStartedAt,
  });

  return jsonResponse(
    { ...result, startedAt: runStartedAt.toISOString() },
    { headers: privateNoStoreHeaders },
  );
});

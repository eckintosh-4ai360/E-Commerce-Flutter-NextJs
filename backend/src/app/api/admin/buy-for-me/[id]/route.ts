import { HttpError } from '@/lib/errors';
import { requireAdmin } from '@/lib/auth';
import { jsonResponse, preflight, privateNoStoreHeaders, readJson, route } from '@/lib/http';
import { getPrisma } from '@/lib/prisma';
import { updateBuyForMeSchema } from '@/lib/validation';
export const runtime = 'nodejs';
export const PATCH = route<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  await requireAdmin(request);
  const { id } = await params;
  const input = await readJson(request, updateBuyForMeSchema);
  const prisma = getPrisma();
  // A published checkout cannot be revoked at Paystack. Do not cancel a request
  // while its link may still be paid.
  const result = await prisma.buyForMeRequest.updateMany({
    where: { id, ...(input.status === 'CANCELLED' ? { quoteReference: null } : {}), ...(input.status === 'COMPLETED' ? { OR: [{ quoteReference: null }, { quotePaidAt: { not: null } }] } : {}) },
    data: input,
  });
  if (!result.count) throw new HttpError(409, 'The request could not be updated. Requests with payment links cannot be cancelled or completed before payment here.');
  const item = await prisma.buyForMeRequest.findUniqueOrThrow({ where: { id } });
  return jsonResponse({ request: item }, { headers: privateNoStoreHeaders });
});
export const OPTIONS = preflight;

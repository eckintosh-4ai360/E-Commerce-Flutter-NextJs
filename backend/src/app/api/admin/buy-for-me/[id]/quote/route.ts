import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { requireAdmin } from '@/lib/auth';
import { initializeQuoteCheckout } from '@/lib/buy-for-me-payment';
import { HttpError } from '@/lib/errors';
import { jsonResponse, preflight, privateNoStoreHeaders, readJson, route } from '@/lib/http';
import { mNotifyConfig, sendQuoteSms } from '@/lib/mnotify';
import { getPaystackLiveSecret } from '@/lib/paystack';
import { getPrisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';

const schema = z.object({ amountPesewas: z.number().int().min(1).max(100_000_000) });
export const runtime = 'nodejs';
export const POST = route<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const admin = await requireAdmin(request);
  rateLimit(`buy-for-me:quote:${admin.email}`, { limit: 15, windowMs: 60_000 });
  const { id } = await params;
  const { amountPesewas } = await readJson(request, schema);
  const smsConfig = await mNotifyConfig();
  getPaystackLiveSecret();
  const prisma = getPrisma();
  let item = await prisma.buyForMeRequest.findUnique({ where: { id } });
  if (!item) throw new HttpError(404, 'Request not found.');
  if (!item.customerEmail) throw new HttpError(400, 'The customer needs an email address for Paystack.');
  if (item.quotePaidAt) throw new HttpError(409, 'This request has already been paid.');
  if (item.status === 'CANCELLED' || item.status === 'COMPLETED') throw new HttpError(409, 'This request is no longer open.');
  if (item.quoteAmountPesewas !== null && item.quoteAmountPesewas !== amountPesewas) {
    throw new HttpError(409, 'The quote cannot be changed after a payment reference is created.');
  }
  if (!item.quoteReference) {
    await prisma.buyForMeRequest.updateMany({
      where: { id, quoteReference: null, status: { notIn: ['CANCELLED', 'COMPLETED'] } },
      data: { quoteReference: `buyforme-${randomUUID().replaceAll('-', '')}`, quoteAmountPesewas: amountPesewas, quoteEmail: item.customerEmail },
    });
    item = await prisma.buyForMeRequest.findUniqueOrThrow({ where: { id } });
    if (!item.quoteReference || item.quoteAmountPesewas !== amountPesewas) throw new HttpError(409, 'The request changed. Refresh and try again.');
  }
  if (!item.quotePaymentUrl) {
    const url = await initializeQuoteCheckout(item);
    await prisma.buyForMeRequest.updateMany({ where: { id, quoteReference: item.quoteReference, quotePaymentUrl: null }, data: { quotePaymentUrl: url } });
    item = await prisma.buyForMeRequest.findUniqueOrThrow({ where: { id } });
  }
  if (!item.quotePaymentUrl || item.quotePaidAt) throw new HttpError(409, 'The payment link is unavailable or already paid.');
  await sendQuoteSms(item.contactPhone, `GlobaCart GH: Your Buy for me total is GHS ${(amountPesewas / 100).toFixed(2)}. Pay securely: ${item.quotePaymentUrl}`, smsConfig);
  await prisma.buyForMeRequest.update({ where: { id }, data: { quoteSmsSentAt: new Date() } });
  return jsonResponse({ message: 'mNotify accepted the payment link for sending.' }, { headers: privateNoStoreHeaders });
});
export const OPTIONS = preflight;

import type { BuyForMeRequest } from '@prisma/client';
import { HttpError } from './errors';
import { getSiteBaseUrl } from './http';
import { getPrisma } from './prisma';
import { getPaystackLiveSecret, readHostedCheckoutUrl, type PaystackWebhookPayment } from './paystack';

export const buyForMeReferencePattern = /^buyforme-[a-f0-9]{32}$/;

export function matchesBuyForMePayment(payment: PaystackWebhookPayment, quote: Pick<BuyForMeRequest, 'quoteReference' | 'quoteAmountPesewas' | 'quoteEmail'>, live: boolean) {
  return buyForMeReferencePattern.test(payment.reference) && payment.reference === quote.quoteReference &&
    payment.domain === (live ? 'live' : 'test') && payment.status === 'success' &&
    payment.amount === quote.quoteAmountPesewas && payment.currency.toUpperCase() === 'GHS' &&
    !!quote.quoteEmail && payment.customer?.email?.trim().toLowerCase() === quote.quoteEmail.trim().toLowerCase();
}

export async function settleBuyForMePayment(payment: PaystackWebhookPayment) {
  if (!buyForMeReferencePattern.test(payment.reference)) throw new HttpError(400, 'Invalid payment reference.');
  const prisma = getPrisma();
  const quote = await prisma.buyForMeRequest.findUnique({ where: { quoteReference: payment.reference } });
  if (!quote) return;
  if (!matchesBuyForMePayment(payment, quote, getPaystackLiveSecret().startsWith('sk_live_'))) {
    throw new HttpError(409, 'Payment did not match this quote.');
  }
  const updated = await prisma.buyForMeRequest.updateMany({
    where: { id: quote.id, quoteReference: payment.reference, quotePaidAt: null },
    data: { quotePaidAt: new Date() },
  });
  return { quote, newlyPaid: updated.count === 1 };
}

export async function initializeQuoteCheckout(quote: BuyForMeRequest) {
  if (!quote.quoteReference || !quote.quoteEmail || !quote.quoteAmountPesewas) throw new HttpError(409, 'The quote is incomplete.');
  let response: Response;
  try {
    response = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST', headers: { Authorization: `Bearer ${getPaystackLiveSecret()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: quote.quoteEmail, amount: quote.quoteAmountPesewas, currency: 'GHS', reference: quote.quoteReference,
        callback_url: `${getSiteBaseUrl()}/buy-for-me?payment=return`, channels: ['card', 'mobile_money'],
      }),
      signal: AbortSignal.timeout(15_000), cache: 'no-store',
    });
  } catch {
    throw new HttpError(503, 'Paystack could not be reached. Check the transaction in Paystack before retrying.');
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new HttpError(502, 'Paystack could not prepare this quote. Check the transaction in Paystack before retrying.');
  return readHostedCheckoutUrl(body, quote.quoteReference);
}

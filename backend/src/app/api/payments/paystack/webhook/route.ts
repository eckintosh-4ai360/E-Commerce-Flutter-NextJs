import { after } from 'next/server';

import { buyForMeAlert, notifyAdmin, orderAlert } from '@/lib/admin-notifications';
import { settleBuyForMePayment } from '@/lib/buy-for-me-payment';
import { sendOrderConfirmationEmail } from '@/lib/email';
import {
  isPaystackWebhookPayment,
  settlePaystackPayment,
  verifyPaystackSignature,
} from '@/lib/paystack';

export const runtime = 'nodejs';

type PaystackWebhook = {
  event?: unknown;
  data?: unknown;
};

export async function POST(request: Request) {
  const rawBody = await request.text();
  if (rawBody.length > 64 * 1024) {
    return Response.json({ error: 'Webhook body is too large.' }, { status: 413 });
  }

  try {
    if (!verifyPaystackSignature(rawBody, request.headers.get('x-paystack-signature'))) {
      return Response.json({ error: 'Invalid signature.' }, { status: 401 });
    }

    const event = JSON.parse(rawBody) as PaystackWebhook;
    if (event.event !== 'charge.success' || !isPaystackWebhookPayment(event.data)) {
      return Response.json({ received: true });
    }

    if (event.data.reference.startsWith('buyforme-')) {
      const settlement = await settleBuyForMePayment(event.data);
      if (settlement?.newlyPaid) after(() => notifyAdmin(buyForMeAlert(settlement.quote, true)));
      return Response.json({ received: true });
    }
    const settlement = await settlePaystackPayment(event.data);
    if (settlement?.newlyPaid) {
      after(() => sendOrderConfirmationEmail(settlement.order));
      after(() => notifyAdmin(orderAlert(settlement.order, true)));
    }
    return Response.json({ received: true });
  } catch (error) {
    console.error('[paystack] Webhook processing failed', error);
    return Response.json({ error: 'Webhook processing failed.' }, { status: 500 });
  }
}

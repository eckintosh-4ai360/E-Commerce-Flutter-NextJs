import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BuyForMeRequest } from '@prisma/client';
import { buyForMeAlert, deliverAdminAlert, orderAlert } from '@/lib/admin-notifications';
import { settleBuyForMePayment } from '@/lib/buy-for-me-payment';
import type { OrderWithRelations } from '@/lib/serializers';

const order = { id: 'order-id', trackingCode: 'ABCDEFGHIJ', total: 100.5, customerName: 'Ama', customerPhone: '0241234567' } as OrderWithRelations;
const request = { id: 'requestabcdefghij', itemName: 'Laptop', contactName: 'Ama', contactPhone: '0241234567', quoteAmountPesewas: 12345 } as BuyForMeRequest;

test('admin alerts clearly distinguish new requests and confirmed payments', () => {
  assert.match(orderAlert(order, false).sms, /awaiting payment/);
  assert.match(orderAlert(order, true).sms, /payment confirmed/);
  assert.match(orderAlert(order, true).message, /GHS 100\.50/);
  assert.match(buyForMeAlert(request, false).sms, /new request/);
  assert.match(buyForMeAlert(request, true).message, /GHS 123\.45/);
});

test('SMS and email are sent independently to configured recipients', async () => {
  const sent: string[] = [];
  const results = await deliverAdminAlert(orderAlert(order, false), { alertPhone: '024 111-1111', alertEmail: 'admin@example.com' }, {
    sms: async (phone, message) => { sent.push(`${phone}:${message}`); throw new Error('SMS unavailable'); },
    email: async (email, subject, _message, link) => { sent.push(`${email}:${subject}:${link}`); return { status: 'sent', message: '' }; },
  });
  assert.equal(results[0].status, 'rejected');
  assert.equal(results[1].status, 'fulfilled');
  assert.match(sent[0], /^0241111111:/);
  assert.match(sent[1], /^admin@example\.com:/);
  assert.match(sent[1], /\/admin\/orders\/order-id$/);
});

test('repeated Buy for me webhook confirmations report newly paid only once', async () => {
  const holder = globalThis as unknown as { prisma?: unknown };
  const previous = holder.prisma;
  const previousSecret = process.env.PAYSTACK_SECRET_KEY;
  const ref = 'buyforme-0123456789abcdef0123456789abcdef';
  const quote = { ...request, quoteReference: ref, quoteEmail: 'customer@example.com' };
  const payment = { domain: 'test', status: 'success', reference: ref, amount: 12345, currency: 'GHS', customer: { email: 'customer@example.com' } };
  let paid = false;
  holder.prisma = { buyForMeRequest: {
    findUnique: async () => quote,
    updateMany: async () => { const count = paid ? 0 : 1; paid = true; return { count }; },
  } };
  process.env.PAYSTACK_SECRET_KEY = 'sk_test_example';
  try {
    assert.equal((await settleBuyForMePayment(payment))?.newlyPaid, true);
    assert.equal((await settleBuyForMePayment(payment))?.newlyPaid, false);
    await assert.rejects(settleBuyForMePayment({ ...payment, amount: 99 }), /did not match/);
  } finally {
    holder.prisma = previous;
    if (previousSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY; else process.env.PAYSTACK_SECRET_KEY = previousSecret;
  }
});

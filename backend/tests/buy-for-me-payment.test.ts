import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchesBuyForMePayment } from '@/lib/buy-for-me-payment';
import { isMNotifyAccepted, sendQuoteSms } from '@/lib/mnotify';

const reference = 'buyforme-0123456789abcdef0123456789abcdef';
const quote = { quoteReference: reference, quoteAmountPesewas: 12345, quoteEmail: 'customer@example.com' };
const payment = { reference, amount: 12345, currency: 'GHS', domain: 'test', status: 'success', customer: { email: 'CUSTOMER@example.com' } };

test('only the correct confirmed Paystack payment settles a quote', () => {
  assert.equal(matchesBuyForMePayment(payment, quote, false), true);
  for (const changed of [
    { amount: 12344 }, { currency: 'USD' }, { domain: 'live' }, { status: 'failed' },
    { reference: 'buyforme-ffffffffffffffffffffffffffffffff' }, { customer: { email: 'other@example.com' } },
  ]) assert.equal(matchesBuyForMePayment({ ...payment, ...changed }, quote, false), false);
  assert.equal(matchesBuyForMePayment(payment, quote, true), false);
});

test('mNotify must accept the recipient rather than merely returning HTTP success', () => {
  assert.equal(isMNotifyAccepted({ status: 'success', code: '2000', summary: { total_sent: 1, total_rejected: 0, international_dropped: 0 } }), true);
  assert.equal(isMNotifyAccepted({ status: 'success', code: '2000', summary: { total_sent: 0, international_dropped: 1 } }), false);
  assert.equal(isMNotifyAccepted({ status: 'error', code: '2000', summary: { total_sent: 1 } }), false);
  assert.equal(isMNotifyAccepted(null), false);
});

test('SMS uses the mNotify quick endpoint and reports rejected recipients', async () => {
  const originalFetch = globalThis.fetch;
  const oldKey = process.env.MNOTIFY_API_KEY;
  const oldSender = process.env.MNOTIFY_SENDER_ID;
  process.env.MNOTIFY_API_KEY = 'test-key'; process.env.MNOTIFY_SENDER_ID = 'GlobaCart';
  try {
    globalThis.fetch = async (input, init) => {
      const url = new URL(input.toString());
      assert.equal(url.origin + url.pathname, 'https://api.mnotify.com/api/sms/quick');
      assert.equal(url.searchParams.get('key'), 'test-key');
      const body = JSON.parse(String(init?.body));
      assert.deepEqual(body.recipient, ['0241234567']);
      assert.equal(body.sender, 'GlobaCart');
      assert.equal(body.message, 'Pay securely');
      return Response.json({ status: 'success', code: '2000', summary: { total_sent: 1 } });
    };
    await sendQuoteSms('0241234567', 'Pay securely', { key: 'test-key', sender: 'GlobaCart' });
    globalThis.fetch = async () => Response.json({ status: 'success', code: '2000', summary: { total_sent: 0, international_dropped: 1 } });
    await assert.rejects(sendQuoteSms('0241234567', 'Pay securely', { key: 'test-key', sender: 'GlobaCart' }), /did not accept/);
  } finally {
    globalThis.fetch = originalFetch;
    if (oldKey === undefined) delete process.env.MNOTIFY_API_KEY; else process.env.MNOTIFY_API_KEY = oldKey;
    if (oldSender === undefined) delete process.env.MNOTIFY_SENDER_ID; else process.env.MNOTIFY_SENDER_ID = oldSender;
  }
});

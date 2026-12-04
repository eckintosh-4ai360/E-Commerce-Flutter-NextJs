import type { BuyForMeRequest } from '@prisma/client';
import { sendAdminNotificationEmail } from './email';
import { getSiteBaseUrl } from './http';
import { getMessagingSettings, settingsStatus } from './messaging-settings';
import { sendQuoteSms } from './mnotify';
import { trackingCodeFor, type OrderWithRelations } from './serializers';

type Alert = { subject: string; message: string; sms: string; path: string };
type Delivery = {
  sms: (phone: string, message: string) => Promise<unknown>;
  email: (recipient: string, subject: string, message: string, link: string) => Promise<{ status: string; message: string }>;
};

export function orderAlert(order: OrderWithRelations, paid: boolean): Alert {
  const code = order.trackingCode ?? trackingCodeFor(order.id);
  const status = paid ? 'payment confirmed' : 'awaiting payment';
  const total = `GHS ${order.total.toFixed(2)}`;
  return {
    subject: `Order #${code}: ${status}`,
    message: `Order #${code} is ${status}.\nTotal: ${total}\nCustomer: ${order.customerName}\nPhone: ${order.customerPhone}`,
    sms: `GlobaCart: Order #${code}, ${total}, ${status}. Check admin.`,
    path: `/admin/orders/${encodeURIComponent(order.id)}`,
  };
}

export function buyForMeAlert(request: BuyForMeRequest, paid: boolean): Alert {
  const code = request.id.slice(-10).toUpperCase();
  const status = paid ? 'payment confirmed' : 'new request';
  const total = paid && request.quoteAmountPesewas != null ? `\nTotal: GHS ${(request.quoteAmountPesewas / 100).toFixed(2)}` : '';
  return {
    subject: `Buy for me #${code}: ${status}`,
    message: `Buy for me #${code}: ${status}.\nItem: ${request.itemName}\nCustomer: ${request.contactName}\nPhone: ${request.contactPhone}${total}`,
    sms: `GlobaCart: Buy for me #${code}, ${status}. Check admin.`,
    path: '/admin/buy-for-me',
  };
}

// Both channels are independent; an SMS failure must not prevent an email.
export async function deliverAdminAlert(alert: Alert, recipients: { alertEmail: string; alertPhone: string }, delivery: Delivery) {
  const jobs: Promise<void>[] = [];
  if (recipients.alertPhone) jobs.push(delivery.sms(recipients.alertPhone.replace(/[ ()-]/g, ''), alert.sms).then(() => undefined));
  if (recipients.alertEmail) jobs.push(delivery.email(recipients.alertEmail, alert.subject, alert.message, `${getSiteBaseUrl()}${alert.path}`).then(result => {
    if (result.status !== 'sent') throw new Error(result.message);
  }));
  return Promise.allSettled(jobs);
}

export async function notifyAdmin(alert: Alert) {
  try {
    const recipients = settingsStatus(await getMessagingSettings());
    if (!recipients.alertPhone) console.warn('[admin-notifications] SMS recipient is not configured.');
    if (!recipients.alertEmail) console.warn('[admin-notifications] Email recipient is not configured.');
    const results = await deliverAdminAlert(alert, recipients, { sms: sendQuoteSms, email: sendAdminNotificationEmail });
    for (const result of results) if (result.status === 'rejected') console.error('[admin-notifications] Delivery failed:', result.reason instanceof Error ? result.reason.message : 'Unknown error');
  } catch {
    console.error('[admin-notifications] Could not load notification settings.');
  }
}

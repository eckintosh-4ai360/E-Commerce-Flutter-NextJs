import { HttpError } from './errors';
import { getSmsSettings } from './messaging-settings';

export async function mNotifyConfig() {
  const { key, sender } = await getSmsSettings();
  if (!key || !sender || sender.length > 11) {
    throw new HttpError(503, 'SMS is not configured. Set the mNotify API key and approved sender ID.');
  }
  return { key, sender };
}

export function isMNotifyAccepted(value: unknown) {
  const result = value as { status?: unknown; code?: unknown; summary?: { total_sent?: unknown; total_rejected?: unknown; international_dropped?: unknown } } | null;
  return result?.status === 'success' && String(result.code) === '2000' &&
    Number(result.summary?.total_sent) === 1 && Number(result.summary?.total_rejected ?? 0) === 0 &&
    Number(result.summary?.international_dropped ?? 0) === 0;
}

export async function sendQuoteSms(phone: string, message: string, config?: { key: string; sender: string }) {
  const { key, sender } = config ?? await mNotifyConfig();
  const url = new URL('https://api.mnotify.com/api/sms/quick');
  url.searchParams.set('key', key);
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipient: [phone], sender, message, is_schedule: false, schedule_date: '' }),
      signal: AbortSignal.timeout(15_000), cache: 'no-store',
    });
  } catch {
    throw new HttpError(503, 'The SMS result is unknown. Check mNotify before resending.');
  }
  const result: unknown = await response.json().catch(() => null);
  if (!response.ok || !isMNotifyAccepted(result)) {
    throw new HttpError(502, 'mNotify did not accept the SMS. Check the recipient and your mNotify account, then retry.');
  }
}

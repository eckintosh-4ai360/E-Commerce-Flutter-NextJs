'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/components/providers/AuthProvider';
import { errorMessage } from '@/lib/client/api';
import { buyForMeStatuses } from '@/lib/validation';

type Item = { id: string; itemName: string; itemUrl: string; imageUrl: string | null; itemValue: number; currency: string; quantity: number; retailerShipping: number | null; shippingFrom: string; shippingMode: string; category: string | null; instructions: string | null; insurance: boolean; deliveryMethod: string; deliveryAddress: string | null; contactName: string; contactPhone: string; customerEmail: string | null; status: typeof buyForMeStatuses[number]; adminNote: string | null; createdAt: string; updatedAt: string; quoteAmountPesewas: number | null; quoteReference: string | null; quotePaymentUrl: string | null; quoteSmsSentAt: string | null; quotePaidAt: string | null };

function Row({ item, refresh }: { item: Item; refresh: () => void }) {
  const { authedFetch } = useAuth();
  const [status, setStatus] = useState(item.status);
  const [note, setNote] = useState(item.adminNote ?? '');
  const [amount, setAmount] = useState(item.quoteAmountPesewas === null ? '' : (item.quoteAmountPesewas / 100).toFixed(2));
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (item.quoteAmountPesewas !== null) setAmount((item.quoteAmountPesewas / 100).toFixed(2)); }, [item.quoteAmountPesewas]);
  async function save() {
    setBusy(true); setError(''); setMessage('');
    try { await authedFetch(`/api/admin/buy-for-me/${item.id}`, { method: 'PATCH', body: { status, adminNote: note } }); refresh(); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  async function sendQuote() {
    if (!/^\d+(?:\.\d{1,2})?$/.test(amount) || Number(amount) <= 0 || Number(amount) > 1_000_000) {
      setError('Enter a total between GHS 0.01 and GHS 1,000,000, with up to two decimal places.'); return;
    }
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await authedFetch<{ message: string }>(`/api/admin/buy-for-me/${item.id}/quote`, { method: 'POST', body: { amountPesewas: Math.round(Number(amount) * 100) } });
      setMessage(result.message);
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); refresh(); }
  }
  return <tr>
    <td><a href={item.itemUrl} target="_blank" rel="noopener noreferrer">{item.itemName} ↗</a>{item.imageUrl && <div><a href={item.imageUrl} target="_blank" rel="noopener noreferrer">View product image ↗</a></div>}<div>{item.quantity} × {item.currency} {item.itemValue.toFixed(2)}</div><div>Retailer shipping: {item.retailerShipping == null ? 'Unknown' : `${item.currency} ${item.retailerShipping.toFixed(2)}`}</div><div>{item.category}</div><div style={{ whiteSpace: 'pre-wrap' }}>{item.instructions}</div><div>Insurance: {item.insurance ? 'Requested' : 'No'}</div></td>
    <td>{item.contactName}<br />{item.contactPhone}<br />{item.customerEmail}<br />{item.deliveryMethod}: {item.deliveryAddress}<br />From {item.shippingFrom} · {item.shippingMode}<br />{new Date(item.createdAt).toLocaleString()}</td>
    <td>
      <select className="admin-select" value={status} onChange={e => setStatus(e.target.value as Item['status'])} aria-label="Request status">{buyForMeStatuses.map(s => <option key={s} disabled={(s === 'CANCELLED' && !!item.quoteReference) || (s === 'COMPLETED' && !!item.quoteReference && !item.quotePaidAt)}>{s}</option>)}</select>
      <textarea className="admin-input" aria-label="Note for customer" placeholder="Note for customer" maxLength={500} value={note} onChange={e => setNote(e.target.value)} />
      <button className="admin-btn admin-btn--primary admin-btn--sm" disabled={busy || (status === item.status && note === (item.adminNote ?? ''))} onClick={() => void save()}>Save</button>
      <div style={{ marginTop: 16 }}>
        <label>Final total in GHS (including all fees)<input className="admin-input" type="number" min="0.01" max="1000000" step="0.01" value={amount} disabled={!!item.quoteReference || busy} onChange={e => setAmount(e.target.value)} /></label>
        <p>{item.quotePaidAt ? `Paid · ${new Date(item.quotePaidAt).toLocaleString()}` : item.quoteSmsSentAt ? `Awaiting payment · SMS accepted ${new Date(item.quoteSmsSentAt).toLocaleString()}` : item.quoteReference ? 'Quote created · SMS not yet accepted' : 'No quote yet'}</p>
        {!item.quoteReference && <p>The amount cannot be changed after creating the payment link.</p>}
        {item.quoteReference && !item.quotePaymentUrl && <p>If Paystack created the transaction but the link could not be saved, check Paystack before retrying.</p>}
        {!item.quotePaidAt && <button className="admin-btn admin-btn--primary admin-btn--sm" disabled={busy || item.status === 'CANCELLED' || item.status === 'COMPLETED'} onClick={() => void sendQuote()}>{busy ? 'Sending…' : item.quoteSmsSentAt ? 'Resend payment SMS' : 'Send payment SMS'}</button>}
      </div>
      {error && <div role="alert">{error}</div>}{message && <div role="status">{message}</div>}
    </td>
  </tr>;
}
export default function Page() {
  const { authedFetch } = useAuth(); const [items, setItems] = useState<Item[] | null>(null); const [error, setError] = useState('');
  const load = useCallback(async () => { try { setItems((await authedFetch<{ requests: Item[] }>('/api/admin/buy-for-me')).requests); setError(''); } catch (e) { setError(errorMessage(e)); } }, [authedFetch]);
  useEffect(() => { void load(); }, [load]);
  return <div className="admin-page"><div className="admin-page-head"><div><h1>Buy for me</h1><p>Review requests, send a final quote and track payment.</p></div><button className="admin-btn" onClick={() => void load()}>Refresh</button></div>{error && <div className="admin-alert admin-alert--error" role="alert">{error}</div>}{items === null ? <p>Loading…</p> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Item</th><th>Customer and delivery</th><th>Review and payment</th></tr></thead><tbody>{items.map(item => <Row key={item.id} item={item} refresh={() => void load()} />)}{items.length === 0 && <tr><td colSpan={3} className="admin-empty">No requests yet</td></tr>}</tbody></table></div>}</div>;
}

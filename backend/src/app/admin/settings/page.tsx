'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '@/components/providers/AuthProvider';
import { errorMessage } from '@/lib/client/api';

type Source = 'saved' | 'environment' | 'missing';
type Settings = { encryptionReady: boolean; smsSenderId: string; smsKeySource: Source; gmailUser: string; gmailPasswordSource: Source };
function sourceLabel(source: Source) {
  return source === 'saved' ? 'Saved in admin settings' : source === 'environment' ? 'Configured in server environment' : 'Not configured';
}

export default function SettingsPage() {
  const { authedFetch } = useAuth();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [sender, setSender] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [clearKey, setClearKey] = useState(false);
  const [clearPassword, setClearPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await authedFetch<{ settings: Settings }>('/api/admin/settings');
      setSettings(result.settings); setSender(result.settings.smsSenderId); setEmail(result.settings.gmailUser); setError('');
    } catch (e) { setError(errorMessage(e)); }
  }, [authedFetch]);
  useEffect(() => { void load(); }, [load]);

  async function save(event: FormEvent<HTMLFormElement>, kind: 'sms' | 'email') {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      const body = kind === 'sms'
        ? { smsSenderId: sender.trim(), ...(apiKey.trim() ? { smsApiKey: apiKey.trim() } : {}), ...(clearKey ? { clearSmsApiKey: true } : {}) }
        : { gmailUser: email.trim(), ...(password.trim() ? { gmailPassword: password } : {}), ...(clearPassword ? { clearGmailPassword: true } : {}) };
      const result = await authedFetch<{ settings: Settings }>('/api/admin/settings', { method: 'PATCH', body });
      setSettings(result.settings);
      if (kind === 'sms') { setSender(result.settings.smsSenderId); setApiKey(''); setClearKey(false); }
      else { setEmail(result.settings.gmailUser); setPassword(''); setClearPassword(false); }
      setMessage(kind === 'sms' ? 'SMS settings saved.' : 'Email settings saved.');
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  return <div className="admin-page">
    <div className="admin-page-head"><div><h1>Messaging settings</h1><p>Configure SMS and Google email for customer notifications.</p></div></div>
    {error && <div className="admin-alert admin-alert--error" role="alert">{error}</div>}
    {message && <div role="status" className="admin-alert">{message}</div>}
    {!settings ? <p>Loading settings…</p> : <>
      {!settings.encryptionReady && <div className="admin-alert admin-alert--error">Set SETTINGS_ENCRYPTION_KEY on the server before saving API keys or app passwords.</div>}
      <div className="admin-grid admin-grid--2">
        <form className="admin-card" onSubmit={event => void save(event, 'sms')}>
          <h2>mNotify SMS</h2>
          <label>Approved sender ID<input className="admin-input" value={sender} onChange={event => setSender(event.target.value)} maxLength={11} autoComplete="off" /></label>
          <p>Maximum 11 characters. Use a sender ID approved by mNotify.</p>
          <label>API key<input className="admin-input" type="password" value={apiKey} onChange={event => setApiKey(event.target.value)} disabled={!settings.encryptionReady || clearKey} autoComplete="new-password" placeholder="Leave blank to keep current key" /></label>
          <p>API key: {sourceLabel(settings.smsKeySource)}. Saved keys are never displayed.</p>
          {settings.smsKeySource === 'saved' && <label><input type="checkbox" checked={clearKey} onChange={event => { setClearKey(event.target.checked); if (event.target.checked) setApiKey(''); }} /> Remove saved API key</label>}
          <p><button className="admin-btn admin-btn--primary" disabled={busy}>Save SMS settings</button></p>
        </form>
        <form className="admin-card" onSubmit={event => void save(event, 'email')}>
          <h2>Google email</h2>
          <label>Google account email<input className="admin-input" type="email" value={email} onChange={event => setEmail(event.target.value)} autoComplete="off" /></label>
          <label>Google app password<input className="admin-input" type="password" value={password} onChange={event => setPassword(event.target.value)} disabled={!settings.encryptionReady || clearPassword} autoComplete="new-password" placeholder="Leave blank to keep current password" /></label>
          <p>App password: {sourceLabel(settings.gmailPasswordSource)}. Saved passwords are never displayed.</p>
          <p>Use a Google app password, not your regular account password. <a href="https://support.google.com/accounts/answer/185833" target="_blank" rel="noopener noreferrer">How to create an app password ↗</a></p>
          {settings.gmailPasswordSource === 'saved' && <label><input type="checkbox" checked={clearPassword} onChange={event => { setClearPassword(event.target.checked); if (event.target.checked) setPassword(''); }} /> Remove saved app password</label>}
          <p><button className="admin-btn admin-btn--primary" disabled={busy}>Save email settings</button></p>
        </form>
      </div>
      <p>When a saved value is removed or left empty, the corresponding server environment setting is used if available.</p>
    </>}
  </div>;
}

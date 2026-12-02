import { useEffect, useState } from 'react';
import { Section, Button, Notice } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { friendlyError } from '../../api/errors';
import { pushSupport, pushEnabled, enablePush, disablePush, sendTestPush } from '../../lib/push';

/** Turn phone notifications for submitted job sheets on or off for this device. */
export default function NotificationsCard() {
  const toast = useToast();
  const [support] = useState(() => pushSupport());
  const [on, setOn] = useState(null);
  const [busy, setBusy] = useState('');

  useEffect(() => {
    let live = true;
    pushEnabled().then(v => live && setOn(v)).catch(() => live && setOn(false));
    return () => { live = false; };
  }, []);

  async function act(label, fn, ok) {
    setBusy(label);
    try { await fn(); if (ok) toast.success(ok); } catch (e) { toast.error(friendlyError(e)); } finally { setBusy(''); }
  }

  return (
    <Section title="Notifications" subtitle="Get a notification on this device whenever an electrician submits or resubmits a job sheet.">
      {support === 'needs-install' && (
        <Notice tone="info" icon="bell" title="Open the app from your Home Screen">
          On iPhone, notifications only work in the installed app. In Safari tap <strong>Share → Add to Home Screen</strong>, open the app from the DE icon, then come back to this page.
        </Notice>
      )}
      {support === 'unsupported' && <Notice tone="warn" icon="alert">This browser can't receive notifications. Try Safari (installed to the Home Screen) on iPhone, or Chrome or Edge on a computer.</Notice>}
      {support === 'denied' && <Notice tone="warn" icon="alert">Notifications are blocked for this app. Allow them in your phone's <strong>Settings → Notifications</strong> (or the browser's site settings), then reload this page.</Notice>}
      {support === 'ready' && (
        <>
          <p className="small">{on === null ? 'Checking…' : on ? <><strong>On</strong> for this device.</> : <><strong>Off</strong> for this device.</>}</p>
          <div className="toolbar">
            {on ? (
              <>
                <Button icon="bell" loading={busy === 'test'} onClick={() => act('test', sendTestPush, 'Test notification sent.')}>Send a test</Button>
                <Button variant="ghost" loading={busy === 'off'} onClick={() => act('off', async () => { await disablePush(); setOn(false); }, 'Notifications turned off for this device.')}>Turn off</Button>
              </>
            ) : (
              <Button variant="primary" icon="bell" loading={busy === 'on'} disabled={on === null}
                onClick={() => act('on', async () => { await enablePush(); setOn(true); }, 'Notifications turned on for this device.')}>Turn on notifications</Button>
            )}
          </div>
          <p className="muted small">Turn this on separately on each phone or computer you want notified.</p>
        </>
      )}
    </Section>
  );
}

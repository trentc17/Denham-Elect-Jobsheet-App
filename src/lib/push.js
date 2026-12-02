// Phone notifications (Web Push) for this device.
import { supabase } from './supabase';

const fnError = async (error, fallback) => {
  let detail = '';
  try { detail = (await error.context?.json())?.error; } catch { /* ignore */ }
  return new Error(detail || fallback);
};

async function call(body) {
  const { data, error } = await supabase.functions.invoke('push-notify', { body });
  if (error) throw await fnError(error, 'The notification service isn\'t available yet. It may still be deploying.');
  return data;
}

const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

/**
 * What this device can do:
 *  'unsupported'  – this browser can't receive notifications
 *  'needs-install' – iPhone/iPad: open the app from the Home Screen first
 *  'denied'       – notifications were blocked in the phone's settings
 *  'ready'        – can be turned on
 */
export function pushSupport() {
  if (isIOS() && !isStandalone()) return 'needs-install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return 'ready';
}

async function registration() {
  const reg = await navigator.serviceWorker.getRegistration();
  if (reg) return navigator.serviceWorker.ready;
  await navigator.serviceWorker.register('/sw.js');
  return navigator.serviceWorker.ready;
}

const toKey = b64 => {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4));
  return Uint8Array.from(s, c => c.charCodeAt(0));
};

/** Is this device currently subscribed (and saved for this user)? */
export async function pushEnabled() {
  if (pushSupport() !== 'ready') return false;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return false;
  const { data } = await supabase.from('push_subscriptions').select('id').eq('endpoint', sub.endpoint).maybeSingle();
  return Boolean(data);
}

export async function enablePush() {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notifications weren\'t allowed. You can allow them in your phone\'s Settings for this app.');
  const { publicKey } = await call({ action: 'config' });
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  const keyMatches = sub?.options?.applicationServerKey &&
    btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') === publicKey;
  if (sub && !keyMatches) { await sub.unsubscribe().catch(() => {}); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(publicKey) });
  const j = sub.toJSON();
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  const { error } = await supabase.from('push_subscriptions').insert({
    endpoint: sub.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, user_agent: navigator.userAgent.slice(0, 300),
  });
  if (error) throw error;
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe().catch(() => {});
}

export const sendTestPush = () => call({ action: 'test' });

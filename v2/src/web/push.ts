// Avisos en el dispositivo: registro del service worker (public/sw.js, sin caché) y alta/baja de la suscripción.
import { get, post } from './api';

export const SW_URL = `${import.meta.env.BASE_URL}sw.js`;

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => { void navigator.serviceWorker.register(SW_URL, { scope: import.meta.env.BASE_URL }).catch(() => null); });
}

export type PushSupport = 'ok' | 'ios_needs_home_screen' | 'unsupported';

export const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;

/** En iPhone y iPad los avisos solo funcionan con SkiTrip añadida a la pantalla de inicio y abierta desde ahí. */
export function pushSupport(): PushSupport {
  const apis = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (isIos() && !isStandalone()) return 'ios_needs_home_screen';
  return apis ? 'ok' : 'unsupported';
}

const b64uToBytes = (s: string) => {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

async function registration() {
  const reg = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL) ?? await navigator.serviceWorker.register(SW_URL, { scope: import.meta.env.BASE_URL });
  await navigator.serviceWorker.ready;
  return reg;
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== 'ok') return null;
  const reg = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL);
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** Pide permiso, suscribe este dispositivo y lo da de alta. Devuelve false si la persona no da permiso. */
export async function enablePush(): Promise<boolean> {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return false;
  const reg = await registration();
  const { publicKey } = await get<{ publicKey: string }>('/api/push/key');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(publicKey) });
  const j = sub.toJSON();
  await post('/api/push/subscriptions', { endpoint: j.endpoint, keys: j.keys });
  return true;
}

export async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return;
  await post('/api/push/subscriptions/remove', { endpoint: sub.endpoint }).catch(() => null);
  await sub.unsubscribe().catch(() => null);
}

export const testPush = async () => {
  const sub = await currentSubscription();
  if (!sub) throw new Error('Este dispositivo no tiene los avisos activados.');
  return post<{ result: 'ok' | 'gone' | 'error' }>('/api/push/test', { endpoint: sub.endpoint });
};

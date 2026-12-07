// Avisos al dispositivo (Web Push) sin servicios de pago: el Worker firma con VAPID (RFC 8292) y cifra cada mensaje
// con aes128gcm (RFC 8291) usando WebCrypto. Las claves VAPID se generan la primera vez y se guardan en D1.
//
// Envío: cada aviso nuevo (notifications.pushed_at IS NULL) se «reclama» una sola vez (UPDATE … RETURNING) y se manda a
// los dispositivos de su destinatario dados de alta antes del aviso. Sin dispositivos, solo se marca. Un dispositivo que
// el servicio da por caducado (404/410) se borra; tras 5 fallos seguidos, también.

const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
const MAX_PER_PASS = 40;
const MAX_FAILURES = 5;
const enc = new TextEncoder();
type Bytes = Uint8Array<ArrayBuffer>;

export const b64u = (buf: ArrayBuffer | Uint8Array) => {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const unb64u = (s: string) => {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0)) as Bytes;
};
const concat = (...parts: Uint8Array[]): Bytes => {
  const out = new Uint8Array(new ArrayBuffer(parts.reduce((n, p) => n + p.length, 0)));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};

/** Solo servicios de push conocidos y por HTTPS: el Worker no hace peticiones a direcciones arbitrarias. */
export function validPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.port && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch { return false; }
}

interface Vapid { publicKey: string; privateKey: CryptoKey }

/** Claves VAPID del Worker: las guardadas o, la primera vez, unas nuevas (si dos peticiones compiten, gana una). */
export async function vapidKeys(db: D1Database): Promise<Vapid> {
  let row = await db.prepare('SELECT public_key, private_jwk FROM push_vapid WHERE id = 1').first<{ public_key: string; private_jwk: string }>();
  if (!row) {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
    const pub = b64u(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer);
    const jwk = JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey));
    await db.prepare('INSERT OR IGNORE INTO push_vapid (id, public_key, private_jwk, created_at) VALUES (1, ?1, ?2, ?3)').bind(pub, jwk, Date.now()).run();
    row = await db.prepare('SELECT public_key, private_jwk FROM push_vapid WHERE id = 1').first<{ public_key: string; private_jwk: string }>();
  }
  const privateKey = await crypto.subtle.importKey('jwk', JSON.parse(row!.private_jwk), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return { publicKey: row!.public_key, privateKey };
}

async function vapidAuth(v: Vapid, endpoint: string, nowMs: number) {
  const header = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: 'https://lilru-tech.github.io/skitrip/' })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, v.privateKey, enc.encode(`${header}.${claims}`));
  return `vapid t=${header}.${claims}.${b64u(sig)}, k=${v.publicKey}`;
}

async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, bytes: number) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

/** Cifra el mensaje para un dispositivo (RFC 8291, un único registro aes128gcm). */
export async function encryptPayload(p256dh: string, auth: string, plaintext: Bytes, salt: Bytes = crypto.getRandomValues(new Uint8Array(16)), local?: CryptoKeyPair) {
  const uaPublic = unb64u(p256dh);
  const as = local ?? await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey) as ArrayBuffer);
  const ua = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: ua } as any, as.privateKey, 256));
  const ikm = await hkdf(unb64u(auth), shared, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(plaintext, new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 0x10, 0]); // 4096
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher);
}

export interface PushMessage { title: string; body: string; url: string; tag: string }
interface Sub { endpoint: string; p256dh: string; auth: string }

/** Envía un mensaje a un dispositivo. Devuelve 'ok', 'gone' (borrar) o 'error'. */
export async function sendPush(v: Vapid, sub: Sub, msg: PushMessage, nowMs = Date.now()): Promise<'ok' | 'gone' | 'error'> {
  if (!validPushEndpoint(sub.endpoint)) return 'gone';
  try {
    const body = await encryptPayload(sub.p256dh, sub.auth, enc.encode(JSON.stringify(msg)));
    const res = await fetch(sub.endpoint, {
      method: 'POST',
      headers: { Authorization: await vapidAuth(v, sub.endpoint, nowMs), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'normal' },
      body,
    });
    if (res.status === 404 || res.status === 410) return 'gone';
    return res.ok ? 'ok' : 'error';
  } catch { return 'error'; }
}

const day = (d: unknown) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '');

/** Texto del aviso en el dispositivo: corto, sin datos que no estén ya en la web, y a qué pantalla lleva. */
export function pushMessage(n: { id: string; kind: string; payload: string; actor_alias: string | null; trip_name: string | null }): PushMessage {
  let p: Record<string, unknown> = {};
  try { p = JSON.parse(n.payload); } catch { /* aviso sin datos */ }
  const who = n.actor_alias ?? (typeof p.byAlias === 'string' ? p.byAlias : 'Alguien');
  const trip = n.trip_name ?? (typeof p.tripName === 'string' ? p.tripName : null);
  const tag = `${n.kind}:${n.id}`;
  switch (n.kind) {
    case 'friend_request': return { title: `${who} quiere ser tu amistad`, body: 'Acepta o rechaza la solicitud en SkiTrip.', url: '#/avisos', tag };
    case 'trip_invitation': return { title: `${who} te invita a un viaje`, body: trip ? `«${trip}». Únete o recházala en SkiTrip.` : 'Únete o recházala en SkiTrip.', url: '#/avisos', tag };
    case 'date_proposal': return { title: `${who} propone fechas${trip ? ` para «${trip}»` : ''}`, body: `Del ${day(p.start)} al ${day(p.end)}. Vota en el calendario del viaje.`, url: typeof p.tripId === 'string' ? `#/viajes/${p.tripId}/calendario` : '#/avisos', tag };
    case 'snowfall': return { title: `Nieve nueva en ${typeof p.areaName === 'string' ? p.areaName : 'tu destino'}`, body: typeof p.message === 'string' ? p.message : 'Hay nieve nueva prevista.', url: typeof p.tripId === 'string' ? `#/viajes/${p.tripId}` : '#/avisos', tag };
    case 'offer_price_change': return { title: 'Cambio de precio en una oferta', body: 'Una oferta que sigues ha cambiado de precio.', url: '#/avisos', tag };
    default: return { title: 'SkiTrip', body: 'Tienes avisos nuevos.', url: '#/avisos', tag };
  }
}

/**
 * Envía los avisos pendientes. Reclama hasta MAX_PER_PASS avisos (los marca enviados antes de mandar, así dos pasadas
 * simultáneas no duplican) y manda cada uno a los dispositivos de su destinatario dados de alta antes del aviso.
 */
export async function dispatchPush(db: D1Database, nowMs = Date.now()): Promise<{ claimed: number; sent: number; failed: number; removed: number }> {
  const claimed = await db.prepare(
    `UPDATE notifications SET pushed_at = ?1 WHERE id IN (SELECT id FROM notifications WHERE pushed_at IS NULL ORDER BY created_at LIMIT ?2)
     RETURNING id, user_id, kind, payload, created_at`,
  ).bind(nowMs, MAX_PER_PASS).all<{ id: string; user_id: string; kind: string; payload: string; created_at: number }>();
  const rows = claimed.results ?? [];
  const out = { claimed: rows.length, sent: 0, failed: 0, removed: 0 };
  if (!rows.length) return out;
  const users = [...new Set(rows.map((r) => r.user_id))];
  const subs = (await db.prepare(`SELECT endpoint, user_id, p256dh, auth, created_at FROM push_subscriptions WHERE user_id IN (SELECT value FROM json_each(?1))`)
    .bind(JSON.stringify(users)).all<Sub & { user_id: string; created_at: number }>()).results ?? [];
  const targets = rows.flatMap((n) => subs.filter((s) => s.user_id === n.user_id && s.created_at <= n.created_at).map((s) => ({ n, s })));
  if (!targets.length) return out;
  // Quién actúa y el nombre del viaje, para el texto (una consulta para todos).
  const ids = [...new Set(targets.map((t) => t.n.id))];
  const extra = (await db.prepare(
    `SELECT n.id, (SELECT alias FROM users WHERE id = coalesce(json_extract(n.payload, '$.fromUserId'), json_extract(n.payload, '$.inviterId'))) AS actor_alias,
            (SELECT name FROM trips WHERE id = json_extract(n.payload, '$.tripId')) AS trip_name
     FROM notifications n WHERE n.id IN (SELECT value FROM json_each(?1))`,
  ).bind(JSON.stringify(ids)).all<{ id: string; actor_alias: string | null; trip_name: string | null }>()).results ?? [];
  const byId = new Map(extra.map((e) => [e.id, e]));
  const v = await vapidKeys(db);
  const results = await Promise.all(targets.map(async ({ n, s }) => ({ s, r: await sendPush(v, s, pushMessage({ ...n, actor_alias: byId.get(n.id)?.actor_alias ?? null, trip_name: byId.get(n.id)?.trip_name ?? null }), nowMs) })));
  const stmts: D1PreparedStatement[] = [];
  for (const { s, r } of results) {
    if (r === 'ok') { out.sent++; stmts.push(db.prepare('UPDATE push_subscriptions SET last_ok_at = ?2, failures = 0 WHERE endpoint = ?1').bind(s.endpoint, nowMs)); }
    else if (r === 'gone') { out.removed++; stmts.push(db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?1').bind(s.endpoint)); }
    else { out.failed++; stmts.push(db.prepare('UPDATE push_subscriptions SET failures = failures + 1 WHERE endpoint = ?1').bind(s.endpoint), db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?1 AND failures >= ?2').bind(s.endpoint, MAX_FAILURES)); }
  }
  if (stmts.length) await db.batch(stmts);
  return out;
}

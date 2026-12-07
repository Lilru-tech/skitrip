// Avisos al dispositivo (Web Push): cifrado conforme al RFC 8291, solo servicios de push conocidos, alta y baja del
// dispositivo, envío de los avisos pendientes una sola vez (con VAPID) y borrado de dispositivos caducados.
// También los avisos de nevada para los viajes próximos.
import { env } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { b64u, dispatchPush, encryptPayload, pushMessage, unb64u, validPushEndpoint } from '../../src/worker/push';
import { snowfallDays, snowfallNotices } from '../../src/worker/weather';
import { api, befriend, signup } from './helpers';

afterEach(() => vi.restoreAllMocks());

describe('cifrado aes128gcm (RFC 8291, apéndice A)', () => {
  it('reproduce el ejemplo del RFC byte a byte', async () => {
    const asPublic = unb64u('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
    const jwk = { kty: 'EC', crv: 'P-256', d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', x: b64u(asPublic.slice(1, 33)), y: b64u(asPublic.slice(33, 65)), ext: true };
    const privateKey = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const publicKey = await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, true, []);
    const body = await encryptPayload('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg',
      new TextEncoder().encode('When I grow up, I want to be a watermelon'), unb64u('DGv6ra1nlYgDCS1FRnbzlw'), { privateKey, publicKey });
    expect(b64u(body)).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  });
});

describe('servicios de push permitidos', () => {
  it('solo HTTPS a FCM, Mozilla, Apple y Windows', () => {
    expect(validPushEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
    expect(validPushEndpoint('https://web.push.apple.com/QG9')).toBe(true);
    expect(validPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true);
    expect(validPushEndpoint('http://fcm.googleapis.com/x')).toBe(false);
    expect(validPushEndpoint('https://fcm.googleapis.com:8443/x')).toBe(false);
    expect(validPushEndpoint('https://evil.example/fcm.googleapis.com')).toBe(false);
    expect(validPushEndpoint('https://fcm.googleapis.com.evil.example/x')).toBe(false);
  });
});

// Suscripción con claves reales generadas aquí, como haría un navegador.
async function deviceKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  return { p256dh: b64u(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer), auth: b64u(crypto.getRandomValues(new Uint8Array(16))) };
}

describe('alta del dispositivo y envío de avisos', () => {
  it('clave pública, alta, envío único con VAPID, borrado de caducados y aviso de prueba', async () => {
    const a = await signup();
    const b = await signup();
    const key = await api(a.token, 'GET', '/api/push/key');
    expect(key.status).toBe(200);
    expect(unb64u(key.json.publicKey)).toHaveLength(65);
    expect((await api(a.token, 'GET', '/api/push/key')).json.publicKey).toBe(key.json.publicKey);

    expect((await api(b.token, 'POST', '/api/push/subscriptions', { endpoint: 'https://evil.example/x', keys: await deviceKeys() })).status).toBe(422);
    const endpoint = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`;
    expect((await api(b.token, 'POST', '/api/push/subscriptions', { endpoint, keys: await deviceKeys() })).status).toBe(201);
    await env.DB.prepare('UPDATE push_subscriptions SET created_at = created_at - 1000 WHERE endpoint = ?1').bind(endpoint).run();

    const sent: { url: string; headers: Headers; bytes: number }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any, init?: any) => {
      sent.push({ url: String(input), headers: new Headers(init?.headers), bytes: (init?.body as Uint8Array).length });
      return new Response(null, { status: 201 });
    });
    await dispatchPush(env.DB); // lo pendiente de otras pruebas
    sent.length = 0;
    // Solicitud de amistad de A → aviso para B → se envía a su dispositivo una vez.
    // (la propia petición lo envía en segundo plano; si aún no, esta pasada).
    await befriend(a, b);
    await dispatchPush(env.DB);
    for (let i = 0; i < 50 && !sent.length; i++) await new Promise((r) => setTimeout(r, 20));
    expect(sent.length).toBeGreaterThanOrEqual(1);
    expect(sent[0].url).toBe(endpoint);
    expect(sent[0].headers.get('Content-Encoding')).toBe('aes128gcm');
    expect(sent[0].headers.get('Authorization')).toMatch(new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${key.json.publicKey}$`));
    expect(sent[0].bytes).toBeGreaterThan(86);
    expect((await dispatchPush(env.DB)).claimed).toBe(0);

    // Aviso de prueba solo al dispositivo propio.
    expect((await api(a.token, 'POST', '/api/push/test', { endpoint })).status).toBe(404);
    expect((await api(b.token, 'POST', '/api/push/test', { endpoint })).json.result).toBe('ok');

    // El servicio dice que caducó: se borra.
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 410 }));
    expect((await api(b.token, 'POST', '/api/push/test', { endpoint })).json.result).toBe('gone');
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subscriptions WHERE endpoint = ?1').bind(endpoint).first('n')).toBe(0);

    // Baja explícita.
    const e2 = `https://web.push.apple.com/${crypto.randomUUID()}`;
    await api(b.token, 'POST', '/api/push/subscriptions', { endpoint: e2, keys: await deviceKeys() });
    expect((await api(a.token, 'POST', '/api/push/subscriptions/remove', { endpoint: e2 })).json.removed).toBe(0);
    expect((await api(b.token, 'POST', '/api/push/subscriptions/remove', { endpoint: e2 })).json.removed).toBe(1);
  });

  it('textos cortos y con enlace a la pantalla que toca', () => {
    expect(pushMessage({ id: '1', kind: 'date_proposal', payload: JSON.stringify({ tripId: 't1', start: '2027-02-12', end: '2027-02-14', byAlias: 'Ana' }), actor_alias: null, trip_name: 'Febrero' }))
      .toEqual({ title: 'Ana propone fechas para «Febrero»', body: 'Del 12/02 al 14/02. Vota en el calendario del viaje.', url: '#/viajes/t1/calendario', tag: 'date_proposal:1' });
    expect(pushMessage({ id: '2', kind: 'trip_invitation', payload: '{}', actor_alias: 'Bea', trip_name: 'Marzo' }).title).toBe('Bea te invita a un viaje');
  });
});

describe('avisos de nevada', () => {
  const day = (date: string, snow: number | null, covered = true) => ({ date, hours: 24, covered, tMin: null, tMax: null, precip: null, rain: null, snow, windMax: null, gustMax: null } as any);
  it('solo días en que al menos dos modelos dan 10 cm o más (se toma el mínimo)', () => {
    const stored: any = { days: {
      ecmwf_ifs: [day('2027-01-10', 25), day('2027-01-11', 30), day('2027-01-12', 12)],
      icon_seamless: [day('2027-01-10', 14), day('2027-01-11', 8), day('2027-01-12', 40, false)],
      meteofrance_seamless: [],
    } };
    expect(snowfallDays(stored)).toEqual([{ date: '2027-01-10', cm: 14 }]);
  });

  it('avisa una vez a cada miembro de los viajes próximos a esa estación', async () => {
    const a = await signup();
    await env.DB.prepare(`INSERT OR IGNORE INTO areas (id, name, kind, country) VALUES ('push-area', 'Estación Push', 'resort', 'ES')`).run();
    const now = Date.parse('2027-01-08T10:00:00Z');
    const mk = async (name: string, start: string, end: string) => {
      const { trip } = (await api(a.token, 'POST', '/api/trips', { name, nights: 2, startDate: start, endDate: end })).json;
      await env.DB.prepare(`UPDATE trips SET area_id = 'push-area' WHERE id = ?1`).bind(trip.id).run();
      return trip.id as string;
    };
    const soon = await mk('Pronto', '2027-01-10', '2027-01-12');
    const late = await mk('Lejos', '2027-02-10', '2027-02-12');
    const days = [{ date: '2027-01-09', cm: 20 }, { date: '2027-01-20', cm: 30 }];
    await snowfallNotices(env.DB, 'push-area', days, now).run();
    await snowfallNotices(env.DB, 'push-area', days, now).run();
    const { results } = await env.DB.prepare(`SELECT dedupe_key, payload FROM notifications WHERE user_id = ?1 AND kind = 'snowfall'`).bind(a.id).all<any>();
    expect(results.map((r) => r.dedupe_key)).toEqual([`snowfall:${soon}:2027-01-09`]);
    expect(JSON.parse(results[0].payload)).toMatchObject({ tripId: soon, areaName: 'Estación Push', cm: 20 });
    expect(results.some((r) => r.dedupe_key.includes(late))).toBe(false);
  });
});

// Avisos en el dispositivo (Web Push): clave pública VAPID, alta/baja de este dispositivo y un aviso de prueba.
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { ApiError, parseBody } from '../http';
import { rateLimit } from '../ratelimit';
import { sendPush, validPushEndpoint, vapidKeys } from '../push';

export const pushRoutes = new Hono<AppEnv>();

const b64u = z.string().regex(/^[A-Za-z0-9_-]+$/);
const subscription = z.object({
  endpoint: z.string().max(1000),
  keys: z.object({ p256dh: b64u.min(80).max(100), auth: b64u.min(16).max(32) }),
});

pushRoutes.get('/key', async (c) => c.json({ publicKey: (await vapidKeys(c.env.DB)).publicKey }));

pushRoutes.post('/subscriptions', async (c) => {
  const me = c.get('user').id;
  const b = await parseBody(c, subscription);
  if (!validPushEndpoint(b.endpoint)) throw new ApiError(422, 'validation', 'Servicio de avisos no reconocido.');
  await rateLimit(c.env.DB, `push_sub:${me}`, 30, 86400);
  // Un dispositivo es de una sola cuenta: si otra persona entra en el mismo navegador, pasa a la última.
  await c.env.DB.prepare(`INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at) VALUES (?1, ?2, ?3, ?4, ?5)
    ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = excluded.created_at, failures = 0`)
    .bind(b.endpoint, me, b.keys.p256dh, b.keys.auth, Date.now()).run();
  return c.json({ ok: true }, 201);
});

pushRoutes.post('/subscriptions/remove', async (c) => {
  const me = c.get('user').id;
  const b = await parseBody(c, z.object({ endpoint: z.string().max(1000) }));
  const r = await c.env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?1 AND user_id = ?2').bind(b.endpoint, me).run();
  return c.json({ removed: r.meta.changes });
});

// Aviso de prueba a ESTE dispositivo (debe ser de quien lo pide).
pushRoutes.post('/test', async (c) => {
  const me = c.get('user').id;
  const b = await parseBody(c, z.object({ endpoint: z.string().max(1000) }));
  await rateLimit(c.env.DB, `push_test:${me}`, 10, 3600);
  const sub = await c.env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE endpoint = ?1 AND user_id = ?2').bind(b.endpoint, me)
    .first<{ endpoint: string; p256dh: string; auth: string }>();
  if (!sub) throw new ApiError(404, 'not_found', 'Este dispositivo no tiene los avisos activados.');
  const r = await sendPush(await vapidKeys(c.env.DB), sub, { title: 'SkiTrip: avisos activados', body: 'Así te llegarán las invitaciones, propuestas de fechas y nevadas.', url: '#/avisos', tag: 'test' });
  if (r === 'gone') await c.env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?1').bind(sub.endpoint).run();
  return c.json({ result: r });
});

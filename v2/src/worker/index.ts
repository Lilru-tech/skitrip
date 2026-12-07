import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { AuthError, bearer, verifyIdToken } from './auth';
import type { AppEnv, UserRow } from './env';
import { ApiError } from './http';
import { meRoutes } from './routes/me';
import { tripRoutes } from './routes/trips';
import { friendRoutes } from './routes/friends';
import { availabilityRoutes } from './routes/availability';
import { catalogRoutes } from './routes/catalog';
import { ingestRoutes } from './routes/ingest';
import { planRoutes } from './routes/plan';
import { shoppingRoutes } from './routes/shopping';
import { shoppingListRoutes } from './routes/shopping-lists';
import { expenseRoutes } from './routes/expenses';
import { socialRoutes } from './routes/social';
import { geoRoutes } from './routes/geo';
import { runAdminRoutes } from './routes/runs-admin';
import { weatherRoutes } from './routes/weather';
import { cronRefreshForecasts, purgeWeatherUsage } from './weather';
import { holidayRoutes } from './routes/holidays';
import { fuelRoutes } from './routes/fuel';
import { pushRoutes } from './routes/push';
import { packingRoutes } from './routes/packing';
import { dispatchPush } from './push';
import { kmHistoryRoutes } from './routes/km-history';
import { purgeGeoUsage } from './geo';
import { purgeRateLimits } from './ratelimit';
import { countingDb, QUERY_BUDGET, type Counter } from './d1budget';

const app = new Hono<AppEnv>();

// Cuenta cada sentencia D1 de la invocación y corta antes del límite de D1 Free (ver d1budget.ts).
app.use('/api/*', async (c, next) => {
  const counter: Counter = { n: 0, max: QUERY_BUDGET };
  c.env = { ...c.env, DB: countingDb(c.env.DB, counter) };
  try {
    await next();
  } finally {
    if (c.env.AUTH_MODE === 'emulator') {
      c.res.headers.set('X-D1-Statements', String(counter.n));
      c.res.headers.set('X-D1-Rows-Read', String(counter.rowsRead ?? 0));
    }
  }
});

// Diagnóstico de la medición de CPU (tools/cpu-probe.ts): con la cabecera X-SkiTrip-Probe, una línea en el registro
// del Worker (solo la ve `wrangler tail`) dice qué isolate atendió la petición y cuántas llevaba. Así una primera
// petición lenta se puede atribuir, o no, a un isolate recién creado con datos y no por suposición.
let isolate: { id: string; n: number; born: number } | null = null;
app.use('/api/*', async (c, next) => {
  isolate ??= { id: crypto.randomUUID().slice(0, 8), n: 0, born: Date.now() };
  isolate.n++;
  if (c.req.header('X-SkiTrip-Probe') === '1') console.log(JSON.stringify({ probe: 1, isolate: isolate.id, n: isolate.n, ageMs: Date.now() - isolate.born }));
  await next();
});

// Cabeceras de seguridad y sin caché para todas las respuestas de la API.
app.use('/api/*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('Cache-Control', 'no-store');
  c.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
});

// CORS con orígenes exactos (ALLOWED_ORIGINS, separados por comas). En producción la interfaz está en GitHub Pages:
// «https://lilru-tech.github.io» (el origen no lleva la subruta /skitrip/). Solo se aceptan entradas que son un origen
// exacto: un comodín o una entrada con ruta se ignoran. CORS no sustituye la autenticación: el token y los permisos se
// comprueban igual en cada ruta.
const EXACT_ORIGIN = /^https?:\/\/[a-z0-9.-]+(:\d+)?$/i;
const allowedOrigins = (raw: string) => new Set(raw.split(',').map((s) => s.trim()).filter((s) => EXACT_ORIGIN.test(s)));
app.use('/api/*', async (c, next) => {
  const origin = c.req.header('Origin');
  if (origin) {
    const self = new URL(c.req.url).origin;
    const allowed = allowedOrigins(c.env.ALLOWED_ORIGINS ?? '');
    if (origin !== self && !allowed.has(origin)) {
      throw new ApiError(403, 'origin_not_allowed', 'Origen no permitido.');
    }
    if (origin !== self) {
      c.header('Access-Control-Allow-Origin', origin);
      c.header('Vary', 'Origin');
      if (c.req.method === 'OPTIONS') {
        c.header('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE');
        c.header('Access-Control-Allow-Headers', 'Authorization,Content-Type,If-Match');
        c.header('Access-Control-Max-Age', '600');
        return c.body(null, 204);
      }
    }
  }
  await next();
});

// Límite de tamaño: 64 KB por defecto; ingesta por lotes e importaciones algo más.
const tooLarge = () => { throw new ApiError(413, 'too_large', 'La petición es demasiado grande.'); };
const smallBody = bodyLimit({ maxSize: 64 * 1024, onError: tooLarge });
const largeBody = bodyLimit({ maxSize: 512 * 1024, onError: tooLarge });
app.use('/api/*', (c, next) => {
  const p = new URL(c.req.url).pathname;
  return /^\/api\/(ingest\/|receipts\/|prices\/import\/|admin\/legacy\/sheets\/)/.test(p) ? largeBody(c, next) : smallBody(c, next);
});

// Avisos al dispositivo: tras cada petición que cambia algo (que puede haber creado avisos), se envían los pendientes en
// segundo plano. Sin pendientes es una sola sentencia sobre un índice parcial vacío.
app.use('/api/*', async (c, next) => {
  await next();
  if (c.req.method === 'GET' || c.req.method === 'OPTIONS' || c.res.status >= 400) return;
  let ctx: ExecutionContext | null = null;
  try { ctx = c.executionCtx as ExecutionContext; } catch { ctx = null; }
  ctx?.waitUntil(dispatchPush(c.env.DB).catch((e) => console.error('push', String(e))));
});

app.get('/api/health', (c) => c.json({ ok: true }));

// Autenticación: toda ruta bajo /api/ excepto las públicas exige un ID token válido.
const PUBLIC = [/^\/api\/health$/, /^\/api\/public\//, /^\/api\/ingest\//];
app.use('/api/*', async (c, next) => {
  const path = new URL(c.req.url).pathname;
  if (PUBLIC.some((re) => re.test(path))) return next();
  try {
    const auth = await verifyIdToken(bearer(c.req.header('Authorization')), {
      projectId: c.env.FIREBASE_PROJECT_ID,
      mode: c.env.AUTH_MODE,
      requestHost: new URL(c.req.url).hostname,
    });
    c.set('auth', auth);
  } catch (e) {
    if (e instanceof AuthError) {
      const msg = e.code === 'expired' ? 'La sesión ha caducado. Vuelve a iniciar sesión.' : 'Sesión no válida.';
      throw new ApiError(401, `auth_${e.code}`, msg);
    }
    throw e;
  }
  // El perfil propio (alta de alias) es la única ruta autenticada que no exige perfil existente.
  const user = await c.env.DB.prepare('SELECT * FROM users WHERE firebase_uid = ?1').bind(c.var.auth.uid).first<UserRow>();
  if (user) {
    if (user.status !== 'active') throw new ApiError(403, 'user_blocked', 'Tu cuenta está bloqueada.');
    if (c.var.auth.authTime < user.tokens_valid_after) throw new ApiError(401, 'auth_revoked', 'La sesión fue revocada. Vuelve a iniciar sesión.');
    c.set('user', user);
  } else if (!(path === '/api/me' && (c.req.method === 'GET' || c.req.method === 'POST'))) {
    throw new ApiError(403, 'profile_required', 'Completa tu registro eligiendo un alias.');
  }
  await next();
});

app.route('/api/me', meRoutes);
app.route('/api/trips', tripRoutes);
app.route('/api/friends', friendRoutes);
app.route('/api/availability', availabilityRoutes);
app.route('/api/public', catalogRoutes);
app.route('/api/ingest', ingestRoutes);
app.route('/api/trips', planRoutes);
app.route('/api/trips', expenseRoutes);
app.route('/api', shoppingRoutes);
app.route('/api', shoppingListRoutes);
app.route('/api', socialRoutes);
app.route('/api/geo', geoRoutes);
app.route('/api/admin/runs', runAdminRoutes);
app.route('/api/public', weatherRoutes);
app.route('/api/public', holidayRoutes);
app.route('/api/public', fuelRoutes);
app.route('/api/push', pushRoutes);
app.route('/api/trips', packingRoutes);
app.route('/api/public', kmHistoryRoutes);

app.all('/api/*', () => {
  throw new ApiError(404, 'not_found', 'Ruta no encontrada.');
});

app.onError((err, c) => {
  if (err instanceof ApiError) return c.json({ error: { code: err.code, message: err.message } }, err.status);
  if (err instanceof HTTPException) return c.json({ error: { code: 'http', message: err.message } }, err.status);
  const msg = String((err as Error)?.message ?? err);
  if (/D1_ERROR|SQLITE_CONSTRAINT/.test(msg) && /UNIQUE/.test(msg)) {
    return c.json({ error: { code: 'conflict', message: 'Ya existe un registro igual.' } }, 409);
  }
  if (/daily limit|exceeded/i.test(msg)) {
    return c.json({ error: { code: 'quota', message: 'Se ha alcanzado el límite gratuito diario. Los datos siguen disponibles en modo lectura cuando sea posible.' } }, 503);
  }
  console.error('unhandled', msg);
  return c.json({ error: { code: 'internal', message: 'Error interno. Inténtalo de nuevo.' } }, 500);
});

export default {
  fetch: app.fetch,
  // Cada hora (minuto 17): refresca la previsión caducada de las estaciones consultadas en las últimas 48 h (como mucho 6
  // por pasada). La limpieza de contadores sigue siendo diaria, a las 03 UTC.
  async scheduled(ctrl: ScheduledController, env: AppEnv['Bindings']) {
    const nowMs = ctrl.scheduledTime || Date.now();
    // Cada 20 min: previsión de hasta 3 estaciones consultadas (cabe en 10 ms de CPU). La pasada de las 03:00 UTC hace
    // solo la limpieza diaria de contadores.
    const d = new Date(nowMs);
    if (d.getUTCHours() === 3 && d.getUTCMinutes() < 20) {
      await purgeRateLimits(env.DB);
      await purgeGeoUsage(env.DB);
      await purgeWeatherUsage(env.DB, nowMs);
      return;
    }
    await cronRefreshForecasts(env.DB, env, nowMs);
    // Avisos de nevada recién creados (y cualquier otro pendiente) al dispositivo.
    await dispatchPush(env.DB, nowMs).catch((e) => console.error('push', String(e)));
  },
} satisfies ExportedHandler<AppEnv['Bindings']>;

export { app };

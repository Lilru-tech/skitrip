// Precio de referencia del combustible para el presupuesto: la última media diaria guardada de la provincia (1 sentencia).
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { ApiError } from '../http';
import { FUEL_PROVINCES, FUEL_SOURCE } from '../../core/fuel';

export const fuelRoutes = new Hono<AppEnv>();

fuelRoutes.get('/fuel', async (c) => {
  const province = c.req.query('provincia') ?? '43';
  if (!FUEL_PROVINCES[province]) throw new ApiError(422, 'validation', 'Provincia no disponible.');
  const { results } = await c.env.DB.prepare(
    `SELECT day, product, avg_millis, min_millis, stations, fetched_at FROM fuel_prices
     WHERE province = ?1 AND day = (SELECT MAX(day) FROM fuel_prices WHERE province = ?1)`,
  ).bind(province).all<{ day: string; product: 'diesel' | 'gasoline95'; avg_millis: number; min_millis: number; stations: number; fetched_at: number }>();
  c.header('Cache-Control', 'public, max-age=1800');
  return c.json({
    province, provinceName: FUEL_PROVINCES[province], day: results[0]?.day ?? null, source: FUEL_SOURCE,
    prices: Object.fromEntries(results.map((r) => [r.product, { avgMillis: r.avg_millis, minMillis: r.min_millis, stations: r.stations }])),
  });
});

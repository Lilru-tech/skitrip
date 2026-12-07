// Festivos y vacaciones escolares en las fechas elegidas (ficha de estación). 1 sentencia: periodos que se solapan con
// las fechas y, por calendario y tipo, hasta qué día hay calendario publicado (solo periodos de todo el territorio).
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { ApiError } from '../http';
import { daysBetween, eachDay, isValidDate, todayMadrid } from '../../core/dates';
import { calendarDays, HOLIDAY_CALENDARS, HOLIDAY_MAX_DAYS, HOLIDAY_SOURCE, type HolidayKind, type HolidayPeriod } from '../../core/holidays';

export const holidayRoutes = new Hono<AppEnv>();

interface Row { kind: 'p' | 'k'; calendar_id: string; hk: HolidayKind; start_date: string | null; end_date: string | null; name: string | null; scope: 'all' | 'part' | null; parts: string | null; fetched_at: number | null }

holidayRoutes.get('/holidays', async (c) => {
  const today = todayMadrid();
  const from = c.req.query('desde') ?? today;
  const to = c.req.query('hasta') ?? from;
  if (!isValidDate(from) || !isValidDate(to)) throw new ApiError(422, 'validation', 'Fechas no válidas (AAAA-MM-DD).');
  if (to < from) throw new ApiError(422, 'validation', 'La fecha final no puede ser anterior a la inicial.');
  if (daysBetween(from, to) >= HOLIDAY_MAX_DAYS) throw new ApiError(422, 'validation', `Como mucho ${HOLIDAY_MAX_DAYS} días.`);
  const { results } = await c.env.DB.prepare(
    `SELECT 'p' AS kind, calendar_id, kind AS hk, start_date, end_date, name, scope, parts, fetched_at FROM holiday_periods WHERE end_date >= ?1 AND start_date <= ?2
     UNION ALL
     SELECT 'k', calendar_id, kind, NULL, MAX(end_date), NULL, NULL, NULL, MAX(fetched_at) FROM holiday_periods WHERE scope = 'all' GROUP BY calendar_id, kind`,
  ).bind(from, to).all<Row>();
  const periods: HolidayPeriod[] = [];
  const known = new Map<string, Record<HolidayKind, string | null>>();
  let fetchedAt: number | null = null;
  for (const r of results) {
    if (r.kind === 'p') periods.push({ calendarId: r.calendar_id, kind: r.hk, start: r.start_date!, end: r.end_date!, name: r.name!, scope: r.scope!, parts: r.parts });
    else {
      const k = known.get(r.calendar_id) ?? { public: null, school: null };
      k[r.hk] = r.end_date;
      known.set(r.calendar_id, k);
      if (r.fetched_at != null && (fetchedAt == null || r.fetched_at > fetchedAt)) fetchedAt = r.fetched_at;
    }
  }
  const days = eachDay(from, to);
  return c.json({ from, to, days, calendars: calendarDays(days, periods, known), fetchedAt, source: HOLIDAY_SOURCE });
});

/** Días de festivo o vacaciones escolares de un calendario (para marcar el calendario de disponibilidad). Solo periodos
 * de todo el territorio; un festivo local o de parte de la comunidad no se marca. Como mucho una temporada (200 días). */
export const HOLIDAY_MARKS_MAX_DAYS = 200;
holidayRoutes.get('/holidays/marks', async (c) => {
  const cal = c.req.query('calendario') ?? 'es-ct';
  const from = c.req.query('desde') ?? '';
  const to = c.req.query('hasta') ?? '';
  if (!HOLIDAY_CALENDARS.some((h) => h.id === cal)) throw new ApiError(422, 'validation', 'Calendario desconocido.');
  if (!isValidDate(from) || !isValidDate(to) || to < from) throw new ApiError(422, 'validation', 'Fechas no válidas (AAAA-MM-DD).');
  if (daysBetween(from, to) >= HOLIDAY_MARKS_MAX_DAYS) throw new ApiError(422, 'validation', `Como mucho ${HOLIDAY_MARKS_MAX_DAYS} días.`);
  const { results } = await c.env.DB.prepare(
    `SELECT kind, start_date, end_date, name FROM holiday_periods WHERE calendar_id = ?1 AND scope = 'all' AND end_date >= ?2 AND start_date <= ?3 ORDER BY start_date`,
  ).bind(cal, from, to).all<{ kind: HolidayKind; start_date: string; end_date: string; name: string }>();
  const days: Record<string, string[]> = {};
  for (const r of results) {
    const label = r.kind === 'school' ? `Vacaciones: ${r.name}` : `Festivo: ${r.name}`;
    for (const d of eachDay(r.start_date < from ? from : r.start_date, r.end_date > to ? to : r.end_date)) {
      const list = (days[d] ??= []);
      if (!list.includes(label)) list.push(label);
    }
  }
  c.header('Cache-Control', 'public, max-age=3600');
  return c.json({ calendar: cal, from, to, days, source: HOLIDAY_SOURCE });
});

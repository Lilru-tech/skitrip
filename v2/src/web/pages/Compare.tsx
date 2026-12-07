// Comparar estaciones: distancia por carretera (sin inventar la que falta), estado de apertura separado de la
// actualidad del dato, dominios con sus estaciones miembro (sin contar dos veces) y puntuación con pesos editables.
// Dos contextos: «Esquiar ahora» (solo recomienda estaciones con apertura confirmada) y «Planificar un viaje» (compara
// todas; el estado de hoy no predice las fechas del viaje).
import { useEffect, useMemo, useState } from 'react';
import { get, post } from '../api';
import { Freshness, ReportAge, ReportDate, StatusBadge } from '../components/Badges';
import { ErrorState, Loading, Empty } from '../components/States';
import { AREA_KIND_LABEL, centsToInput, euros, kmText, MODALITY_LABEL, parseEuros, plural, range } from '../format';
import { useKeyedResource, useResource } from '../hooks';
import { Link, setQuery, useLocation, usePageTitle } from '../router';
import { topLevel, type Catalog, type CatalogArea } from '../catalog';
import { DEFAULT_WEIGHTS, scoreRows, type Weights } from '../../core/score';
import { combineStatus, costsByArea, countStatuses, noOpenNotice, RESORT_STATUS_LABEL, resortStatus, snowStateText, tripCostMissing, type AreaCost, type CostByAreaInput, type ResortStatusInfo, type StatusCounts } from '../../core/compare';
import type { Trip } from '../types';
import { routeProvenance } from '../../core/legacy';
import { OriginPicker } from '../components/OriginPicker';
import { customRouteMap, setCustomOrigin, useCustomOrigin } from '../origin';
import type { LegacyComment } from '../catalog';
import { runEntry } from '../catalog';
import { entryCatalogRuns, entryRunsNow, type EntryCatalogRuns, type RunsNow } from '../../core/runs';
import { ForecastSummaryText, type CompareForecast } from '../components/Forecast';
import { weatherCriterion, type Criterion, type CriterionEntry } from '../../core/trip-criteria';
import { todayMadrid } from '../../core/dates';
import { CatalogRunsText, NowRunsText, RUNS_CRITERION, RunsIssueDetail, RunsProvenance } from '../components/Runs';
import { toggleFavorite, useFavorites } from '../favorites';

type Mode = 'lodging' | 'lodging_forfait';
type Context = 'plan' | 'ahora';
/** Km que puntúan en «Nieve abierta ahora»: solo los del dato elegido si es reciente y fiable (snow.rank), nunca snow.openKm tal cual. */
const snowRankKm = (a: CatalogArea) => (a.snow?.rank ? a.snow.rank.openKm : null);
const WEIGHT_LABEL: Record<keyof Weights, string> = { snowNow: 'Nieve abierta ahora', size: 'Km de pistas', distance: 'Cercanía', vibe: 'Ambiente', cost: 'Coste', runs: 'Variedad de pistas', weather: 'Condiciones meteorológicas' };
const SLIDERS: (keyof Weights)[] = ['snowNow', 'size', 'runs', 'distance', 'vibe'];
// El coste solo puntúa con un viaje elegido y presupuestos completos (mismas fechas y condiciones); sin eso, su peso
// efectivo es 0. Al planificar, la nieve de hoy no puntúa por defecto (no dice nada de las fechas del viaje).
const INITIAL_WEIGHTS: Record<Context, Weights> = { plan: { ...DEFAULT_WEIGHTS, snowNow: 0 }, ahora: { ...DEFAULT_WEIGHTS } };

/** Orden de la lista: la puntuación (por defecto) u otro dato. Lo que falta va siempre al final, nunca como 0. */
type SortKey = 'score' | 'openKm' | 'distance' | 'totalKm' | 'cost';
const SORT_LABEL: Record<SortKey, string> = { score: 'Puntuación', openKm: 'Km abiertos hoy', distance: 'Más cerca', totalKm: 'Km de pistas', cost: 'Coste por persona' };
type View = 'cards' | 'table';

/** Pistas de una entrada: catálogo (propio o suma de sus estaciones) y abiertas del parte vigente. */
function entryRuns(area: CatalogArea, members: CatalogArea[], nowMs: number): { cat: EntryCatalogRuns; now: RunsNow } {
  return {
    cat: entryCatalogRuns(runEntry(area.id, area.runs), members.map((m) => runEntry(m.id, m.runs))),
    now: entryRunsNow(area.snow, area.snow ? [] : members.map((m) => m.snow), nowMs),
  };
}

/** Estado de una entrada de primer nivel: su propio parte o, en un dominio sin parte, el de sus estaciones. */
function entryStatus(area: CatalogArea, members: CatalogArea[], nowMs: number): ResortStatusInfo {
  if (area.snow || members.length === 0) return resortStatus(area.snow, nowMs);
  return combineStatus(members.map((m) => resortStatus(m.snow, nowMs)));
}

export function ComparePage() {
  usePageTitle('Comparar');
  const { query } = useLocation();
  const originQ = query.get('origen');
  const origin = originQ === 'sabadell' || originQ === 'personal' ? originQ : 'tarragona';
  // Origen personalizado: el catálogo se pide sin rutas propias (base Tarragona) y sus rutas se sustituyen por las
  // calculadas para el punto elegido; sin punto confirmado no se muestra ninguna distancia como si fuera suya.
  const custom = useCustomOrigin();
  const customRoutes = useMemo(() => (origin === 'personal' && custom && custom.routes.length ? customRouteMap(custom) : null), [origin, custom]);
  const fixedOrigin = origin === 'personal' ? 'tarragona' : origin;
  const mode: Mode = query.get('modalidad') === 'lodging_forfait' ? 'lodging_forfait' : 'lodging';
  const ctx: Context = query.get('contexto') === 'ahora' ? 'ahora' : 'plan';
  const catalog = useResource(() => get<Catalog>(`/api/public/catalog?origin=${fixedOrigin}`), [fixedOrigin]);
  const [maxKmText, setMaxKmText] = useState('300');
  const maxKm = Math.max(0, Number(maxKmText) || 0);
  const [weightsBy, setWeightsBy] = useState(INITIAL_WEIGHTS);
  const sortQ = query.get('orden') as SortKey | null;
  const view: View = query.get('vista') === 'tabla' ? 'table' : 'cards';
  const onlyFav = query.get('favoritas') === '1';
  const favorites = useFavorites();
  const setWeights = (w: Weights) => setWeightsBy((all) => ({ ...all, [ctx]: w }));

  // Coste por persona de un viaje: presupuestos completos de sus candidaturas, calculados cada uno en su estación.
  const tripId = query.get('viaje');
  const trips = useResource(() => get<{ trips: Trip[] }>('/api/trips').catch(() => ({ trips: [] as Trip[] })), []);
  const trip = trips.data?.trips.find((t) => t.id === tripId) ?? null;
  // Transporte del coste desde la salida elegida arriba. Desde una salida distinta de la del viaje, los peajes guardados
  // no valen: se indican por recorrido (esta salida → cada estación) y el que falta queda pendiente. Los de una salida
  // no pasan a otra: van con la salida (y, en el origen personalizado, con su punto).
  const tripOrigin = trip?.originId ?? 'tarragona';
  const otherOrigin = !!trip && origin !== tripOrigin;
  const originKey = origin === 'personal' ? (custom ? `personal:${custom.lat},${custom.lon}` : 'personal') : origin;
  const [fixedTolls, setFixedTolls] = useState<Record<string, Record<string, number | null>>>({});
  const tollsByArea = useMemo(() => (origin === 'personal' ? custom?.tollsByArea ?? {} : fixedTolls[origin] ?? {}), [origin, custom, fixedTolls]);
  const setAreaTolls = (areaId: string, v: number | null) => (origin === 'personal'
    ? custom && setCustomOrigin({ ...custom, tollsByArea: { ...custom.tollsByArea, [areaId]: v } })
    : setFixedTolls((t) => ({ ...t, [origin]: { ...t[origin], [areaId]: v } })));
  const givenTolls = Object.fromEntries(Object.entries(tollsByArea).filter(([, v]) => v != null).sort(([a], [b]) => a.localeCompare(b)));
  const roadsKey = customRoutes ? `${custom!.lat},${custom!.lon},${custom!.checkedOn}` : '';
  // Los costes van ligados a la selección que los pidió (viaje, versión, salida, rutas y peajes): al cambiarla no se
  // reutilizan los anteriores; hasta que llegue la respuesta nueva (o si falla) el coste queda pendiente.
  const costKey = !trip || (origin === 'personal' && !customRoutes) ? null : JSON.stringify([trip.id, trip.version, origin, roadsKey, otherOrigin ? givenTolls : null]);
  const costs = useKeyedResource(costKey, () => {
    if (!trip) return Promise.resolve(null);
    const path = `/api/trips/${trip.id}/cost-comparison`;
    if (origin === 'personal') {
      if (!custom || !customRoutes) return Promise.resolve(null);
      return post<CostResponse>(path, { roads: Object.fromEntries(custom.routes.map((r) => [r.areaId, r.roadKm])), tollsByArea: givenTolls });
    }
    return otherOrigin ? post<CostResponse>(path, { originId: origin, tollsByArea: givenTolls }) : get<CostResponse>(path);
  });
  // Estaciones de las candidaturas del viaje (para pedir sus peajes): se conservan mientras se recalcula, por viaje.
  const [tollAreasBy, setTollAreasBy] = useState<Record<string, TollArea[]>>({});
  const freshTollAreas = costs.data?.transport?.tollAreas;
  useEffect(() => {
    if (trip && freshTollAreas?.length) setTollAreasBy((m) => ({ ...m, [trip.id]: freshTollAreas.map(({ areaId, name }) => ({ areaId, name })) }));
  }, [trip?.id, freshTollAreas]);
  const tollAreas = trip ? tollAreasBy[trip.id] ?? freshTollAreas ?? null : null;
  const costByArea = useMemo(() => {
    if (!trip || !costs.data || !catalog.data) return null;
    const parentOf = new Map(catalog.data.links.map((l) => [l.child_id, l.parent_id]));
    return costsByArea(costs.data.options, (id) => parentOf.get(id) ?? id);
  }, [trip, costs.data, catalog.data]);
  const tripMissing = trip ? tripCostMissing(trip) : [];
  const anyComplete = !!costByArea && [...costByArea.values()].some((c) => c.perPersonCents != null);
  const costActive = !!trip && tripMissing.length === 0 && anyComplete;
  const weights: Weights = costActive ? weightsBy[ctx] : { ...weightsBy[ctx], cost: 0 };

  // Previsión de las fechas del viaje (al planificar): solo caché; si no hay, lo indica y la próxima pasada horaria la descarga.
  const forecastIds = useMemo(() => (catalog.data ? topLevel(catalog.data).flatMap((e) => [e.area.id, ...e.members.map((m) => m.id)]) : []), [catalog.data]);
  const forecastKey = ctx === 'plan' && trip?.startDate && trip.endDate && forecastIds.length ? `${trip.startDate}|${trip.endDate}|${forecastIds.join(',')}` : null;
  const forecast = useKeyedResource(forecastKey, () => get<{ areas: CompareForecast[] }>(`/api/public/forecast?areas=${encodeURIComponent(forecastIds.join(','))}&desde=${trip!.startDate}&hasta=${trip!.endDate}`));
  const forecastBy = forecast.data ? new Map(forecast.data.areas.map((a) => [a.areaId, a])) : forecast.error ? 'error' as const : forecastKey ? 'loading' as const : undefined;

  const groups = useMemo(() => {
    if (!catalog.data) return null;
    const nowMs = Date.now();
    if (origin === 'personal' && !customRoutes) return null;
    const withRoute = (a: CatalogArea): CatalogArea => (customRoutes ? { ...a, route: customRoutes.get(a.id) ?? null } : a);
    const entries = topLevel(catalog.data).map((e) => ({ area: withRoute(e.area), members: e.members.map(withRoute), status: entryStatus(e.area, e.members, nowMs), runs: entryRuns(e.area, e.members, nowMs) }));
    const near = entries.filter((e) => e.area.route?.roadKm != null && e.area.route.roadKm <= maxKm);
    const far = entries.filter((e) => e.area.route?.roadKm != null && e.area.route.roadKm > maxKm);
    const noRoute = entries.filter((e) => e.area.route?.roadKm == null);
    // «Esquiar ahora»: solo se puntúan y recomiendan las abiertas confirmadas; el resto se lista aparte, sin puntuar.
    const candidates = ctx === 'ahora' ? near.filter((e) => e.status.status === 'open') : near;
    // Tiempo: se aplica a todas las candidatas o a ninguna (con su motivo); inactivos, su peso es 0.
    const plan = ctx === 'plan';
    const fc = forecast.data ? new Map(forecast.data.areas.map((a) => [a.areaId, a])) : null;
    const critEntries: CriterionEntry[] = candidates.map((e) => ({
      id: e.area.id, name: e.area.name,
      points: fc?.has(e.area.id) ? [{ id: e.area.id, name: e.area.name }] : e.members.filter((m) => fc?.has(m.id)).map((m) => ({ id: m.id, name: m.name })),
    }));
    const weatherCrit: Criterion = !plan ? { active: false, reason: 'Solo al planificar un viaje.' } : trip?.startDate && trip.endDate && !fc
      ? { active: false, reason: forecast.error ? `No se ha podido cargar la previsión: ${forecast.error}` : 'Cargando la previsión…' }
      : weatherCriterion(trip?.startDate ?? null, trip?.endDate ?? null, todayMadrid(), critEntries, new Map([...(fc?.values() ?? [])].map((a) => [a.areaId, { freshness: a.freshness, days: a.ski ?? [] }])));
    const effective: Weights = { ...weights, weather: weatherCrit.active ? weights.weather : 0 };
    const scored = scoreRows(candidates.map((e) => ({
      id: e.area.id, costPerPersonCents: costActive ? costByArea?.get(e.area.id)?.perPersonCents ?? null : null, roadKm: e.area.route?.roadKm ?? null,
      totalKm: e.area.snow?.totalKm ?? e.area.officialTotalKm, openKmNow: snowRankKm(e.area), vibe: e.area.vibe,
      // Planificar: total comparable del catálogo. Esquiar ahora: abiertas con parte vigente (nunca el catálogo en su lugar).
      runs: ctx === 'plan' ? e.runs.cat.comparableTotal : e.runs.now.open,
      weather: weatherCrit.active ? weatherCrit.value.get(e.area.id) ?? null : null,
    })), effective);
    const byId = new Map(candidates.map((e) => [e.area.id, e]));
    return {
      ranked: scored.map((s) => ({ ...byId.get(s.id)!, score: s })),
      unknownNow: ctx === 'ahora' ? near.filter((e) => e.status.status === 'unknown') : [],
      closedNow: ctx === 'ahora' ? near.filter((e) => e.status.status === 'closed' || e.status.status === 'off_season') : [],
      far, noRoute, weatherCrit,
      counts: { all: countStatuses(entries.map((e) => e.status.status)), filtered: countStatuses(near.map((e) => e.status.status)) },
    };
  }, [catalog.data, maxKm, weights, ctx, costActive, costByArea, origin, customRoutes, forecast.data, forecast.error, trip?.startDate, trip?.endDate]);

  const sortKey: SortKey = sortQ && sortQ in SORT_LABEL && (sortQ !== 'cost' || costActive) ? sortQ : 'score';
  const shown = useMemo(() => {
    if (!groups) return null;
    const fav = <T extends { area: CatalogArea }>(list: T[]) => (onlyFav ? list.filter((e) => favorites.includes(e.area.id)) : list);
    const ranked = fav(groups.ranked);
    const value = (e: (typeof ranked)[number]): number | null => {
      switch (sortKey) {
        case 'openKm': return e.status.status === 'unknown' || !e.area.snow ? null : e.area.snow.openKm;
        case 'distance': return e.area.route?.roadKm != null ? -e.area.route.roadKm : null;
        case 'totalKm': return e.area.snow?.totalKm ?? e.area.officialTotalKm;
        case 'cost': { const c = costByArea?.get(e.area.id)?.perPersonCents; return c != null ? -c : null; }
        default: return null;
      }
    };
    const sorted = sortKey === 'score' ? ranked : [...ranked].sort((a, b) => {
      const va = value(a), vb = value(b);
      if (va == null || vb == null) return va == null ? (vb == null ? 0 : 1) : -1;
      return vb - va;
    });
    return { ranked: sorted, unknownNow: fav(groups.unknownNow), closedNow: fav(groups.closedNow), far: fav(groups.far), noRoute: fav(groups.noRoute) };
  }, [groups, sortKey, onlyFav, favorites, costByArea]);

  const originName = origin === 'tarragona' ? 'Tarragona' : origin === 'sabadell' ? 'Sabadell' : custom?.label ?? 'tu origen';
  const card = (e: { area: CatalogArea; members: CatalogArea[]; status: ResortStatusInfo; runs: { cat: EntryCatalogRuns; now: RunsNow } }, extra: { rank?: number; score?: ReturnType<typeof scoreRows>[number] } = {}) => (
    <AreaCard key={e.area.id} area={e.area} members={e.members} status={e.status} runs={e.runs} mode={mode} origin={originName} ctx={ctx} cost={!trip ? undefined : costByArea ? costByArea.get(e.area.id) ?? null : costs.error ? 'error' : 'loading'} forecast={forecastBy} favorite={favorites.includes(e.area.id)} {...extra} />
  );

  return (
    <div className="page page-wide">
      <div className="page-head">
        <h1>Comparar</h1>
        <Link to="/fuentes" className="btn btn-ghost btn-small">Fuentes de datos</Link>
      </div>

      <nav className="tabs context-tabs" aria-label="Para qué comparas">
        {([['plan', 'Planificar un viaje'], ['ahora', 'Esquiar ahora']] as [Context, string][]).map(([id, label]) => (
          <Link key={id} to={`/comparar${id === 'ahora' ? '?contexto=ahora' : ''}`} className="tab" aria-current={ctx === id ? 'page' : undefined}
            onClick={(ev) => { ev.preventDefault(); setQuery('contexto', id === 'plan' ? null : id); }}>{label}</Link>
        ))}
      </nav>
      <details className="compare-help">
        <summary>{ctx === 'ahora' ? 'Solo estaciones abiertas con dato de hoy. Cómo se compara' : 'Todas las estaciones, abiertas o no. Cómo se compara'}</summary>
        <p className="muted">
          {ctx === 'ahora'
            ? 'Solo se recomiendan estaciones con apertura confirmada por su fuente y dato vigente. Las cerradas o con estado desconocido se listan aparte.'
            : 'Se comparan todas las estaciones, abiertas o no: el estado de hoy no predice cómo estarán en las fechas del viaje. Por eso la nieve de hoy no puntúa por defecto.'}
        </p>
        <p className="muted small">{ctx === 'ahora'
          ? 'Pistas abiertas: las del parte vigente frente al total del mismo parte. Sin parte vigente no se muestran las del catálogo en su lugar.'
          : 'Número de pistas: el catálogo de cada estación, que no garantiza qué pistas estarán abiertas en las fechas del viaje.'} {RUNS_CRITERION}</p>
        <p className="muted small">Las ofertas de cada estación se muestran en su ficha en modo «{MODALITY_LABEL[mode]}». Son orientativas, con fechas del proveedor.</p>
      </details>

      <section className="panel stack" aria-labelledby="cmp-f">
        <h2 id="cmp-f">Filtros</h2>
        <div className="filters">
          <div className="field field-inline">
            <label htmlFor="cmp-origin">Salida desde</label>
            <select id="cmp-origin" value={origin} onChange={(e) => setQuery('origen', e.target.value === 'tarragona' ? null : e.target.value)}>
              <option value="tarragona">Tarragona</option>
              <option value="sabadell">Sabadell</option>
              <option value="personal">{custom ? `Mi origen: ${custom.label.length > 28 ? `${custom.label.slice(0, 27)}…` : custom.label}` : 'Otra dirección o punto del mapa…'}</option>
            </select>
          </div>
          <div className="field field-inline">
            <label htmlFor="cmp-km">Máximo por carretera (km)</label>
            <input id="cmp-km" type="number" inputMode="numeric" min={0} max={2000} step={10} value={maxKmText} onChange={(e) => setMaxKmText(e.target.value)} />
          </div>
          <fieldset className="radio-group">
            <legend>Modalidad</legend>
            {(['lodging', 'lodging_forfait'] as Mode[]).map((m) => (
              <label key={m} className="radio"><input type="radio" name="cmp-mode" checked={mode === m} onChange={() => setQuery('modalidad', m === 'lodging' ? null : m)} /> {MODALITY_LABEL[m]}</label>
            ))}
          </fieldset>
          <div className="field field-inline">
            <label htmlFor="cmp-trip">Coste por persona de</label>
            <select id="cmp-trip" value={trip?.id ?? ''} onChange={(e) => setQuery('viaje', e.target.value || null)}>
              <option value="">Ningún viaje (el coste no puntúa)</option>
              {(trips.data?.trips ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
        </div>
        {origin === 'personal' && <OriginPicker key={custom ? `${custom.lat},${custom.lon}` : 'none'} origin={custom} />}
        <CostContext trip={trip} missing={tripMissing} loading={costs.loading} error={costs.error} active={costActive} anyCandidates={!!costs.data?.options.length}
          transport={otherOrigin ? { originName, contextKey: `${trip!.id}|${originKey}`, areas: tollAreas, tolls: tollsByArea, setAreaTolls, ready: origin !== 'personal' || !!customRoutes } : null} hasTrips={(trips.data?.trips.length ?? 0) > 0} />
        <details className="weights">
          <summary>Pesos de la puntuación</summary>
          <div className="weights-grid">
            {[...(costActive ? ['cost' as const] : []), ...SLIDERS, ...(ctx === 'plan' ? ['weather' as const] : [])].map((k) => (
              <div key={k} className="field">
                <label htmlFor={`w-${k}`}>{WEIGHT_LABEL[k]}: <strong>{Math.round(weights[k] * 100)}</strong></label>
                <input id={`w-${k}`} type="range" min={0} max={100} step={5} value={Math.round(weights[k] * 100)}
                  onChange={(e) => setWeights({ ...weights, [k]: Number(e.target.value) / 100 })} />
              </div>
            ))}
          </div>
          <p className="muted small">Un dato que falta puntúa 0 en ese criterio y se indica: un coste pendiente nunca cuenta como 0 € ni como el más barato. El coste solo puntúa con un viaje elegido y presupuestos completos. El après-ski se muestra, pero todavía no forma parte de la puntuación.</p>
          <p className="muted small"><strong>Variedad de pistas</strong> empieza a 0. Más pistas suman más puntos; los colores son informativos y no puntúan. {ctx === 'plan'
            ? 'Al planificar cuenta el número de pistas del catálogo de cada estación, que no garantiza qué estará abierto en las fechas del viaje.'
            : 'Ahora cuentan las pistas abiertas con un parte vigente; sin parte vigente el criterio queda sin dato.'} Km de pistas y número de pistas miden cosas relacionadas: si subes los dos, el tamaño de la estación pesa más. Ningún otro peso cambia solo.</p>
          {ctx === 'plan' && groups && (
            <div className="stack-s" data-testid="trip-criteria">
              <p className="muted small"><strong>Condiciones meteorológicas</strong> empieza a 0 y se aplica a todas las estaciones o a ninguna: lluvia y horas con rachas de 60 km/h o más en la franja de esquí (09–17 h), con el modelo más desfavorable y solo con previsión próxima para todos los días del viaje; la nieve nueva y la temperatura no puntúan. La falta de previsión nunca suma. Los festivos y vacaciones de tus fechas están en la ficha de cada estación: son los mismos para todas, así que no puntúan.</p>
              <p className="small" data-testid="weather-criterion">{groups.weatherCrit.active ? <span className="tag tag-ok">Tiempo: se aplica</span> : <span className="tag tag-quiet">Tiempo: no se aplica</span>} {groups.weatherCrit.active ? 'Todas las estaciones tienen previsión próxima vigente de al menos 2 modelos comunes.' : groups.weatherCrit.reason}</p>
            </div>
          )}
          <p className="muted small">La <strong>cobertura</strong> dice qué parte de la puntuación se calcula con datos disponibles. No indica si la estación está abierta: eso lo dice su estado.</p>
        </details>
      </section>

      {catalog.loading && !catalog.data && <Loading label="Cargando estaciones…" />}
      {origin === 'personal' && !customRoutes && catalog.data && (
        <p className="muted">Elige y confirma tu punto de salida para ver las distancias. No se muestran las de Tarragona o Sabadell como si fueran tuyas.</p>
      )}
      {catalog.error && !catalog.data && <ErrorState message={catalog.error} onRetry={catalog.reload} />}
      {groups && shown && (
        <>
          <div className="list-tools" role="group" aria-label="Orden y vista">
            <div className="field field-inline">
              <label htmlFor="cmp-sort">Ordenar por</label>
              <select id="cmp-sort" value={sortKey} onChange={(e) => setQuery('orden', e.target.value === 'score' ? null : e.target.value)}>
                {(Object.keys(SORT_LABEL) as SortKey[]).filter((k) => k !== 'cost' || costActive).map((k) => <option key={k} value={k}>{SORT_LABEL[k]}</option>)}
              </select>
            </div>
            <label className="chip"><input type="checkbox" checked={onlyFav} onChange={(e) => setQuery('favoritas', e.target.checked ? '1' : null)} /> Solo favoritas{favorites.length > 0 && ` (${favorites.length})`}</label>
            <div className="segmented" role="radiogroup" aria-label="Vista">
              {([['cards', 'Tarjetas'], ['table', 'Tabla']] as [View, string][]).map(([v, label]) => (
                <label key={v} className="chip"><input type="radio" name="cmp-view" checked={view === v} onChange={() => setQuery('vista', v === 'table' ? 'tabla' : null)} /> {label}</label>
              ))}
            </div>
          </div>
          {onlyFav && favorites.length === 0 && <p className="muted small">Todavía no tienes favoritas: márcalas con la estrella de cada estación.</p>}
          <StatusOverview all={groups.counts.all} filtered={groups.counts.filtered} maxKm={maxKm} />
          <section className="stack" aria-labelledby="cmp-near">
            <h2 id="cmp-near">{ctx === 'ahora' ? `Abiertas a ${maxKm} km o menos` : `A ${maxKm} km o menos por carretera`} <span className="count">{shown.ranked.length}</span></h2>
            {shown.ranked.length === 0 ? (
              ctx === 'ahora'
                ? <Empty title="Ninguna estación abierta confirmada dentro de esa distancia"><p>Revisa las de estado desconocido más abajo o cambia a «Planificar un viaje» para comparar todas.</p></Empty>
                : <Empty title="Ninguna estación dentro de esa distancia"><p>Sube el máximo de kilómetros.</p></Empty>
            ) : view === 'table' ? (
              <CompareTable rows={shown.ranked} ctx={ctx} showRank={sortKey === 'score'} costByArea={trip ? costByArea : undefined} favorites={favorites} mode={mode} />
            ) : (
              <ol className="area-list" aria-label={ctx === 'ahora' ? 'Estaciones abiertas dentro de la distancia' : 'Estaciones dentro de la distancia'}>
                {shown.ranked.map((e, i) => card(e, { rank: sortKey === 'score' ? i + 1 : undefined, score: e.score }))}
              </ol>
            )}
          </section>
          {shown.unknownNow.length > 0 && (
            <section className="stack" aria-labelledby="cmp-unknown">
              <h2 id="cmp-unknown">Estado desconocido <span className="count">{shown.unknownNow.length}</span></h2>
              <p className="muted small">No hay un dato vigente de apertura: pueden estar abiertas o no. No se recomiendan ni se dan por cerradas; consulta su web oficial.</p>
              <ul className="area-list" aria-label="Estaciones con estado desconocido">{shown.unknownNow.map((e) => card(e))}</ul>
            </section>
          )}
          {shown.closedNow.length > 0 && (
            <details className="panel">
              <summary>Cerradas o fuera de temporada ahora <span className="count">{shown.closedNow.length}</span></summary>
              <p className="muted small">Cierre confirmado por su fuente con dato vigente. Sus fichas siguen disponibles para planificar fechas futuras.</p>
              <ul className="area-list" aria-label="Estaciones cerradas ahora">{shown.closedNow.map((e) => card(e))}</ul>
            </details>
          )}
          {shown.far.length > 0 && (
            <details className="panel">
              <summary>Más lejos de {maxKm} km <span className="count">{shown.far.length}</span></summary>
              <ul className="area-list" aria-label="Estaciones fuera de la distancia">{shown.far.map((e) => card(e))}</ul>
            </details>
          )}
          {shown.noRoute.length > 0 && (
            <section className="stack" aria-labelledby="cmp-noroute">
              <h2 id="cmp-noroute">Sin distancia por carretera <span className="count">{shown.noRoute.length}</span></h2>
              <p className="muted small">No tenemos la ruta por carretera desde {originName}: no se filtran ni se tratan como cercanas.</p>
              <ul className="area-list" aria-label="Estaciones sin distancia por carretera">{shown.noRoute.map((e) => card(e))}</ul>
            </section>
          )}
        </>
      )}
      <GeneralTips />
    </div>
  );
}

/** Contexto del criterio de coste: viaje elegido, condiciones comparadas y qué falta para activarlo. */
type TollArea = { areaId: string; name: string };
type CostResponse = { options: CostByAreaInput[]; transport?: { tolls: 'trip' | 'per_route'; tollAreas: (TollArea & { given: boolean })[] } };
type TransportInfo = {
  originName: string; ready: boolean;
  /** Viaje y salida: al cambiar, los campos se rehacen con los importes de ese contexto (nunca los del anterior). */
  contextKey: string;
  /** Estaciones con candidaturas; null mientras no se conocen. */
  areas: TollArea[] | null;
  tolls: Record<string, number | null>; setAreaTolls: (areaId: string, v: number | null) => void;
};
function CostContext({ trip, missing, loading, error, active, anyCandidates, transport, hasTrips }: {
  trip: Trip | null; missing: string[]; loading: boolean; error: string | null; active: boolean; anyCandidates: boolean; hasTrips: boolean;
  /** Salida distinta de la del viaje: el transporte se calcula desde ella y sus peajes se indican aparte. */
  transport: TransportInfo | null;
}) {
  if (!trip) {
    return <p className="muted small">{hasTrips ? 'Elige un viaje para comparar el coste completo por persona en sus fechas y condiciones.' : <>Para comparar costes, <Link to="/viajes">crea un viaje</Link> con fechas, noches y días de esquí y añade candidaturas con precio.</>} Los precios «desde» de las fichas son referencias aparte y no puntúan.</p>;
  }
  const people = trip.participantsPlanned;
  const cond = [
    trip.startDate && trip.endDate ? range(trip.startDate, trip.endDate) : null,
    trip.nights != null ? plural(trip.nights, 'noche', 'noches') : null,
    people != null ? `${plural(people, 'persona', 'personas')}${trip.childrenAges.length ? ` (${trip.childrenAges.length} menor${trip.childrenAges.length === 1 ? '' : 'es'})` : ''}` : 'personas: las del viaje',
    trip.rooms != null ? plural(trip.rooms, 'habitación', 'habitaciones') : null,
    trip.skiDays != null ? `${plural(trip.skiDays, 'día', 'días')} de forfait` : null,
  ].filter(Boolean).join(' · ');
  return (
    <div className="notice stack-s" role="status" aria-label="Coste del viaje">
      <p><strong>Coste por persona de «{trip.name}»</strong>: {cond}.</p>
      <p className="small">Cada estación usa la candidatura con presupuesto completo más barata para esas mismas condiciones: alojamiento o paquete, forfait si no va incluido, alquiler, transporte y compra del viaje. Si falta alguna partida, el coste queda pendiente.</p>
      {transport && <TransportTolls key={transport.contextKey} t={transport} />}
      {loading && <p className="small muted">Calculando costes…</p>}
      {error && <p className="small text-warn">No se pudieron calcular los costes: {error} El coste queda pendiente: no se usan importes de otra selección.</p>}
      {!active && !loading && !error && (
        <p className="small text-warn">El coste no puntúa todavía: {missing.length ? `al viaje le faltan ${missing.join(', ')}` : anyCandidates ? 'ninguna candidatura tiene el presupuesto completo' : 'el viaje no tiene candidaturas con precio'}. <Link to={missing.length ? `/viajes/${trip.id}` : `/viajes/${trip.id}/presupuesto`}>{missing.length ? 'Completar el viaje' : 'Ver presupuesto'}</Link></p>
      )}
    </div>
  );
}

/**
 * Peajes desde una salida distinta de la del viaje, uno por recorrido (esta salida → cada estación con candidaturas):
 * los guardados no se dan por buenos y el de una estación nunca se usa para otra. Sin dato, ese coste queda pendiente.
 */
function TransportTolls({ t }: { t: TransportInfo }) {
  const [drafts, setDrafts] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(t.tolls).map(([k, v]) => [k, centsToInput(v)])));
  const [bad, setBad] = useState<string[]>([]);
  if (!t.ready) return <p className="small muted">El transporte se calculará desde tu origen cuando confirmes el punto de salida.</p>;
  const applyOne = (areaId: string) => {
    const v = parseEuros(drafts[areaId] ?? '');
    const invalid = v != null && Number.isNaN(v);
    setBad((b) => (invalid ? [...new Set([...b, areaId])] : b.filter((x) => x !== areaId)));
    if (!invalid && v !== (t.tolls[areaId] ?? null)) t.setAreaTolls(areaId, v);
  };
  const areas = t.areas ?? [];
  const given = areas.filter((a) => t.tolls[a.areaId] != null).length;
  return (
    <div className="stack-s">
      <p className="small">Transporte desde <strong>{t.originName}</strong>, no desde la salida del viaje. Los peajes guardados en el viaje no se aplican a esta salida: indica los de cada recorrido (0 si no hay). Los que no indiques quedan pendientes.</p>
      {t.areas == null ? <p className="small muted">Buscando las estaciones de las candidaturas…</p> : areas.length > 0 && (
        <form className="stack-s" aria-label="Peajes por recorrido" onSubmit={(e) => { e.preventDefault(); areas.forEach((a) => applyOne(a.areaId)); }}>
          <p className="small">{given === areas.length ? 'Peajes indicados en todos los recorridos.' : `Peajes indicados en ${given} de ${plural(areas.length, 'recorrido', 'recorridos')}.`}</p>
          {areas.map((a) => (
            <div key={a.areaId} className="field field-inline">
              <label htmlFor={`cmp-tolls-${a.areaId}`}>Peajes por coche hasta {a.name}, ida y vuelta (€)</label>
              <input id={`cmp-tolls-${a.areaId}`} type="text" inputMode="decimal" value={drafts[a.areaId] ?? ''} aria-invalid={bad.includes(a.areaId) || undefined}
                aria-describedby={`cmp-tolls-${a.areaId}-st`} onChange={(e) => setDrafts((d) => ({ ...d, [a.areaId]: e.target.value }))} onBlur={() => applyOne(a.areaId)} />
              <span id={`cmp-tolls-${a.areaId}-st`} className="small muted">{t.tolls[a.areaId] != null ? 'indicado' : 'pendiente'}</span>
            </div>
          ))}
          <div><button type="submit" className="btn btn-secondary btn-small">Aplicar peajes</button></div>
          {bad.length > 0 && <p className="small text-warn">Escribe importes como 24,50 o déjalos vacíos.</p>}
        </form>
      )}
    </div>
  );
}

const countsText = (c: StatusCounts) => [
  `${c.open} ${c.open === 1 ? 'abierta' : 'abiertas'}`, `${c.closed} ${c.closed === 1 ? 'cerrada' : 'cerradas'}`,
  `${c.off_season} fuera de temporada`, `${c.unknown} con estado desconocido`,
].join(' · ');

/** Resumen de apertura del catálogo completo y de los resultados del filtro, con aviso si no hay ninguna abierta. */
function StatusOverview({ all, filtered, maxKm }: { all: StatusCounts; filtered: StatusCounts; maxKm: number }) {
  const notice = noOpenNotice(all);
  const filteredNotice = noOpenNotice(filtered);
  return (
    <section className="stack-s" aria-label="Estado de apertura">
      {notice && (
        <div className="notice notice-warn" role="status">
          <p><strong>{notice.allClosed ? 'Todas las estaciones del catálogo están cerradas.' : 'No hay ninguna estación abierta confirmada en el catálogo.'}</strong> {notice.text}</p>
        </div>
      )}
      {!notice && filteredNotice && filtered.total > 0 && (
        <div className="notice notice-warn" role="status">
          <p><strong>{filteredNotice.allClosed ? `Todas las estaciones a ${maxKm} km o menos están cerradas.` : `Ninguna estación abierta confirmada a ${maxKm} km o menos.`}</strong> {filteredNotice.text}</p>
        </div>
      )}
      <dl className="status-summary">
        <div><dt>Catálogo completo ({all.total})</dt><dd>{countsText(all)}</dd></div>
        <div><dt>Con tu filtro ({filtered.total})</dt><dd>{countsText(filtered)}</dd></div>
      </dl>
    </section>
  );
}

/** Consejos generales del grupo (comentarios «global» de la hoja antigua publicados por administración). */
function GeneralTips() {
  const r = useResource(() => get<{ tips: LegacyComment[]; note: string }>('/api/public/tips').catch(() => ({ tips: [], note: '' })), []);
  if (!r.data?.tips.length) return null;
  return (
    <section className="panel stack" aria-labelledby="cmp-tips">
      <h2 id="cmp-tips">Consejos generales <span className="count">{r.data.tips.length}</span></h2>
      <p className="small muted">{r.data.note}</p>
      <ul className="comment-list" aria-label="Consejos generales de la hoja antigua">
        {r.data.tips.map((c) => (
          <li key={c.id} className="comment comment-legacy">
            <p className="comment-meta">De la hoja antigua · escrito por «{c.legacyAuthorName ?? 'sin nombre'}»{c.dateText && ` · ${c.dateText}`}
              {c.linkedAlias && <> · <span className="tag tag-quiet">vinculado a {c.linkedAlias}</span></>}</p>
            <p className="comment-body">{c.body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AreaCard({ area, members, status, runs, mode, score, rank, origin, ctx, cost, forecast, favorite }: {
  area: CatalogArea; members: CatalogArea[]; status: ResortStatusInfo; runs: { cat: EntryCatalogRuns; now: RunsNow }; mode: Mode; origin: string; ctx: Context; rank?: number; favorite: boolean;
  /** undefined = sin viaje elegido (no se muestra); null = el viaje no tiene candidaturas en esta estación;
   * 'loading' / 'error' = aún no hay costes de la selección actual (nunca se muestran los de otra). */
  cost?: AreaCost | null | 'loading' | 'error';
  /** Previsión de las fechas del viaje por estación (un dominio, por cada estación miembro). undefined = no se muestra. */
  forecast?: Map<string, CompareForecast> | 'loading' | 'error';
  score?: ReturnType<typeof scoreRows>[number];
}) {
  const href = `/estaciones/${area.id}${mode === 'lodging_forfait' ? '?modalidad=lodging_forfait' : ''}`;
  const r = area.route;
  const prov = r ? routeProvenance(r) : null;
  const closed = status.status === 'closed' || status.status === 'off_season';
  const snow = area.snow;
  // Resumen: estado y antigüedad del parte, distancia, km abiertos de totales, pistas (catálogo al planificar, abiertas ahora), coste y
  // puntuación. Procedencia, fechas de captura, métodos y explicaciones largas en «Ver detalles»; las advertencias que
  // cambian la lectura del dato (ruta antigua, estado desconocido, parte desactualizado, no puntúa) siguen visibles.
  // Km abiertos del parte vigente (null sin parte vigente), visibles en el resumen en los dos contextos; al planificar
  // se puntúa el total, así que el total sigue al lado.
  const openKm = !snow || status.status === 'unknown' ? null : snow.openKm;
  const totalKm = snow?.totalKm ?? area.officialTotalKm;
  return (
    <li className={`area-card${closed ? ' is-closed' : ''}`}>
      <div className="area-card-head">
        <h3><Link to={href}>{rank != null && <span className="rank">{rank}.</span>} {area.name}</Link></h3>
        <span className="area-card-actions">
          <FavoriteButton id={area.id} name={area.name} on={favorite} />
          <StatusBadge info={status} />
        </span>
      </div>
      {status.status === 'unknown' && (
        <p className="status-note">Estado desconocido: {status.reason}{status.lastKnown ? ` (último estado publicado: ${status.lastKnown})` : ''}. No se da por cerrada.</p>
      )}
      {ctx === 'plan' && closed && <p className="small muted">Hoy no abre; puede estar abierta en las fechas de tu viaje.</p>}
      <dl className="area-facts">
        <div><dt>Parte</dt><dd>{snow ? <ReportAge date={snow.sourceDate} at={snow.observedAt} freshness={snow.freshness} /> : 'Sin parte'}</dd></div>
        <div><dt>Distancia</dt><dd>{r?.roadKm != null ? <>{kmText(r.roadKm)}{r.durationMin != null && ` · ${Math.floor(r.durationMin / 60)} h ${r.durationMin % 60} min aprox.`}</> : `sin distancia desde ${origin}`}
          {prov?.level === 'legacy' && <span className="small text-warn"> · {prov.label}</span>}
          {r?.notes && r.source.startsWith('Geoapify') && <span className="small muted"> · {r.notes}</span>}</dd></div>
        {ctx === 'plan'
          ? <div><dt>Km de pistas</dt><dd data-testid={`cmp-km-${area.id}`}>{openKm != null
            ? <><strong>{kmText(openKm)} abiertos</strong> de {kmText(totalKm)}</>
            : <>{kmText(totalKm)} <span className="muted small">· abiertos hoy: {status.status === 'unknown' ? 'sin dato vigente' : 'la fuente no los publica'}</span></>}
            {closed && openKm === 0 && <span className="muted small"> · 0 km abiertos no significa que no haya nieve</span>}</dd></div>
          : <div><dt>Km abiertos</dt><dd data-testid={`cmp-km-${area.id}`}>{openKm != null ? `${kmText(openKm)} de ${kmText(totalKm)}` : status.status === 'unknown' ? 'sin dato vigente' : 'la fuente no publica km abiertos'}
          {closed && openKm === 0 && <span className="muted small"> · 0 km abiertos no significa que no haya nieve</span>}</dd></div>}
        <div><dt>{ctx === 'ahora' ? 'Pistas abiertas' : 'Número de pistas'}</dt><dd>{ctx === 'ahora'
          ? <NowRunsText now={runs.now} name={area.name} catalogTotal={runs.cat.comparableTotal ?? runs.cat.own?.total ?? null} reportDate={snow?.sourceDate} />
          : <CatalogRunsText cat={runs.cat} name={area.name} runs={area.runs} />}</dd></div>
        {cost !== undefined && <div><dt>Coste por persona</dt><dd><CostText cost={cost} /></dd></div>}
        {forecast !== undefined && <div><dt>Previsión del viaje</dt><dd><ForecastCell forecast={forecast} area={area} members={members} /></dd></div>}
      </dl>
      {score && (
        <p className="score-line">
          <strong>Puntuación {score.score.toLocaleString('es-ES')}</strong> <span className="muted small">(cobertura {Math.round(score.coverage * 100)} %)</span>
          {score.missing.length > 0 && <span className="tag tag-warn">Falta: {score.missing.map((k) => WEIGHT_LABEL[k].toLowerCase()).join(', ')} (puntúa 0)</span>}
        </p>
      )}
      <details className="area-more">
        <summary>Ver detalles<span className="visually-hidden"> de {area.name}</span></summary>
        <dl className="area-facts">
          <div><dt>Tipo</dt><dd>{AREA_KIND_LABEL[area.kind] ?? area.kind}</dd></div>
          <div><dt>Parte de nieve</dt><dd>{snow ? <><SnowKm open={snow.openKm} total={snow.totalKm} opStatus={snow.opStatus} omitState /> <Freshness state={snow.freshness} at={snow.observedAt} /><ReportDate date={snow.sourceDate} />
            {snow.rank?.excluded && <span className="snow-excluded small">no puntúa en «nieve abierta ahora»: {snow.rank.label ?? snow.rank.excluded}</span>}</> : 'sin dato'}</dd></div>
          <div><dt>Ruta</dt><dd>{r ? <>{r.accessName}{prov && <span className="muted small"> · {prov.label}</span>}</> : 'sin ruta'}</dd></div>
          <div><dt>Km totales</dt><dd>{kmText(area.officialTotalKm)}{area.totalKmSource && area.officialTotalKm != null && <span className="muted small"> ({area.totalKmSource})</span>}</dd></div>
          <div><dt>Pistas y variedad</dt><dd>{area.runs ? <RunsProvenance r={area.runs} /> : runs.cat.via === 'members' ? 'suma de las cifras de sus estaciones (en sus fichas)' : 'sin dato'}
            <RunsIssueDetail cat={runs.cat} runs={area.runs} members={members.length > 0} /></dd></div>
          {score && <div><dt>Puntos por criterio</dt><dd className="small">{score.details.filter((d) => d.weight > 0).map((d) => `${WEIGHT_LABEL[d.key]} ${d.normalized == null ? 'sin dato' : Math.round(d.points * 10) / 10}`).join(' · ')}</dd></div>}
          <div><dt>Ambiente / après</dt><dd>{area.vibe ?? 'sin dato'} / {area.apres ?? 'sin dato'} <span className="muted small">(0–10, subjetivo)</span></dd></div>
        </dl>
        {area.legacySnow && (
          <p className="legacy-ref small">Referencia del SkiTrip antiguo ({area.legacySnow.date}): {kmText(area.legacySnow.openKm)} de {kmText(area.legacySnow.totalKm)}. <em>{area.legacySnow.note}</em></p>
        )}
      </details>
      {members.length > 0 && (
        <div className="members small">
          <span className="muted">Incluye:</span>{' '}
          {members.map((m, i) => (
            <span key={m.id}>{i > 0 && ', '}<Link to={`/estaciones/${m.id}${mode === 'lodging_forfait' ? '?modalidad=lodging_forfait' : ''}`}>{m.name}</Link>
              <span className="muted"> ({memberText(m)})</span></span>
          ))}
          <span className="muted"> · cuentan dentro del dominio, no por separado.</span>
        </div>
      )}
    </li>
  );
}

function CostText({ cost }: { cost: AreaCost | null | 'loading' | 'error' }) {
  if (cost === 'loading') return <>coste pendiente <span className="muted small">· calculando</span></>;
  if (cost === 'error') return <>coste pendiente <span className="muted small">· no se ha podido calcular</span></>;
  if (!cost) return <>coste pendiente <span className="muted small">· sin candidaturas del viaje en esta estación</span></>;
  if (cost.perPersonCents == null) return <>coste pendiente <span className="muted small">· {cost.pending.length ? `falta: ${cost.pending.join(', ').toLowerCase()}` : 'ningún presupuesto completo'}</span></>;
  const v = cost.via!;
  return (
    <><strong>{euros(cost.perPersonCents)}</strong>{' '}
      <span className="muted small">· de «{v.title}» ({v.package ? 'paquete con forfait' : 'alojamiento + forfait aparte'}){cost.completeCount > 1 ? `, la más barata de ${cost.completeCount} completas` : ''}{v.hypothetical ? ', calculado en esta estación sin cambiar el viaje' : ''}</span></>
  );
}

/** Estado de una estación miembro de un dominio, con el mismo criterio de vigencia que la tarjeta. */
function memberText(m: CatalogArea): string {
  const st = resortStatus(m.snow, Date.now());
  if (st.status === 'open') return m.snow?.openKm != null ? `abierta, ${m.snow.openKm}/${m.snow.totalKm ?? 'sin dato'} km` : 'abierta';
  return RESORT_STATUS_LABEL[st.status].toLowerCase();
}

/** Km abiertos de totales; con el estado, un cierre confirmado se dice como tal (no «sin dato abiertos de sin dato»). */
export function SnowKm({ open, total, opStatus, omitState = false }: { open: number | null; total: number | null; opStatus?: string; omitState?: boolean }) {
  return <span>{snowStateText({ opStatus: opStatus ?? 'unknown', openKm: open, totalKm: total }, omitState).text}</span>;
}

/** Previsión de las fechas del viaje en una tarjeta: la de la estación o, en un dominio, la de cada estación (sin mezclar). */
function ForecastCell({ forecast, area, members }: { forecast: Map<string, CompareForecast> | 'loading' | 'error'; area: CatalogArea; members: CatalogArea[] }) {
  if (forecast === 'loading') return <span className="muted">cargando…</span>;
  if (forecast === 'error') return <span className="text-warn">no se ha podido cargar</span>;
  const own = forecast.get(area.id);
  const list = own ? [{ name: null as string | null, f: own }] : members.flatMap((m) => { const f = forecast.get(m.id); return f ? [{ name: m.name as string | null, f }] : []; });
  if (!list.length) return <span className="muted">sin punto de previsión</span>;
  return (
    <span data-testid={`cmp-forecast-${area.id}`}>
      {list.map(({ name, f }, i) => (
        <span key={i} className="block small">
          {name && <strong>{name}: </strong>}
          {f.summary.state === 'none'
            ? (f.horizons.every((h) => h === 'beyond' || h === 'past') ? 'Todavía no hay previsión disponible.' : 'Sin previsión guardada todavía; se consulta en la próxima hora.')
            : <ForecastSummaryText s={f.summary} />}
          {f.freshness === 'stale' && <span className="text-warn"> · previsión antigua</span>}
        </span>
      ))}
    </span>
  );
}

/** Estrella de favorita (se guarda en este navegador). */
export function FavoriteButton({ id, name, on }: { id: string; name: string; on: boolean }) {
  return (
    <button type="button" className={`fav-btn${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => toggleFavorite(id)}
      title={on ? 'Quitar de favoritas' : 'Añadir a favoritas'}>
      <span aria-hidden="true">{on ? '★' : '☆'}</span><span className="visually-hidden">Favorita: {name}</span>
    </button>
  );
}

type TableRow = { area: CatalogArea; members: CatalogArea[]; status: ResortStatusInfo; runs: { cat: EntryCatalogRuns; now: RunsNow }; score: ReturnType<typeof scoreRows>[number] };
/** Vista de tabla: las mismas estaciones y datos del resumen de las tarjetas, una fila por estación. */
function CompareTable({ rows, ctx, showRank, costByArea, favorites, mode }: {
  rows: TableRow[]; ctx: Context; showRank: boolean; costByArea: Map<string, AreaCost> | null | undefined; favorites: readonly string[]; mode: Mode;
}) {
  return (
    <div className="table-scroll" data-testid="compare-table">
      <table className="compare-table">
        <thead>
          <tr>
            <th scope="col">Estación</th><th scope="col">Estado</th><th scope="col">Km abiertos</th><th scope="col">Distancia</th>
            <th scope="col">{ctx === 'ahora' ? 'Pistas abiertas' : 'Pistas'}</th>
            {costByArea !== undefined && <th scope="col">Coste/persona</th>}
            <th scope="col">Puntuación</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((e, i) => {
            const snow = e.area.snow;
            const open = !snow || e.status.status === 'unknown' ? null : snow.openKm;
            const total = snow?.totalKm ?? e.area.officialTotalKm;
            const runsN = ctx === 'ahora' ? e.runs.now.open : e.runs.cat.comparableTotal ?? e.runs.cat.own?.total ?? null;
            const cost = costByArea?.get(e.area.id)?.perPersonCents;
            return (
              <tr key={e.area.id}>
                <th scope="row">
                  <FavoriteButton id={e.area.id} name={e.area.name} on={favorites.includes(e.area.id)} />{' '}
                  {showRank && <span className="rank">{i + 1}. </span>}
                  <Link to={`/estaciones/${e.area.id}${mode === 'lodging_forfait' ? '?modalidad=lodging_forfait' : ''}`}>{e.area.name}</Link>
                </th>
                <td><StatusBadge info={e.status} /></td>
                <td>{open != null ? <><strong>{kmText(open)}</strong> <span className="muted small">de {kmText(total)}</span></> : <span className="muted">{kmText(total)} · sin dato hoy</span>}</td>
                <td>{e.area.route?.roadKm != null ? <>{kmText(e.area.route.roadKm)}{e.area.route.durationMin != null && <span className="muted small"> · {Math.floor(e.area.route.durationMin / 60)} h {e.area.route.durationMin % 60} min</span>}</> : <span className="muted">sin ruta</span>}</td>
                <td>{runsN ?? <span className="muted">sin dato</span>}</td>
                {costByArea !== undefined && <td>{cost != null ? euros(cost) : <span className="muted">pendiente</span>}</td>}
                <td>{e.score.score.toLocaleString('es-ES')}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

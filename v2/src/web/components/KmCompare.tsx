// Ficha › Estado actual › «Comparar con otros años»: km esquiables de las mismas fechas (día y mes) en cada temporada con
// datos. Resumen sencillo por temporada; el día a día y la procedencia, plegados. Nada se estima: «Sin dato» donde falte.
import { get } from '../api';
import { useKeyedResource, useResource } from '../hooks';
import { useSession } from '../session';
import type { Trip } from '../types';
import { setQuery } from '../router';
import { dayLong, kmText, numDate, PROVIDER_LABEL } from '../format';
import { ErrorState, Loading } from './States';
import { todayMadrid } from '../../core/dates';
import { KM_ORIGIN_LABEL, KM_RANGE_MAX_DAYS, rangeMmdds, validMmdd, seasonDates, seasonStartOf, type KmDay, type KmSeason } from '../../core/km-history';

interface KmHistoryResponse { areaId: string; from: string; to: string; today: string; firstDataDate: string | null; seasons: KmSeason[] }

const NUM = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
const ddmm = (mmdd: string) => `${mmdd.slice(3)}/${mmdd.slice(0, 2)}`;

/** Texto de un día: cifra, cierre, 0 dudoso o «Sin dato». */
function dayText(d: KmDay) {
  if (d.status === 'value') return <>{kmText(d.openKm)}{d.totalKm != null && <span className="muted"> de {NUM.format(d.totalKm)}</span>}</>;
  if (d.status === 'closed') return <>Cerrada <span className="muted">(0 km)</span></>;
  if (d.status === 'legacy_zero') return <span className="muted">0 o sin dato</span>;
  if (d.status === 'future') return <span className="muted">aún no ha llegado</span>;
  return <span className="muted">Sin dato</span>;
}

/** Enlace a la copia archivada de la que sale la cifra (y si la fecha es la de la copia, no la del parte). */
function ArchiveMark({ d, short }: { d: KmDay; short?: boolean }) {
  if (d.origin !== 'archivo' || !d.archiveUrl) return null;
  return (
    <>{' '}<a className="small" href={d.archiveUrl} target="_blank" rel="noopener noreferrer">{short ? 'copia' : 'copia archivada'}<span className="visually-hidden"> del {numDate(d.date)} (se abre en otra pestaña)</span></a>
      {d.dateBasis === 'copy' && <span className="small muted">{short ? ' †' : ' (fecha de la copia: el parte no la indica)'}</span>}</>
  );
}

function SeasonSummary({ s, single }: { s: KmSeason; single: boolean }) {
  const { summary: m } = s;
  if (single) {
    const d = s.dates.find((x) => x.status !== 'future')!;
    return <><strong>{s.season}</strong> · {dayLong(d.date)}: {dayText(d)}{d.origin === 'antiguo' && <> <span className="tag tag-quiet">sin verificar</span></>}<ArchiveMark d={d} /></>;
  }
  if (m.withData === 0) return <><strong>{s.season}</strong> · <span className="muted">Sin dato</span> en {m.days === 1 ? 'el día' : `los ${m.days} días`}{m.doubtfulZeros > 0 && ` (${m.doubtfulZeros} con «0 o sin dato»)`}</>;
  return (
    <>
      <strong>{s.season}</strong> · <strong>{NUM.format(m.mean!)} km</strong> de media
      <span className="muted"> ({m.withData} de {m.days} días con dato{m.min !== m.max && `; de ${NUM.format(m.min!)} a ${NUM.format(m.max!)} km`}{m.closedDays > 0 && `; ${m.closedDays} cerrada`})</span>
      {m.usesLegacy && <> <span className="tag tag-quiet">sin verificar</span></>}
    </>
  );
}

export function KmCompare({ areaId, name, fromParam, toParam }: { areaId: string; name: string; fromParam: string | null; toParam: string | null }) {
  const today = todayMadrid();
  // Sin fechas en la URL: las de tu próximo viaje (primero uno a esta estación), si caben en el máximo; si no, hoy.
  const { state } = useSession();
  const signedIn = state.status === 'ready';
  const trips = useResource(() => (signedIn ? get<{ trips: Trip[] }>('/api/trips').catch(() => ({ trips: [] as Trip[] })) : Promise.resolve({ trips: [] as Trip[] })), [signedIn]);
  const upcoming = (trips.data?.trips ?? [])
    .filter((t) => t.startDate && t.endDate && t.endDate >= today && (t.status === 'planning' || t.status === 'decided') && rangeMmdds(t.startDate.slice(5), t.endDate.slice(5)))
    .sort((a, b) => Number(b.areaId === areaId) - Number(a.areaId === areaId) || a.startDate!.localeCompare(b.startDate!));
  const tripRange = !fromParam && upcoming[0] ? upcoming[0] : null;
  const from = fromParam && validMmdd(fromParam) ? fromParam : tripRange ? tripRange.startDate!.slice(5) : today.slice(5);
  const to = toParam && validMmdd(toParam) ? toParam : tripRange && !fromParam ? tripRange.endDate!.slice(5) : from;
  const mmdds = rangeMmdds(from, to);
  const key = mmdds ? `${areaId}|${from}|${to}` : null;
  const r = useKeyedResource(key, () => get<KmHistoryResponse>(`/api/public/areas/${encodeURIComponent(areaId)}/km-history?desde=${from}&hasta=${to}`));
  // Fechas de la temporada actual para los selectores (el año no cuenta: se compara día y mes).
  const season = seasonStartOf(today);
  // El 29/02 en una temporada sin él se muestra sobre 2024 (bisiesto).
  const asDate = (mmdd: string) => seasonDates(season, [mmdd])[0] ?? seasonDates(2023, [mmdd])[0];
  const setRange = (f: string, t: string) => { setQuery('kmdesde', f); setQuery('kmhasta', t === f ? null : t); };
  const onFrom = (v: string) => { if (v) { const f = v.slice(5); setRange(f, rangeMmdds(f, to) ? to : f); } };
  const onTo = (v: string) => { if (v) setRange(from, v.slice(5)); };
  const data = r.data && r.data.from === from && r.data.to === to ? r.data : null;
  const single = mmdds?.length === 1;
  // Temporadas con algo que decir (cifra o «0 o sin dato»); las demás se agrupan en una línea «Sin dato en …».
  const withRows = data?.seasons.filter((s) => s.summary.withData > 0 || s.summary.doubtfulZeros > 0) ?? [];
  const empty = data?.seasons.filter((s) => !withRows.includes(s)) ?? [];
  const providers = [...new Set((data?.seasons ?? []).flatMap((s) => s.dates).map((d) => d.provider).filter((p): p is string => !!p))];
  return (
    <div className="stack-s km-compare" data-testid="km-compare">
      <h3>Comparar con otros años</h3>
      <div className="filters">
        <div className="field field-inline">
          <label htmlFor="km-from">Desde</label>
          <input id="km-from" type="date" value={asDate(from)} onChange={(e) => onFrom(e.target.value)} />
        </div>
        <div className="field field-inline">
          <label htmlFor="km-to">Hasta</label>
          <input id="km-to" type="date" value={asDate(to)} onChange={(e) => onTo(e.target.value)} />
        </div>
      </div>
      <p className="small muted">{tripRange && <>Fechas de tu viaje «{tripRange.name}». </>}Solo cuentan el día y el mes: {single ? `el ${ddmm(from)}` : `del ${ddmm(from)} al ${ddmm(to)}`} de cada temporada.</p>
      {!mmdds ? (
        <p className="notice notice-warn small" role="alert">Elige un intervalo de como máximo {KM_RANGE_MAX_DAYS} días dentro de una misma temporada (puede cruzar el año: del 28/12 al 03/01).</p>
      ) : r.error && !data ? <ErrorState message={r.error} onRetry={r.reload} /> : !data ? <Loading label="Cargando km de otros años…" /> : data.seasons.length === 0 ? (
        <p className="small" data-testid="km-compare-empty"><strong>Sin dato</strong>: todavía no hay ningún parte guardado de {name}.</p>
      ) : (
        <>
          <ul className="list km-compare-list" aria-label={`Km esquiables ${single ? `el ${ddmm(from)}` : `del ${ddmm(from)} al ${ddmm(to)}`} por temporada`}>
            {withRows.map((s) => <li key={s.season} data-testid="km-season"><SeasonSummary s={s} single={single} /></li>)}
            {empty.length > 0 && <li data-testid="km-season-empty"><span className="muted">Sin dato</span> en {empty.map((s) => s.season).join(', ')}.</li>}
          </ul>
          {!single && withRows.length > 0 && (
            <details className="area-more">
              <summary>Ver día a día</summary>
              <div className="table-scroll">
                <table className="data-table">
                  <caption className="visually-hidden">Km abiertos por día y temporada</caption>
                  <thead><tr><th scope="col">Día</th>{withRows.map((s) => <th key={s.season} scope="col">{s.season}</th>)}</tr></thead>
                  <tbody>{mmdds.map((m) => (
                    <tr key={m}><th scope="row">{ddmm(m)}</th>{withRows.map((s) => {
                      const d = s.dates.find((x) => x.date.slice(5) === m);
                      return <td key={s.season}>{d ? <>{dayText(d)}{d.origin === 'antiguo' && d.status === 'value' && <span className="muted"> *</span>}<ArchiveMark d={d} short /></> : <span className="muted">no existe</span>}</td>;
                    })}</tr>
                  ))}</tbody>
                </table>
              </div>
              {data.seasons.some((s) => s.dates.some((d) => d.origin === 'antiguo' && d.status === 'value')) && <p className="small muted">* Dato del SkiTrip antiguo, sin verificar.</p>}
              {withRows.some((s) => s.dates.some((d) => d.dateBasis === 'copy')) && <p className="small muted">† Fecha de la copia archivada: el parte no indica la suya.</p>}
            </details>
          )}
          <details className="area-more">
            <summary>Ver detalles<span className="visually-hidden"> de la comparación de km de {name}</span></summary>
            <ul className="small muted run-notes">
              <li>Temporadas revisadas: desde la primera con algún dato de {name}{data.firstDataDate && ` (${numDate(data.firstDataDate)})`} hasta la actual. No existe ninguna fuente pública con los km de cada día de temporadas pasadas.</li>
              <li>{KM_ORIGIN_LABEL.parte[0].toUpperCase() + KM_ORIGIN_LABEL.parte.slice(1)}: solo partes con la fecha publicada por la fuente igual a ese día, del mismo ámbito y sin avisos de calidad. Si hay varias fuentes, la preferente (la oficial antes que un agregador){providers.length > 0 && `; usadas aquí: ${providers.map((p) => PROVIDER_LABEL[p] ?? p).join(', ')}`}.</li>
              <li>«Cerrada»: el parte confirma la estación cerrada o fuera de temporada; cuenta como 0 km esquiables.</li>
              <li>{KM_ORIGIN_LABEL.archivo[0].toUpperCase() + KM_ORIGIN_LABEL.archivo.slice(1)}: días sueltos de temporadas pasadas guardados por Internet Archive (Esquiades desde 2015-16 y algunas webs oficiales), leídos con el mismo lector que la página actual y con enlace a cada copia. Fecha: la publicada en el parte; si la copia no la trae, la de la copia, solo si se hizo a partir de las 09:00. Solo hay unos pocos días por temporada, así que la mayoría de fechas no tienen dato.</li>
              <li>{KM_ORIGIN_LABEL.antiguo}: la serie que guardaba la versión anterior de SkiTrip (Esquiades, desde el 21/12/2025), con la fecha en que se capturó y sin comprobar. Un 0 de esa serie puede ser un «-» (sin dato), así que se muestra como «0 o sin dato» y no entra en la media.</li>
              <li>La media es la de los días con dato de cada temporada; no se rellenan días que faltan ni se toman de otra fecha o de otra estación.</li>
              <li>Lo que había otros años no predice lo que habrá en un viaje futuro.</li>
            </ul>
          </details>
        </>
      )}
    </div>
  );
}

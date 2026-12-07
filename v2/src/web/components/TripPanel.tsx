// Panel del viaje (Resumen): en qué punto está el grupo y cuál es el siguiente paso. Junta lo que ya existe en otras
// pestañas (fechas propuestas y votos, calendario compartido, estación, candidaturas, presupuesto) y la nieve y la
// previsión del destino. Nada se inventa: lo que no se puede cargar se dice y el resto sigue funcionando.
import { get } from '../api';
import { useKeyedResource, useResource } from '../hooks';
import { Link } from '../router';
import { dayShort, euros, kmText, plural } from '../format';
import { topLevel, type Catalog } from '../catalog';
import { combineStatus, resortStatus } from '../../core/compare';
import { daysBetween, todayMadrid } from '../../core/dates';
import type { BudgetResult } from '../../core/budget';
import type { Trip, TripCalendarResponse, TripMember } from '../types';
import { StatusBadge } from './Badges';
import { ForecastSummaryText, type CompareForecast } from './Forecast';

interface Step { text: string; to: string; action: string }

export function TripPanel({ trip, members, meId }: { trip: Trip; members: TripMember[]; meId: string }) {
  const today = todayMadrid();
  const cal = useResource(() => get<TripCalendarResponse>(`/api/availability/trip/${trip.id}`).catch(() => null), [trip.id, trip.version]);
  const budget = useResource(() => get<{ result: BudgetResult }>(`/api/trips/${trip.id}/budget`).catch(() => null), [trip.id, trip.version]);
  const cands = useResource(() => get<{ candidates: { status: string }[] }>(`/api/trips/${trip.id}/candidates`).catch(() => null), [trip.id, trip.version]);
  const catalog = useResource(() => (trip.areaId ? get<Catalog>(`/api/public/catalog?origin=${trip.originId ?? 'tarragona'}`).catch(() => null) : Promise.resolve(null)), [trip.areaId, trip.originId]);

  const entry = trip.areaId && catalog.data ? topLevel(catalog.data).find((e) => e.area.id === trip.areaId || e.members.some((m) => m.id === trip.areaId)) ?? null : null;
  const area = entry ? (entry.area.id === trip.areaId ? entry.area : entry.members.find((m) => m.id === trip.areaId)!) : null;
  const areaMembers = entry && entry.area.id === trip.areaId ? entry.members : [];
  const nowMs = Date.now();
  const status = area ? (area.snow || areaMembers.length === 0 ? resortStatus(area.snow, nowMs) : combineStatus(areaMembers.map((m) => resortStatus(m.snow, nowMs)))) : null;
  const openKm = area?.snow && status && status.status !== 'unknown' ? area.snow.openKm : null;

  const fcIds = area ? [area.id, ...areaMembers.map((m) => m.id)] : [];
  const fcKey = area && trip.startDate && trip.endDate && trip.endDate >= today ? `${fcIds.join(',')}|${trip.startDate}|${trip.endDate}` : null;
  const fc = useKeyedResource(fcKey, () => get<{ areas: CompareForecast[] }>(`/api/public/forecast?areas=${encodeURIComponent(fcIds.join(','))}&desde=${trip.startDate}&hasta=${trip.endDate}`));
  const forecast = fc.data?.areas.find((a) => a.areaId === area?.id) ?? fc.data?.areas[0] ?? null;

  const alias = (id: string) => members.find((m) => m.id === id)?.alias ?? 'alguien';
  const proposals = cal.data?.proposals ?? [];
  const notVoted = proposals.length ? members.filter((m) => proposals.some((p) => !p.votes.some((v) => v.userId === m.id))) : [];
  const notSharing = cal.data ? cal.data.people.filter((p) => !p.shared && members.some((m) => m.id === p.id)) : [];
  const activeCands = (cands.data?.candidates ?? []).filter((c) => c.status !== 'discarded');
  const b = budget.data?.result ?? null;
  const daysLeft = trip.startDate && trip.startDate >= today ? daysBetween(today, trip.startDate) : null;

  // Siguiente paso: el primero que falta, en el orden en que un grupo suele decidir.
  const base = `/viajes/${trip.id}`;
  let step: Step | null = null;
  if (trip.status === 'done' || trip.status === 'cancelled') step = null;
  else if (!trip.startDate || !trip.endDate) {
    step = proposals.length
      ? { text: notVoted.length ? `Votad las fechas propuestas. Falta${notVoted.length === 1 ? '' : 'n'} por votar: ${notVoted.map((m) => (m.id === meId ? 'tú' : m.alias)).join(', ')}.` : 'Todos habéis votado: el organizador puede fijar las fechas.', to: `${base}/calendario`, action: 'Ir a las fechas' }
      : { text: notSharing.length ? `Proponed fechas. Antes, ${notSharing.map((p) => (p.id === meId ? 'tú' : alias(p.id))).join(', ')} ${notSharing.length === 1 ? 'tiene' : 'tienen'} que compartir su calendario con el viaje.` : 'Proponed fechas desde el calendario del viaje: se ven los días en que podéis todos.', to: `${base}/calendario`, action: 'Proponer fechas' };
  } else if (!trip.areaId) step = { text: 'Elegid estación: compáralas con el coste de este viaje.', to: `/comparar?viaje=${trip.id}`, action: 'Comparar estaciones' };
  else if (!activeCands.length) step = { text: 'Apuntad alojamientos (o paquetes con forfait) para comparar precios.', to: `${base}/candidaturas`, action: 'Añadir candidaturas' };
  else if (b && !b.complete) step = { text: `Completad el presupuesto: falta ${b.pending.join(', ').toLowerCase()}.`, to: `${base}/presupuesto`, action: 'Ir al presupuesto' };
  else if (b?.complete) step = { text: 'Todo listo: haced la lista de la compra y apuntad los gastos durante el viaje.', to: `${base}/compra`, action: 'Ir a la compra' };

  return (
    <section className="panel stack trip-panel" aria-labelledby="panel-h" data-testid="trip-panel">
      <div className="trip-panel-head">
        <h2 id="panel-h">En qué punto estáis</h2>
        {daysLeft != null && <span className="tag tag-ok">{daysLeft === 0 ? '¡Es hoy!' : `Faltan ${plural(daysLeft, 'día', 'días')}`}</span>}
      </div>
      {step && (
        <div className="next-step" data-testid="next-step">
          <p><strong>Siguiente paso:</strong> {step.text}</p>
          <Link to={step.to} className="btn btn-primary btn-small">{step.action}</Link>
        </div>
      )}
      <dl className="facts facts-grid">
        <div><dt>Fechas</dt><dd>{trip.startDate && trip.endDate ? `${dayShort(trip.startDate)} → ${dayShort(trip.endDate)}` : proposals.length ? `Por decidir · ${plural(proposals.length, 'propuesta', 'propuestas')}` : 'Por decidir'}</dd></div>
        <div><dt>Estación</dt><dd data-testid="panel-area">{!trip.areaId ? 'Por decidir' : area ? <><Link to={`/estaciones/${area.id}`}>{area.name}</Link>{status && <> <StatusBadge info={status} /></>}</> : catalog.loading ? 'cargando…' : trip.areaId}</dd></div>
        {area && <div><dt>Nieve hoy</dt><dd>{openKm != null ? <><strong>{kmText(openKm)} abiertos</strong> de {kmText(area.snow?.totalKm ?? area.officialTotalKm)}</> : <span className="muted">sin parte vigente</span>}</dd></div>}
        {area && fcKey && <div><dt>Previsión del viaje</dt><dd className="small">{fc.error ? <span className="muted">no se ha podido cargar</span> : !fc.data ? <span className="muted">cargando…</span> : forecast && forecast.summary.state !== 'none' ? <ForecastSummaryText s={forecast.summary} /> : <span className="muted">todavía no hay previsión para esas fechas</span>}</dd></div>}
        <div><dt>Alojamiento</dt><dd>{cands.data ? (activeCands.length ? plural(activeCands.length, 'candidatura', 'candidaturas') : 'Ninguna todavía') : '—'}</dd></div>
        <div><dt>Presupuesto por persona</dt><dd>{!b ? '—' : b.complete && b.perPersonCents != null ? <strong>{euros(b.perPersonCents)}</strong> : b.knownPerPersonCents ? <>al menos {euros(b.knownPerPersonCents)} <span className="muted small">(incompleto)</span></> : <span className="muted">incompleto</span>}</dd></div>
        {cal.data && <div><dt>Calendario compartido</dt><dd>{notSharing.length ? <>{members.length - notSharing.length} de {members.length} <span className="muted small">· falta: {notSharing.map((p) => (p.id === meId ? 'tú' : alias(p.id))).join(', ')}</span></> : `Todos (${members.length})`}</dd></div>}
      </dl>
    </section>
  );
}

import { useState, type FormEvent } from 'react';
import { del, errorMessage, get, patch, post, put } from '../api';
import { Field } from '../components/Field';
import { ErrorState, Loading } from '../components/States';
import { useToast } from '../components/Toast';
import { TripShell } from '../components/TripTabs';
import { useBusy, useResource } from '../hooks';
import type { TripMember } from '../types';

type Kind = 'shared' | 'personal';
interface PackingItem { id: string; name: string; kind: Kind; assigneeId: string | null; assigneeAlias: string | null; done: boolean; readyCount: number }
interface PackingResponse { members: number; items: PackingItem[]; suggestions: Record<Kind, string[]> }

export function TripPackingPage({ tripId }: { tripId: string }) {
  return <TripShell tripId={tripId} tab="equipaje" title="Equipaje">{(d) => <Packing tripId={tripId} members={d.members} />}</TripShell>;
}

const TEXT: Record<Kind, { title: string; lead: string; suggest: string; placeholder: string }> = {
  shared: { title: 'Lo común', lead: 'Lo que lleva una persona para todo el grupo. Elige quién lo lleva; cuando alguien lo marca, está listo para todos.', suggest: 'Añadir lo típico para el grupo', placeholder: 'Por ejemplo: cadenas' },
  personal: { title: 'Lo de cada uno', lead: 'Cada persona marca lo suyo; el resto solo ve cuántos lo tienen listo.', suggest: 'Añadir lo típico de cada uno', placeholder: 'Por ejemplo: casco' },
};

function Packing({ tripId, members }: { tripId: string; members: TripMember[] }) {
  const r = useResource(() => get<PackingResponse>(`/api/trips/${tripId}/packing`), [tripId]);
  if (r.loading && !r.data) return <Loading />;
  if (r.error && !r.data) return <ErrorState message={r.error} onRetry={r.reload} />;
  return (
    <>
      {(['shared', 'personal'] as const).map((k) => <PackingList key={k} kind={k} tripId={tripId} data={r.data!} members={members} reload={r.reload} />)}
    </>
  );
}

function PackingList({ kind, tripId, data, members, reload }: { kind: Kind; tripId: string; data: PackingResponse; members: TripMember[]; reload: () => Promise<void> }) {
  const toast = useToast();
  const { busy, run } = useBusy();
  const [name, setName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const items = data.items.filter((i) => i.kind === kind);
  const done = items.filter((i) => i.done).length;
  const t = TEXT[kind];
  const act = (key: string, fn: () => Promise<unknown>) => run(key, async () => {
    try { await fn(); await reload(); } catch (e) { toast.show(errorMessage(e), 'error'); }
  });
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setErr('Escribe qué hay que llevar.'); return; }
    setErr(null);
    void run('add', async () => {
      try { await post(`/api/trips/${tripId}/packing`, { name: name.trim(), kind }); setName(''); await reload(); } catch (x) { setErr(errorMessage(x)); }
    });
  };
  const hid = `pk-${kind}`;
  return (
    <section className="panel stack" aria-labelledby={hid} data-testid={`packing-${kind}`}>
      <div className="toolbar">
        <h2 id={hid}>{t.title} <span className="count">{done}/{items.length}</span></h2>
        {data.suggestions[kind].length > 0 && (
          <button type="button" className="btn btn-secondary btn-small" disabled={busy !== null} onClick={() => void act('sug', () => post(`/api/trips/${tripId}/packing/suggested`, { kind }))}>{t.suggest}</button>
        )}
      </div>
      <p className="small muted">{t.lead}</p>
      <form className="form-row form-row-end" onSubmit={add} noValidate>
        <Field label={kind === 'shared' ? 'Cosa común' : 'Cosa personal'} value={name} maxLength={80} placeholder={t.placeholder} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn btn-primary" disabled={busy !== null}>{busy === 'add' ? 'Añadiendo…' : 'Añadir'}</button>
      </form>
      {err && <p className="form-error" role="alert">{err}</p>}
      {items.length === 0 ? <p className="muted">Aún no hay nada. {data.suggestions[kind].length > 0 && 'Puedes empezar con lo típico y quitar lo que no toque.'}</p> : (
        <ul className="list" aria-label={t.title}>
          {items.map((it) => (
            <li key={it.id} className={`shop-row ${it.done ? 'is-bought' : ''}`}>
              <div className="check">
                <input id={`pk-${it.id}`} type="checkbox" checked={it.done} disabled={busy !== null}
                  onChange={() => void act(`c-${it.id}`, () => put(`/api/trips/${tripId}/packing/${it.id}/check`, { checked: !it.done }))} />
                <label htmlFor={`pk-${it.id}`}><span className="shop-name">{it.name}</span>{it.done && <span className="visually-hidden"> (listo)</span>}</label>
              </div>
              <div className="cluster-s">
                {kind === 'personal' && <span className="small muted">{it.readyCount} de {data.members} listos</span>}
                {kind === 'shared' && (
                  <label className="small">
                    <span className="visually-hidden">Quién lleva {it.name}</span>
                    <select className="select-small" value={it.assigneeId ?? ''} disabled={busy !== null}
                      onChange={(e) => void act(`a-${it.id}`, () => patch(`/api/trips/${tripId}/packing/${it.id}`, { assigneeId: e.target.value || null }))}>
                      <option value="">Lo lleva: sin decidir</option>
                      {members.map((m) => <option key={m.id} value={m.id}>Lo lleva {m.alias}</option>)}
                    </select>
                  </label>
                )}
                <button type="button" className="btn btn-small btn-ghost" disabled={busy !== null} onClick={() => void act(`d-${it.id}`, () => del(`/api/trips/${tripId}/packing/${it.id}`))}>Quitar<span className="visually-hidden"> {it.name}</span></button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

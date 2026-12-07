// Referencias para rellenar el presupuesto (data/cost-references.json y el precio del combustible del Ministerio).
// Nada se guarda solo: rellenan el formulario y la persona decide si guarda.
import refs from '../../data/cost-references.json';

export interface CostRef { cents: number; label: string; url: string; detail?: string }
type Entry = { cents: number; source: string; detail?: string };
const sources = refs.sources as Record<string, { label: string; url: string }>;
const build = (e: Entry | undefined): CostRef | null => {
  if (!e) return null;
  const s = sources[e.source];
  return s ? { cents: e.cents, label: s.label, url: s.url, detail: e.detail } : null;
};

/** Referencia de una partida para una estación o, si no tiene, la de su dominio. */
export function costRef(kind: 'forfait' | 'rental' | 'tolls', areaId: string | null, parentId?: string | null): CostRef | null {
  if (!areaId) return null;
  const table = (kind === 'tolls' ? refs.tolls.byArea : refs[kind]) as Record<string, Entry>;
  return build(table[areaId]) ?? (parentId ? build(table[parentId]) : null);
}
export const TOLLS_NOTE = refs.tolls.note;
export const REFS_CHECKED_ON = refs.checkedOn;

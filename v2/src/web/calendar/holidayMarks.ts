// Festivos y vacaciones escolares de Cataluña (el grupo sale de Tarragona) para marcar el calendario. Si no se pueden
// cargar, el calendario funciona igual, sin marcas.
import { get, qs } from '../api';
import { useKeyedResource } from '../hooks';

export const MARK_CALENDAR = { id: 'es-ct', label: 'Cataluña' } as const;

export function useHolidayMarks(from: string, to: string): ReadonlyMap<string, string> | undefined {
  const r = useKeyedResource(`${from}|${to}`, () => get<{ days: Record<string, string[]> }>(`/api/public/holidays/marks?${qs({ calendario: MARK_CALENDAR.id, desde: from, hasta: to })}`));
  if (!r.data) return undefined;
  return new Map(Object.entries(r.data.days).map(([d, names]) => [d, names.join(' · ')]));
}

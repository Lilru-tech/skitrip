// Estaciones favoritas: se guardan en este navegador (localStorage), sin cuenta ni servidor. Sirven para filtrar
// Comparar y, si activas los avisos, para avisarte de nevadas en ellas (se envían con la suscripción).
import { useSyncExternalStore } from 'react';

const KEY = 'skitrip:favoritas';
const listeners = new Set<() => void>();
let cache: string | null = null;
let parsed: readonly string[] = [];

function read(): readonly string[] {
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { raw = null; }
  if (raw !== cache) {
    cache = raw;
    try {
      const v = raw ? JSON.parse(raw) : [];
      parsed = Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
    } catch { parsed = []; }
  }
  return parsed;
}

export function getFavorites(): readonly string[] { return read(); }

export function toggleFavorite(id: string) {
  const cur = read();
  const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* sin almacenamiento: no se guarda */ }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) l(); };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(l); window.removeEventListener('storage', onStorage); };
};

export function useFavorites(): readonly string[] {
  return useSyncExternalStore(subscribe, read, () => []);
}

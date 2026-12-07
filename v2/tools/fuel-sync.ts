/**
 * Precio de los carburantes (core/fuel.ts): descarga del servicio REST público del Ministerio para la Transición
 * Ecológica los precios de las gasolineras de Tarragona y Barcelona (2 peticiones), calcula la media y el mínimo de
 * gasóleo A y gasolina 95 y los envía a la ingesta del Worker. Si una provincia falla o trae pocos datos, no envía nada.
 *
 *   SKITRIP_API_URL=… SKITRIP_INGEST_TOKEN=… npx tsx tools/fuel-sync.ts [--dry-run]
 *
 * No imprime la credencial.
 */
import { FUEL_LABEL, FUEL_PROVINCES, summarizeProvince, type FuelRow } from '../src/core/fuel';

const API = (process.env.SKITRIP_API_URL ?? '').replace(/\/$/, '');
const TOKEN = process.env.SKITRIP_INGEST_TOKEN ?? '';
const BASE = (process.env.FUEL_API_URL ?? 'https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes').replace(/\/$/, '');
const DRY = process.argv.includes('--dry-run');

async function main() {
  if (!DRY && (!API || TOKEN.length < 16)) throw new Error('Faltan SKITRIP_API_URL o SKITRIP_INGEST_TOKEN.');
  const rows: FuelRow[] = [];
  for (const [code, name] of Object.entries(FUEL_PROVINCES)) {
    const r = await fetch(`${BASE}/EstacionesTerrestres/FiltroProvincia/${code}`, { headers: { accept: 'application/json', 'user-agent': 'SkiTrip (private non-commercial trip planner)' } });
    if (!r.ok) throw new Error(`Ministerio ${name}: HTTP ${r.status}`);
    const mine = summarizeProvince(await r.json(), code);
    for (const x of mine) console.log(`${name} ${x.day} ${FUEL_LABEL[x.product]}: media ${(x.avgMillis / 1000).toFixed(3)} €/l, mínimo ${(x.minMillis / 1000).toFixed(3)} €/l (${x.stations} gasolineras)`);
    rows.push(...mine);
  }
  if (DRY) { console.log(`Simulación: ${rows.length} filas, no se envía nada.`); return; }
  const r = await fetch(`${API}/api/ingest/fuel`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ rows }) });
  const j = await r.json().catch(() => null) as any;
  if (!r.ok) throw new Error(`POST /api/ingest/fuel: HTTP ${r.status} ${j?.error?.message ?? ''}`);
  console.log(`Guardadas: ${j.written} de ${j.received}.`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });

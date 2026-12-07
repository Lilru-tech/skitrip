// Precio de los carburantes (Ministerio para la Transición Ecológica: servicio REST «Precios de carburantes en las
// gasolineras españolas», datos abiertos, actualización diaria). Solo se guarda la media y el mínimo por provincia y día.

export const FUEL_SOURCE = 'Precio medio en gasolineras de la provincia, del servicio público de precios de carburantes del Ministerio para la Transición Ecológica (datos.gob.es), actualizado a diario.';
export const FUEL_PROVINCES: Record<string, string> = { '43': 'Tarragona', '08': 'Barcelona' };
export type FuelProduct = 'diesel' | 'gasoline95';
export const FUEL_LABEL: Record<FuelProduct, string> = { diesel: 'gasóleo A', gasoline95: 'gasolina 95' };
/** Consumo orientativo de un turismo con equipaje en autopista y puerto de montaña (l/100 km); se puede cambiar. */
export const DEFAULT_LITRES_PER_100KM = 6.5;

const FIELD: Record<FuelProduct, string> = { diesel: 'Precio Gasoleo A', gasoline95: 'Precio Gasolina 95 E5' };

export interface FuelRow { day: string; province: string; product: FuelProduct; avgMillis: number; minMillis: number; stations: number }

/** «1,459» → 1459 milésimas; vacío o fuera de rango (0,5–4 €/l) → null. */
export function parseEuroLitre(s: unknown): number | null {
  if (typeof s !== 'string' || !s.trim()) return null;
  const v = Number(s.trim().replace(',', '.'));
  if (!Number.isFinite(v) || v < 0.5 || v > 4) return null;
  return Math.round(v * 1000);
}

/** «07/12/2026 11:21:33» → «2026-12-07». */
export function parseMinistryDate(s: unknown): string | null {
  const m = typeof s === 'string' ? /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s.trim()) : null;
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/**
 * Media y mínimo por producto de una respuesta de FiltroProvincia. Exige «ResultadoConsulta: OK», fecha y al menos 20
 * gasolineras con precio: una respuesta rara nunca se guarda como precio del día.
 */
export function summarizeProvince(json: any, province: string): FuelRow[] {
  if (!json || json.ResultadoConsulta !== 'OK' || !Array.isArray(json.ListaEESSPrecio)) throw new Error('Respuesta del Ministerio inesperada');
  const day = parseMinistryDate(json.Fecha);
  if (!day) throw new Error('Respuesta del Ministerio sin fecha');
  const out: FuelRow[] = [];
  for (const product of ['diesel', 'gasoline95'] as const) {
    const prices = json.ListaEESSPrecio.map((e: any) => parseEuroLitre(e?.[FIELD[product]])).filter((x: number | null): x is number => x != null);
    if (prices.length < 20) throw new Error(`Provincia ${province}: solo ${prices.length} gasolineras con ${FUEL_LABEL[product]}`);
    out.push({ day, province, product, avgMillis: Math.round(prices.reduce((a: number, b: number) => a + b, 0) / prices.length), minMillis: Math.min(...prices), stations: prices.length });
  }
  return out;
}

/** Céntimos por litro para el presupuesto (redondeado al céntimo). */
export const millisToCents = (m: number) => Math.round(m / 10);

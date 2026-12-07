// Precio del combustible: resumen de la respuesta del Ministerio, ingesta con credencial y API pública. Sin red.
import { env, SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { parseEuroLitre, parseMinistryDate, summarizeProvince } from '../../src/core/fuel';

const TOKEN = 'test-ingest-token';
const ingest = (body: unknown, token = TOKEN) => SELF.fetch('http://localhost/api/ingest/fuel', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const get = async (path: string) => { const r = await SELF.fetch(`http://localhost${path}`); return { status: r.status, json: await r.json<any>() }; };
const station = (d: string, g: string) => ({ Provincia: 'TARRAGONA', 'Precio Gasoleo A': d, 'Precio Gasolina 95 E5': g });

describe('resumen de la respuesta del Ministerio', () => {
  it('media y mínimo por producto; ignora vacíos y valores imposibles', () => {
    expect(parseEuroLitre('1,459')).toBe(1459);
    expect(parseEuroLitre('')).toBeNull();
    expect(parseEuroLitre('0,099')).toBeNull();
    expect(parseMinistryDate('07/12/2026 11:21:33')).toBe('2026-12-07');
    const list = [...Array(30)].map((_, i) => station(i % 2 ? '1,400' : '1,500', i === 0 ? '' : '1,600'));
    const rows = summarizeProvince({ Fecha: '07/12/2026 11:21:33', ResultadoConsulta: 'OK', ListaEESSPrecio: list }, '43');
    expect(rows).toEqual([
      { day: '2026-12-07', province: '43', product: 'diesel', avgMillis: 1450, minMillis: 1400, stations: 30 },
      { day: '2026-12-07', province: '43', product: 'gasoline95', avgMillis: 1600, minMillis: 1600, stations: 29 },
    ]);
  });
  it('una respuesta rara no da precio: sin OK, sin fecha o con pocas gasolineras', () => {
    expect(() => summarizeProvince({ ResultadoConsulta: 'ERROR', ListaEESSPrecio: [] }, '43')).toThrow();
    expect(() => summarizeProvince({ ResultadoConsulta: 'OK', ListaEESSPrecio: [] }, '43')).toThrow(/fecha/);
    expect(() => summarizeProvince({ Fecha: '07/12/2026', ResultadoConsulta: 'OK', ListaEESSPrecio: [station('1,4', '1,5')] }, '43')).toThrow(/gasolineras/);
  });
});

describe('ingesta y API pública', () => {
  it('pide la credencial, valida y devuelve el último día de la provincia', async () => {
    const row = (day: string, product: string, avg: number) => ({ day, province: '43', product, avgMillis: avg, minMillis: avg - 50, stations: 120 });
    expect((await ingest({ rows: [row('2026-12-06', 'diesel', 1450)] }, 'otra-credencial-cualquiera')).status).toBe(401);
    expect((await ingest({ rows: [row('2026-12-06', 'diesel', 99)] })).status).toBe(422);
    expect((await ingest({ rows: [row('2026-12-06', 'diesel', 1450), row('2026-12-06', 'gasoline95', 1550)] })).status).toBe(200);
    expect((await ingest({ rows: [row('2026-12-07', 'diesel', 1460), row('2026-12-07', 'gasoline95', 1560)] })).status).toBe(200);
    // Reenviar el mismo día sustituye, no duplica.
    expect(await (await ingest({ rows: [row('2026-12-07', 'diesel', 1470)] })).json()).toEqual({ written: 1, received: 1 });
    const { status, json } = await get('/api/public/fuel?provincia=43');
    expect(status).toBe(200);
    expect(json).toMatchObject({ province: '43', provinceName: 'Tarragona', day: '2026-12-07', prices: { diesel: { avgMillis: 1470 }, gasoline95: { avgMillis: 1560 } } });
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM fuel_prices').first<{ n: number }>())!.n).toBe(4);
    expect((await get('/api/public/fuel?provincia=99')).status).toBe(422);
    expect((await get('/api/public/fuel?provincia=08')).json).toMatchObject({ day: null, prices: {} });
  });
});

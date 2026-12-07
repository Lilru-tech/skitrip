// Equipaje del viaje: lista común (con quién lo lleva) y lista de cada uno (cada persona marca lo suyo). Todos los
// miembros pueden añadir, marcar y quitar; nadie ve marcas personales de otros, solo cuántos lo tienen listo.
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { requireTripMember } from '../access';
import { ApiError, newId, notFound, now, parseBody } from '../http';
import { zId } from '../schemas';

export const packingRoutes = new Hono<AppEnv>();

const MAX_ITEMS = 200;

/** Lo típico de un viaje de esquí en coche: se añade con un botón y se puede quitar lo que no toque. */
export const PACKING_SUGGESTIONS: Record<'shared' | 'personal', string[]> = {
  shared: ['Cadenas o fundas para la nieve', 'Rascador y líquido anticongelante', 'Botiquín', 'Cargadores y alargador', 'Bolsas para la ropa mojada', 'Juegos para la noche'],
  personal: ['Forfait o tarjeta del forfait', 'DNI o pasaporte (Andorra y Francia)', 'Tarjeta sanitaria', 'Esquís o tabla', 'Botas', 'Bastones', 'Casco', 'Gafas de ventisca y de sol', 'Guantes', 'Braga de cuello', 'Ropa térmica', 'Chaqueta y pantalón de esquí', 'Calcetines de esquí', 'Crema solar y protector labial', 'Ropa y calzado para el apartamento', 'Bañador (spa)'],
};

const zItem = z.object({ name: z.string().trim().min(1).max(80), kind: z.enum(['shared', 'personal']) });

packingRoutes.get('/:id/packing', async (c) => {
  const me = c.get('user').id;
  const tripId = c.req.param('id');
  await requireTripMember(c.env.DB, tripId, me);
  const [items, members] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT i.id, i.name, i.kind, i.assignee_id, u.alias AS assignee_alias,
                             (SELECT COUNT(*) FROM packing_checks k JOIN trip_members m ON m.trip_id = i.trip_id AND m.user_id = k.user_id WHERE k.item_id = i.id) AS checks,
                             EXISTS (SELECT 1 FROM packing_checks k WHERE k.item_id = i.id AND k.user_id = ?2) AS mine
                      FROM packing_items i
                      LEFT JOIN trip_members am ON am.trip_id = i.trip_id AND am.user_id = i.assignee_id
                      LEFT JOIN users u ON u.id = am.user_id
                      WHERE i.trip_id = ?1 ORDER BY i.kind, i.created_at, i.name`).bind(tripId, me),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM trip_members WHERE trip_id = ?1').bind(tripId),
  ]);
  const rows = (items.results ?? []) as { id: string; name: string; kind: 'shared' | 'personal'; assignee_id: string | null; assignee_alias: string | null; checks: number; mine: number }[];
  return c.json({
    members: (members.results?.[0] as { n: number } | undefined)?.n ?? 0,
    items: rows.map((r) => ({
      id: r.id, name: r.name, kind: r.kind,
      assigneeId: r.assignee_alias ? r.assignee_id : null, assigneeAlias: r.assignee_alias,
      // Común: listo si alguien lo ha marcado. Personal: tu marca y cuántos del grupo lo tienen.
      done: r.kind === 'shared' ? r.checks > 0 : r.mine === 1, readyCount: r.checks,
    })),
    suggestions: {
      shared: PACKING_SUGGESTIONS.shared.filter((s) => !rows.some((r) => r.kind === 'shared' && r.name === s)),
      personal: PACKING_SUGGESTIONS.personal.filter((s) => !rows.some((r) => r.kind === 'personal' && r.name === s)),
    },
  });
});

async function countItems(db: D1Database, tripId: string) {
  return (await db.prepare('SELECT COUNT(*) AS n FROM packing_items WHERE trip_id = ?1').bind(tripId).first<{ n: number }>())?.n ?? 0;
}

packingRoutes.post('/:id/packing', async (c) => {
  const me = c.get('user').id;
  const tripId = c.req.param('id');
  await requireTripMember(c.env.DB, tripId, me);
  const b = await parseBody(c, zItem);
  if (await countItems(c.env.DB, tripId) >= MAX_ITEMS) throw new ApiError(422, 'limit', `La lista de equipaje admite ${MAX_ITEMS} cosas como máximo.`);
  const id = newId();
  const r = await c.env.DB.prepare('INSERT OR IGNORE INTO packing_items (id, trip_id, name, kind, created_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(id, tripId, b.name, b.kind, me, now()).run();
  if (!r.meta.changes) throw new ApiError(409, 'duplicate', 'Ya está en la lista.');
  return c.json({ id }, 201);
});

// Añade de golpe las sugerencias que falten de una de las dos listas.
packingRoutes.post('/:id/packing/suggested', async (c) => {
  const me = c.get('user').id;
  const tripId = c.req.param('id');
  await requireTripMember(c.env.DB, tripId, me);
  const { kind } = await parseBody(c, z.object({ kind: z.enum(['shared', 'personal']) }));
  const names = PACKING_SUGGESTIONS[kind];
  if (await countItems(c.env.DB, tripId) + names.length > MAX_ITEMS) throw new ApiError(422, 'limit', `La lista de equipaje admite ${MAX_ITEMS} cosas como máximo.`);
  const t = now();
  const r = await c.env.DB.prepare(`INSERT OR IGNORE INTO packing_items (id, trip_id, name, kind, created_by, created_at)
    SELECT lower(hex(randomblob(16))), ?1, value, ?2, ?3, ?4 + key FROM json_each(?5)`).bind(tripId, kind, me, t, JSON.stringify(names)).run();
  return c.json({ added: r.meta.changes }, 201);
});

async function loadItem(db: D1Database, tripId: string, itemId: string) {
  const it = await db.prepare('SELECT id, kind FROM packing_items WHERE id = ?1 AND trip_id = ?2').bind(itemId, tripId).first<{ id: string; kind: 'shared' | 'personal' }>();
  if (!it) throw notFound('Cosa del equipaje');
  return it;
}

// Quién lleva algo de lo común (null = nadie todavía).
packingRoutes.patch('/:id/packing/:itemId', async (c) => {
  const me = c.get('user').id;
  const tripId = c.req.param('id');
  await requireTripMember(c.env.DB, tripId, me);
  const b = await parseBody(c, z.object({ assigneeId: zId.nullable() }));
  const it = await loadItem(c.env.DB, tripId, c.req.param('itemId'));
  if (it.kind !== 'shared') throw new ApiError(422, 'validation', 'Solo se asigna quién lleva las cosas comunes.');
  if (b.assigneeId && !(await c.env.DB.prepare('SELECT 1 FROM trip_members WHERE trip_id = ?1 AND user_id = ?2').bind(tripId, b.assigneeId).first())) {
    throw new ApiError(422, 'validation', 'Quien lo lleva debe ser miembro del viaje.');
  }
  await c.env.DB.prepare('UPDATE packing_items SET assignee_id = ?2 WHERE id = ?1').bind(it.id, b.assigneeId).run();
  return c.json({ ok: true });
});

packingRoutes.put('/:id/packing/:itemId/check', async (c) => {
  const me = c.get('user').id;
  const tripId = c.req.param('id');
  await requireTripMember(c.env.DB, tripId, me);
  const { checked } = await parseBody(c, z.object({ checked: z.boolean() }));
  const it = await loadItem(c.env.DB, tripId, c.req.param('itemId'));
  if (checked) await c.env.DB.prepare('INSERT OR IGNORE INTO packing_checks (item_id, user_id, checked_at) VALUES (?1, ?2, ?3)').bind(it.id, me, now()).run();
  // Desmarcar lo común lo deja pendiente para todos; lo personal, solo tu marca.
  else if (it.kind === 'shared') await c.env.DB.prepare('DELETE FROM packing_checks WHERE item_id = ?1').bind(it.id).run();
  else await c.env.DB.prepare('DELETE FROM packing_checks WHERE item_id = ?1 AND user_id = ?2').bind(it.id, me).run();
  return c.json({ ok: true });
});

packingRoutes.delete('/:id/packing/:itemId', async (c) => {
  const me = c.get('user').id;
  const tripId = c.req.param('id');
  await requireTripMember(c.env.DB, tripId, me);
  const it = await loadItem(c.env.DB, tripId, c.req.param('itemId'));
  await c.env.DB.prepare('DELETE FROM packing_items WHERE id = ?1').bind(it.id).run();
  return c.json({ ok: true });
});

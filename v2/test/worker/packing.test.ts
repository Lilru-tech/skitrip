// Equipaje: solo miembros; lo común con quién lo lleva y marca compartida; lo personal con marca propia y recuento.
import { describe, expect, it } from 'vitest';
import { api, befriend, signup } from './helpers';

describe('equipaje del viaje', () => {
  it('común, personal, sugerencias, límites y permisos', async () => {
    const a = await signup();
    const b = await signup();
    const x = await signup();
    await befriend(a, b);
    const { trip } = (await api(a.token, 'POST', '/api/trips', { name: 'Equipaje', nights: 2 })).json;
    const inv = (await api(a.token, 'POST', `/api/trips/${trip.id}/invitations`, { userId: b.id })).json;
    await api(b.token, 'POST', `/api/trips/invitations/${inv.invitation.id}/accept`);
    const P = `/api/trips/${trip.id}/packing`;
    expect((await api(x.token, 'GET', P)).status).toBe(404);

    const sug = await api(a.token, 'POST', `${P}/suggested`, { kind: 'personal' });
    expect(sug.status).toBe(201);
    expect(sug.json.added).toBeGreaterThan(10);
    expect((await api(a.token, 'POST', `${P}/suggested`, { kind: 'personal' })).json.added).toBe(0);
    const chains = (await api(a.token, 'POST', P, { name: 'Cadenas', kind: 'shared' })).json.id;
    expect((await api(b.token, 'POST', P, { name: 'Cadenas', kind: 'shared' })).status).toBe(409);

    // Quién lleva lo común: solo miembros.
    expect((await api(a.token, 'PATCH', `${P}/${chains}`, { assigneeId: x.id })).status).toBe(422);
    expect((await api(a.token, 'PATCH', `${P}/${chains}`, { assigneeId: b.id })).status).toBe(200);
    // Lo marca B: listo para todos. Desmarcarlo lo deja pendiente para todos.
    await api(b.token, 'PUT', `${P}/${chains}/check`, { checked: true });
    let la = (await api(a.token, 'GET', P)).json;
    expect(la.items.find((i: any) => i.id === chains)).toMatchObject({ done: true, assigneeAlias: b.alias, kind: 'shared' });
    expect(la.suggestions.personal).toEqual([]);
    expect(la.suggestions.shared.length).toBeGreaterThan(0);

    // Personal: la marca de A no marca a B; ambos ven cuántos lo tienen listo.
    const helmet = la.items.find((i: any) => i.kind === 'personal' && i.name === 'Casco').id;
    await api(a.token, 'PUT', `${P}/${helmet}/check`, { checked: true });
    expect((await api(a.token, 'GET', P)).json.items.find((i: any) => i.id === helmet)).toMatchObject({ done: true, readyCount: 1 });
    const lb = (await api(b.token, 'GET', P)).json;
    expect(lb.members).toBe(2);
    expect(lb.items.find((i: any) => i.id === helmet)).toMatchObject({ done: false, readyCount: 1 });
    expect((await api(a.token, 'PATCH', `${P}/${helmet}`, { assigneeId: b.id })).status).toBe(422);

    await api(a.token, 'PUT', `${P}/${chains}/check`, { checked: false });
    expect((await api(b.token, 'GET', P)).json.items.find((i: any) => i.id === chains).done).toBe(false);
    expect((await api(b.token, 'DELETE', `${P}/${chains}`)).status).toBe(200);
    expect((await api(b.token, 'DELETE', `${P}/${chains}`)).status).toBe(404);
  });
});

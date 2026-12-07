// Proponer fechas avisa al resto del grupo (no a quien propone), en el mismo batch, sin duplicar.
import { describe, expect, it } from 'vitest';
import { api, befriend, signup } from './helpers';

const notices = async (u: { token: string }) => ((await api(u.token, 'GET', '/api/notifications')).json.notifications as any[]).filter((n) => n.kind === 'date_proposal');

describe('avisos de fechas propuestas', () => {
  it('cada miembro salvo quien propone recibe el aviso con el viaje y las fechas', async () => {
    const a = await signup();
    const b = await signup();
    const c = await signup();
    await befriend(a, b);
    await befriend(a, c);
    const { trip } = (await api(a.token, 'POST', '/api/trips', { name: 'Grupo febrero', nights: 2 })).json;
    for (const u of [b, c]) {
      const inv = (await api(a.token, 'POST', `/api/trips/${trip.id}/invitations`, { userId: u.id })).json;
      expect((await api(u.token, 'POST', `/api/trips/invitations/${inv.invitation.id}/accept`)).status).toBe(200);
    }
    const r = await api(b.token, 'POST', `/api/availability/trip/${trip.id}/proposals`, { start: '2027-02-12', end: '2027-02-14' });
    expect(r.status).toBe(201);
    expect(await notices(b)).toHaveLength(0);
    for (const u of [a, c]) {
      const [n] = await notices(u);
      expect(n).toMatchObject({ read_at: null, payload: { tripId: trip.id, tripName: 'Grupo febrero', proposalId: r.json.id, start: '2027-02-12', end: '2027-02-14', byAlias: b.alias } });
    }
    // Repetir la misma propuesta es un conflicto y no crea más avisos.
    expect((await api(b.token, 'POST', `/api/availability/trip/${trip.id}/proposals`, { start: '2027-02-12', end: '2027-02-14' })).status).toBe(409);
    expect(await notices(a)).toHaveLength(1);
  });
});

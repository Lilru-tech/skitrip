import { expect, test } from '@playwright/test';
import { makeUser, newUserPage, signUpUI, waitToast, seasonDay } from './helpers';
import { dayShort } from '../../src/web/format';

// Recorrido completo con dos personas: registro + alias, amistad, compartir calendario,
// marcar días, crear viaje, invitar, aceptar y ver una ventana candidata en el calendario del viaje.
test('dos amigos organizan un viaje y encuentran una ventana candidata', async ({ browser }, info) => {
  test.setTimeout(180_000);
  const ana = makeUser('ana');
  const bea = makeUser('bea');
  const pa = await newUserPage(browser, info);
  const pb = await newUserPage(browser, info);

  await signUpUI(pa, ana);
  await signUpUI(pb, bea);

  // Amistad: Ana busca a Bea por alias y le envía solicitud; Bea la acepta.
  await pa.goto('/#/amigos');
  await pa.getByLabel('Alias', { exact: true }).fill(bea.alias);
  const result = pa.getByRole('list', { name: 'Resultados de la búsqueda' }).getByRole('listitem').filter({ hasText: bea.alias });
  await result.getByRole('button', { name: 'Enviar solicitud' }).click();
  await waitToast(pa, `Solicitud enviada a ${bea.alias}.`);

  await pb.goto('/#/amigos');
  await pb.getByRole('button', { name: `Aceptar a ${ana.alias}` }).click();
  await waitToast(pb, `Ahora eres amigo de ${ana.alias}.`);
  await expect(pb.getByRole('region', { name: /Tus amigos/ }).getByText(ana.alias, { exact: true })).toBeVisible();

  // Ambas comparten su disponibilidad con sus amistades y marcan tres días seguidos de la temporada como libres.
  const days = [seasonDay(4), seasonDay(5), seasonDay(6)];
  for (const p of [pa, pb]) {
    await p.goto('/#/calendario?vista=compartir');
    await p.getByLabel('Todas mis amistades').check();
    await p.getByRole('button', { name: 'Guardar' }).click();
    await waitToast(p, 'Preferencias de compartición guardadas.');
    // En móvil los avisos quedan sobre la barra de acciones del calendario: se cierran para no tapar «Libre».
    const closeToast = p.locator('.toasts').getByRole('button', { name: 'Cerrar aviso' });
    while (await closeToast.count()) await closeToast.first().click();

    await p.goto('/#/calendario');
    await p.locator(`[data-date="${days[0]}"]`).click();
    await p.locator(`[data-date="${days[2]}"]`).click();
    await expect(p.locator('[role="gridcell"][aria-selected="true"]')).toHaveCount(3);
    await p.getByRole('region', { name: 'Aplicar estado a la selección' }).getByRole('button', { name: 'Libre' }).click();
    await waitToast(p, 'Guardado: 3 días como «libre».');
    for (const d of days) await expect(p.locator(`[data-date="${d}"]`)).toHaveAttribute('aria-label', /: libre$/);
  }

  // Ana crea el viaje e invita a Bea.
  const tripName = `Puente ${days[0].slice(0, 4)} ${ana.alias.slice(-4)}`;
  await pa.goto('/#/viajes');
  await pa.getByRole('button', { name: 'Nuevo viaje' }).click();
  const dialog = pa.getByRole('dialog', { name: 'Nuevo viaje' });
  await dialog.getByLabel('Nombre del viaje').fill(tripName);
  await dialog.getByLabel('Noches').fill('2');
  await dialog.getByLabel('Presupuesto por persona (€)').fill('350,50');
  await dialog.getByRole('button', { name: 'Crear viaje' }).click();
  await expect(pa.getByRole('heading', { level: 1, name: tripName })).toBeVisible();
  await expect(pa.getByText('350,50 €')).toBeVisible();
  await pa.getByLabel('Amigo', { exact: true }).selectOption({ label: bea.alias });
  await pa.getByRole('button', { name: 'Enviar invitación' }).click();
  await waitToast(pa, `Invitación enviada a ${bea.alias}.`);

  // Bea acepta la invitación.
  await pb.goto('/#/viajes');
  await pb.getByRole('button', { name: `Aceptar invitación a ${tripName}` }).click();
  await waitToast(pb, `Te has unido a «${tripName}».`);
  await expect(pb.getByRole('link', { name: new RegExp(tripName) })).toBeVisible();

  // Calendario del viaje: aparece la ventana vie 11 → dom 13 con ambas libres.
  await pa.reload();
  await expect(pa.getByRole('region', { name: /Miembros/ }).getByText(bea.alias, { exact: true })).toBeVisible();
  await pa.getByRole('link', { name: 'Calendario del viaje' }).click();
  await expect(pa.getByRole('heading', { level: 1, name: 'Calendario del viaje' })).toBeVisible();
  const isDesktop = (info.project.use.viewport?.width ?? 0) >= 1000;
  const windowRow = isDesktop
    ? pa.locator('.window-table tbody tr').filter({ hasText: dayShort(days[0]) }).first()
    : pa.getByRole('list', { name: 'Ventanas candidatas' }).getByRole('listitem').filter({ hasText: dayShort(days[0]) }).first();
  await expect(windowRow).toBeVisible();
  await expect(windowRow).toContainText(dayShort(days[2]));
  await expect(windowRow).toContainText(isDesktop ? 'Con libres' : 'Encaja con quien está libre');
  await expect(windowRow).toContainText(bea.alias);

  // Proponer esas fechas y votar.
  await windowRow.getByRole('button', { name: /Proponer/ }).click();
  await waitToast(pa, /Fechas propuestas/);
  await pa.getByRole('group', { name: new RegExp(`Tu voto para ${dayShort(days[0])}`) }).getByRole('button', { name: 'Sí' }).click();
  await waitToast(pa, 'Voto guardado: Sí.');
  await expect(pa.getByRole('group', { name: new RegExp(`Tu voto para ${dayShort(days[0])}`) }).getByRole('button', { name: 'Sí' })).toHaveAttribute('aria-pressed', 'true');

  // Usar la propuesta como fechas del viaje (la propietaria puede; Bea, miembro, no ve el botón).
  await pa.getByRole('button', { name: /Usar vie 11 dic a dom 13 dic como fechas del viaje/ }).click();
  await waitToast(pa, /Fechas del viaje: vie 11 dic → dom 13 dic/);
  await expect(pa.getByText('Son las fechas del viaje.')).toBeVisible();
  await pb.goto(pa.url().replace(/^.*#/, '/#'));
  await expect(pb.getByRole('heading', { level: 1, name: 'Calendario del viaje' })).toBeVisible();
  await expect(pb.getByText('Son las fechas del viaje.')).toBeVisible();
  await expect(pb.getByRole('button', { name: /como fechas del viaje/ })).toHaveCount(0);

  // El email de la otra persona nunca aparece.
  for (const [p, other] of [[pa, bea], [pb, ana]] as const) {
    await expect(p.locator('body')).not.toContainText(other.email);
  }
  await pa.context().close();
  await pb.context().close();
});

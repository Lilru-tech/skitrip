import { expect, test } from '@playwright/test';
import { apiAs, createUserViaApi, distinctIp, expectNoHorizontalOverflow, loginUI, makeUser } from './helpers';

const future = (days: number) => new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10);

test('el resumen del viaje dice la estación, la nieve y el siguiente paso', async ({ page, request }, info) => {
  const u = makeUser('pnl');
  const token = await createUserViaApi(request, u);
  await distinctIp(page);
  await loginUI(page, u);
  // Sin fechas: el siguiente paso es proponerlas.
  const { trip } = await apiAs(request, token, 'POST', '/api/trips', { name: 'Panel sin fechas', nights: 2, areaId: 'e2e-dominio' });
  await page.goto(`/#/viajes/${trip.id}`);
  const panel = page.getByTestId('trip-panel');
  await expect(panel.getByTestId('next-step')).toContainText('Proponed fechas');
  await expect(panel.getByTestId('panel-area')).toContainText('Dominio Alfa');
  await expect(panel).toContainText('85 km abiertos de 120 km');
  await expectNoHorizontalOverflow(page, `panel del viaje (${info.project.name})`);

  // Con fechas y estación pero sin candidaturas: apuntar alojamientos. La tarjeta de Mis viajes dice la estación.
  const start = future(30), end = future(32);
  const { trip: t2 } = await apiAs(request, token, 'POST', '/api/trips', { name: 'Panel con fechas', startDate: start, endDate: end, nights: 2, areaId: 'e2e-dominio' });
  await page.goto(`/#/viajes/${t2.id}`);
  await expect(page.getByTestId('next-step')).toContainText('Apuntad alojamientos');
  await expect(page.getByTestId('trip-panel')).toContainText('Faltan 30 días');
  await page.goto('/#/viajes');
  await expect(page.getByRole('listitem').filter({ hasText: 'Panel con fechas' })).toContainText('Dominio Alfa (sintético) · faltan 30 días');
});

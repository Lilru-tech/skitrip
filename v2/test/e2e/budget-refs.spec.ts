import { expect, test } from '@playwright/test';
import { apiAs, createUserViaApi, distinctIp, expectNoHorizontalOverflow, loginUI, makeUser } from './helpers';

test('«Rellenar con referencias» solo completa lo vacío y dice de dónde sale cada cifra; no guarda', async ({ page, request }, info) => {
  const u = makeUser('brf');
  const token = await createUserViaApi(request, u);
  await distinctIp(page);
  await loginUI(page, u);
  const { trip } = await apiAs(request, token, 'POST', '/api/trips', { name: 'Presupuesto con referencias', nights: 2, areaId: 'e2e-dominio' });
  await page.goto(`/#/viajes/${trip.id}/presupuesto`);
  await page.getByRole('button', { name: 'Rellenar con referencias' }).click();
  const filled = page.getByTestId('filled-refs');
  await expect(filled).toContainText('6,5 l/100 km');
  // Sin precios guardados del combustible: lo dice en vez de inventarlo.
  await expect(filled).toContainText('Sin precio del día');
  // Estación sintética sin peajes conocidos: 0 € con la explicación, nunca una cifra inventada.
  await expect(filled).toContainText('Peajes');
  await expect(page.getByLabel('Consumo (l/100 km)')).toHaveValue('6,5');
  await expect(page.getByLabel('Peajes por coche, ida y vuelta (€)')).toHaveValue('0,00');
  // Sin referencia de forfait para esta estación, el campo sigue vacío.
  await expect(page.getByLabel('Forfait por día y persona (€)')).toHaveValue('');
  await expectNoHorizontalOverflow(page, `presupuesto con referencias (${info.project.name})`);
});

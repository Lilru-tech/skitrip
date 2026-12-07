import { expect, test } from '@playwright/test';
import { createUserViaApi, distinctIp, expectNoHorizontalOverflow, loginUI, makeUser } from './helpers';

// Herramientas de la lista de Comparar con los datos sintéticos de seed.sql: orden rápido, favoritas y vista de tabla.
test('ordenar, favoritas y tabla en Comparar', async ({ page, request }, info) => {
  const u = makeUser('cmt');
  await createUserViaApi(request, u);
  await distinctIp(page);
  await loginUI(page, u);
  await page.goto('/#/comparar');
  const near = page.getByRole('list', { name: 'Estaciones dentro de la distancia' });
  await expect(near.locator(':scope > li')).toHaveCount(3);

  // Más cerca primero: Dominio Alfa (190 km), Épsilon (215 km), Beta (250 km); sin número de puesto.
  await page.getByLabel('Ordenar por').selectOption({ label: 'Más cerca' });
  await expect(near.locator(':scope > li').nth(0)).toContainText('Dominio Alfa');
  await expect(near.locator(':scope > li').nth(2)).toContainText('Beta');
  await expect(near.locator('.rank')).toHaveCount(0);
  // Km abiertos hoy: solo Alfa tiene dato vigente; el resto va detrás, nunca como 0.
  await page.getByLabel('Ordenar por').selectOption({ label: 'Km abiertos hoy' });
  await expect(near.locator(':scope > li').nth(0)).toContainText('Dominio Alfa');

  // Favoritas: se marcan con la estrella y el filtro deja solo esas.
  await page.getByRole('button', { name: 'Favorita: Beta (sintético)' }).click();
  await expect(page.getByRole('button', { name: 'Favorita: Beta (sintético)' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByText('Solo favoritas').click();
  await expect(near.locator(':scope > li')).toHaveCount(1);
  await expect(near).toContainText('Beta');
  await page.getByText('Solo favoritas').click();

  // Vista de tabla: una fila por estación con sus km abiertos.
  await page.getByText('Tabla', { exact: true }).click();
  const table = page.getByTestId('compare-table');
  await expect(table.locator('tbody tr')).toHaveCount(3);
  await expect(table.locator('tbody tr').filter({ hasText: 'Dominio Alfa' })).toContainText('85 km');
  await expectNoHorizontalOverflow(page, `comparar tabla (${info.project.name})`);
});

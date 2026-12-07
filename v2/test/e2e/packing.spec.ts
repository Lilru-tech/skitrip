import { expect, test } from '@playwright/test';
import { apiAs, createUserViaApi, distinctIp, expectNoHorizontalOverflow, loginUI, makeUser } from './helpers';

test('equipaje: lo típico con un botón, quién lleva lo común y marcas', async ({ page, request }, info) => {
  const u = makeUser('pck');
  const token = await createUserViaApi(request, u);
  await distinctIp(page);
  await loginUI(page, u);
  const { trip } = await apiAs(request, token, 'POST', '/api/trips', { name: 'Con equipaje', nights: 2 });
  await page.goto(`/#/viajes/${trip.id}`);
  await page.getByRole('navigation', { name: 'Secciones del viaje' }).getByRole('link', { name: 'Equipaje' }).click();
  const shared = page.getByTestId('packing-shared');
  await shared.getByRole('button', { name: 'Añadir lo típico para el grupo' }).click();
  await expect(shared.getByRole('list', { name: 'Lo común' })).toContainText('Cadenas o fundas para la nieve');
  await shared.getByLabel('Quién lleva Botiquín').selectOption({ label: `Lo lleva ${u.alias}` });
  await expect(shared.getByLabel('Quién lleva Botiquín')).toHaveValue(/.+/);
  await shared.getByLabel('Botiquín', { exact: true }).click();
  await expect(shared.getByRole('checkbox', { name: 'Botiquín (listo)' })).toBeChecked();
  await expect(shared.getByRole('heading', { name: /Lo común/ })).toContainText('1/6');

  const personal = page.getByTestId('packing-personal');
  await personal.getByLabel('Cosa personal').fill('Raquetas de nieve');
  await personal.getByRole('button', { name: 'Añadir', exact: true }).click();
  await expect(personal.getByRole('list', { name: 'Lo de cada uno' })).toContainText('Raquetas de nieve');
  await expect(personal).toContainText('0 de 1 listos');
  await personal.getByLabel('Raquetas de nieve', { exact: true }).click();
  await expect(personal.getByRole('checkbox', { name: 'Raquetas de nieve (listo)' })).toBeChecked();
  await expect(personal).toContainText('1 de 1 listos');
  await expectNoHorizontalOverflow(page, `equipaje (${info.project.name})`);
});

test('compra: el gasto estimado arriba y lo avanzado plegado', async ({ page, request }) => {
  const u = makeUser('cmp');
  const token = await createUserViaApi(request, u);
  await distinctIp(page);
  await loginUI(page, u);
  const { trip } = await apiAs(request, token, 'POST', '/api/trips', { name: 'Compra simple', nights: 2 });
  await page.goto(`/#/compra?viaje=${trip.id}`);
  await expect(page.getByTestId('shop-total')).toContainText('Gasto estimado: 0,00 €');
  const adv = page.getByTestId('shopping-advanced');
  await expect(adv.getByRole('heading', { name: 'Productos y precios' })).toBeHidden();
  await adv.locator('> summary').click();
  await expect(adv.getByRole('heading', { name: 'Productos y precios' })).toBeVisible();
});

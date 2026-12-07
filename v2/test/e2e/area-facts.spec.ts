import { expect, test } from '@playwright/test';
import { createUserViaApi, distinctIp, expectNoHorizontalOverflow, loginUI, makeUser } from './helpers';

test('la ficha muestra cotas, desnivel y remontes con su fuente; lo que no consta dice «Sin dato»', async ({ page, request }, info) => {
  const u = makeUser('fct');
  await createUserViaApi(request, u);
  await distinctIp(page);
  await loginUI(page, u);
  await page.goto('/#/estaciones/e2e-alfa-norte');
  const facts = page.getByTestId('area-facts');
  await expect(facts).toContainText('1700 m – 2450 m (desnivel 750 m)');
  await expect(facts).toContainText('Remontes12');
  await expect(facts).toContainText('Nieve artificialSin dato');
  await expect(facts.getByRole('link', { name: /Fuente sintética/ })).toHaveAttribute('href', 'https://example.invalid/fuente');
  await expect(facts.getByRole('link', { name: /Web oficial/ })).toHaveAttribute('href', 'https://example.invalid/alfa-norte');
  // Índice de secciones: lleva a «Cómo llegar» sin cambiar de página.
  await page.getByRole('navigation', { name: 'En esta ficha' }).getByRole('button', { name: 'Cómo llegar' }).click();
  await expect(page.getByRole('heading', { name: 'Cómo llegar' })).toBeInViewport();
  await expectNoHorizontalOverflow(page, `ficha con datos (${info.project.name})`);

  await page.goto('/#/estaciones/e2e-alfa-sur');
  await expect(page.getByTestId('area-facts')).toContainText('Sin cotas ni remontes verificados');
});

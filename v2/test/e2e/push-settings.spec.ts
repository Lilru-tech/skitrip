import { devices, expect, test } from '@playwright/test';
import { createUserViaApi, distinctIp, expectNoHorizontalOverflow, loginUI, makeUser } from './helpers';

test.describe('con permiso de avisos sin decidir', () => {
  // Chromium sin interfaz siempre dice «denied»: se simula que la persona aún no ha decidido.
  test.beforeEach(async ({ page }) => { await page.addInitScript(() => Object.defineProperty(Notification, 'permission', { get: () => 'default' })); });
  test('perfil: avisos en este dispositivo, app instalable con manifiesto y service worker sin caché', async ({ page, request }, info) => {
  const u = makeUser('psh');
  await createUserViaApi(request, u);
  await distinctIp(page);
  await loginUI(page, u);
  await page.goto('/#/perfil');
  const box = page.getByTestId('push-settings');
  await expect(box.getByRole('heading', { name: 'Avisos en este dispositivo' })).toBeVisible();
  await expect(box.getByRole('button', { name: 'Activar avisos' })).toBeVisible();
  await expectNoHorizontalOverflow(page, `perfil avisos (${info.project.name})`);
  // Instalable: manifiesto enlazado con iconos que existen, y el service worker se registra.
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = await (await page.request.get(new URL(href!, page.url()).href)).json();
  expect(manifest).toMatchObject({ name: 'SkiTrip', display: 'standalone', start_url: './' });
  for (const i of manifest.icons) expect((await page.request.get(new URL(i.src, new URL(href!, page.url())).href)).status(), i.src).toBe(200);
  await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()))).toBe(true);
  // Los avisos de la web explican cómo recibirlos fuera.
  await page.goto('/#/avisos');
  await expect(page.getByRole('link', { name: 'actívalos en tu perfil' })).toHaveAttribute('href', /#\/perfil$/);
  });
});

test('avisos bloqueados en el navegador: explica cómo permitirlos', async ({ page, request }) => {
  const u = makeUser('psb');
  await createUserViaApi(request, u);
  await distinctIp(page);
  await loginUI(page, u);
  await page.goto('/#/perfil');
  await expect(page.getByTestId('push-settings')).toContainText('Has bloqueado los avisos de SkiTrip');
});

test.describe('iPhone sin añadir a la pantalla de inicio', () => {
  test.use({ userAgent: devices['iPhone 13'].userAgent });
  test('explica cómo añadir SkiTrip a la pantalla de inicio antes de activar los avisos', async ({ page, request }) => {
    const u = makeUser('psi');
    await createUserViaApi(request, u);
    await distinctIp(page);
    await loginUI(page, u);
    await page.goto('/#/perfil');
    const ios = page.getByTestId('push-ios');
    await expect(ios).toContainText('Añadir a pantalla de inicio');
    await expect(page.getByRole('button', { name: 'Activar avisos' })).toHaveCount(0);
  });
});

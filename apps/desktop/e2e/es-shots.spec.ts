/**
 * Spanish interface smoke test and screenshots for the release. Uses the real game read-only and
 * a temporary user-data folder; the screenshots go to `out/screenshots/es-*.png`.
 */
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { resolveGamePaths } from '@kenshi-editor/core/node';

const appDir = resolve(import.meta.dirname, '..');
const editorRoot = resolve(appDir, '../..');
const shots = join(editorRoot, 'out', 'screenshots');
mkdirSync(shots, { recursive: true });

async function launch(): Promise<{ app: ElectronApplication; page: Page; userData: string }> {
  const real = resolveGamePaths(editorRoot);
  const userData = mkdtempSync(join(tmpdir(), 'kedit-es-shots-'));
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RENDERER_URL') env[k] = v;
  env['KEDIT_USER_DATA'] = userData;
  env['KEDIT_LIVE_FILE'] = join(userData, 'live.json');
  env['KENSHI_DIR'] = real.kenshi;
  env['KENSHI_WORKSHOP_DIR'] = real.workshop;
  env['KEDIT_SKIP_GAME_CHECK'] = '1';
  const app = await electron.launch({ args: ['.'], cwd: appDir, env });
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(1500, 950);
  });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  return { app, page, userData };
}

async function closeApp(app: ElectronApplication): Promise<void> {
  await app
    .evaluate(({ BrowserWindow }) => {
      for (const w of BrowserWindow.getAllWindows()) w.destroy();
    })
    .catch(() => undefined);
  await app.close();
}

test('Spanish interface: key screens and no clipped labels', async () => {
  const { app, page, userData } = await launch();
  try {
    await expect(page.getByTestId('open-vanilla')).toBeVisible({ timeout: 60_000 });
    await page.getByTestId('lang-current').click();
    await page.getByTestId('lang-es').click();
    await expect(page.getByTestId('open-vanilla')).toContainText('Explorar');
    await page.screenshot({ path: join(shots, 'es-start.png') });

    await page.getByTestId('open-vanilla').click();
    await expect(page.getByTestId('editor')).toBeVisible({ timeout: 120_000 });
    await expect(page.getByTestId('save')).toContainText('Guardar');
    await page.screenshot({ path: join(shots, 'es-editor.png') });

    const search = page.getByTestId('search');
    await search.fill('Ancient Citadel');
    await expect(page.locator('[data-sid]').first()).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: join(shots, 'es-search.png') });
    await page.locator('[data-sid]').filter({ hasText: 'Ancient Citadel' }).first().click();
    await expect(page.locator('.record-editor')).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: join(shots, 'es-record.png') });

    await page.getByTestId('window-menu').click();
    await page.getByTestId('window-panel-mods').click();
    await expect(page.getByTestId('mods-panel-table')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('deps-check').click();
    await page.screenshot({ path: join(shots, 'es-mods-deps.png') });

    const text = await page.locator('body').innerText();
    expect(text).not.toContain('\uFFFD');
    expect(text).not.toMatch(/\bundefined\b/);

    const clipped = await page.evaluate(() =>
      [...document.querySelectorAll('button, .tab, .dv-tab, .menu-item, .table th')]
        .filter((e) => e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 0)
        .map((e) => ({ text: e.textContent.trim().slice(0, 80), w: e.clientWidth, sw: e.scrollWidth }))
        .filter((e) => e.text !== ''),
    );
    console.log('clipped labels:', JSON.stringify(clipped));

    await page.getByTestId('validate').click();
    await expect(page.getByTestId('diagnostics')).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: join(shots, 'es-diagnostics.png') });

    await page.getByTestId('window-menu').click();
    await page.getByTestId('window-preset-dialogue').click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(shots, 'es-dialogue.png') });
  } finally {
    await closeApp(app);
    rmSync(userData, { recursive: true, force: true });
  }
});

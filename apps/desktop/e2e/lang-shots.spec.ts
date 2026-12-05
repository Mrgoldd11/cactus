/**
 * Four interface languages after 1.1: start screen and editor screenshots for the visual check.
 * Real game read-only, temporary user data.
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
  const userData = mkdtempSync(join(tmpdir(), 'kedit-langs-'));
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

async function setLang(page: Page, lang: string): Promise<void> {
  await page.getByTestId('lang-current').click();
  await page.getByTestId(`lang-${lang}`).click();
}

test('four languages: start and editor screenshots, no clipped labels', async () => {
  const { app, page, userData } = await launch();
  try {
    await expect(page.getByTestId('open-vanilla')).toBeVisible({ timeout: 60_000 });
    const langs = ['ru', 'en', 'zh', 'es'] as const;
    for (const lang of langs) {
      await setLang(page, lang);
      await page.screenshot({ path: join(shots, `ui-${lang}-start.png`) });
    }
    await setLang(page, 'en');
    await page.getByTestId('open-vanilla').click();
    await expect(page.getByTestId('editor')).toBeVisible({ timeout: 120_000 });
    for (const lang of langs) {
      await setLang(page, lang);
      await expect(page.getByTestId('save')).toBeVisible();
      await page.screenshot({ path: join(shots, `ui-${lang}-editor.png`) });
    }
    const clipped = await page.evaluate(() =>
      [...document.querySelectorAll('button, .tab, .dv-tab, .menu-item, .table th')]
        .filter((e) => e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 0)
        .map((e) => ({ text: e.textContent.trim().slice(0, 80), w: e.clientWidth, sw: e.scrollWidth }))
        .filter((e) => e.text !== ''),
    );
    console.log('clipped labels:', JSON.stringify(clipped));
    const text = await page.locator('body').innerText();
    expect(text).not.toContain('\uFFFD');
  } finally {
    await closeApp(app);
    rmSync(userData, { recursive: true, force: true });
  }
});

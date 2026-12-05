/**
 * Character preview: the head is a separate texture layer (V + 1). Screenshots for the visual
 * check of the RACE head fix; real game read-only, temporary user data.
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
  const userData = mkdtempSync(join(tmpdir(), 'kedit-heads-'));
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

test('character heads use the HEAD texture, not the body atlas', async () => {
  const { app, page, userData } = await launch();
  console.log('app version:', await app.evaluate(({ app }) => app.getVersion()));
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  try {
    await expect(page.getByTestId('open-vanilla')).toBeVisible({ timeout: 60_000 });
    await page.getByTestId('open-vanilla').click();
    await expect(page.getByTestId('editor')).toBeVisible({ timeout: 120_000 });
    await page.getByTestId('window-menu').click();
    await page.getByTestId('window-panel-model').click();
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 30_000 });

    const races: [string, string, string][] = [
      ['Cannibal Skav', '50523-rebirth.mod', 'head-cannibal.png'],
      ['type=RACE; Shek', '5276-chareditor.mod', 'head-shek.png'],
      ['Scorchlander', '18019-gamedata.base', 'head-scorchlander.png'],
      ['Hive Worker Drone', '18960-gamedata.base', 'head-hive.png'],
      ['type=RACE; Flayed Man', '96800-Newwworld.mod', 'head-flayed.png'],
      ['type=RACE; Goat', '3992-gamedata.base', 'head-goat.png'],
      ['17946-stick_people.mod', '17946-stick_people.mod', 'head-skeleton.png'],
      ['5346-stick_people.mod', '5346-stick_people.mod', 'head-hive-prince.png'],
      ['55396-gamedata.base', '55396-gamedata.base', 'head-fishman.png'],
      ['3985-gamedata.base', '3985-gamedata.base', 'head-bull.png'],
      ['57335-Newwworld.mod', '57335-Newwworld.mod', 'head-hive-queen.png'],
    ];
    for (const [name, sid, file] of races) {
      await page.getByTestId('search').fill(name);
      const row = page.locator(`[data-sid="${sid}"]`);
      await expect(row).toBeVisible({ timeout: 30_000 });
      await row.click();
      await page.waitForTimeout(1500);
      await page.screenshot({ path: join(shots, file) });
    }
    console.log('renderer errors:', JSON.stringify(errors.filter((e) => /shader|WebGL|THREE|error/i.test(e))));
  } finally {
    await closeApp(app);
    rmSync(userData, { recursive: true, force: true });
  }
});

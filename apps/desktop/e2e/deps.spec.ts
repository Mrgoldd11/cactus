/**
 * Dependency check and safe load order sorting in the «Mods» panel. A temporary «game folder»
 * (vanilla files are hard links to the real game, read-only) with its own mods and mods.cfg;
 * the real game files are never touched. Screenshots go to `out/screenshots/`.
 */
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { encodeText, FileType, joinModList, writeDataFile, type DataFile } from '@kenshi-editor/core';
import { resolveGamePaths } from '@kenshi-editor/core/node';

const appDir = resolve(import.meta.dirname, '..');
const editorRoot = resolve(appDir, '../..');
const outDir = join(editorRoot, 'out');
const shots = join(outDir, 'screenshots');
mkdirSync(shots, { recursive: true });

interface FakeGame {
  kenshi: string;
  workshop: string;
  cfg: string;
}

interface TestMod {
  name: string;
  deps?: string[];
  /** Put the file into the Workshop instead of `mods/`. */
  workshop?: boolean;
  /** Not a real mod: the header cannot be read. */
  broken?: boolean;
}

const GAME_FILES = [
  'data/gamedata.base',
  'data/Newwworld.mod',
  'data/Dialogue.mod',
  'data/rebirth.mod',
  'fcs.def',
  'fcs_enums.def',
  'fcs_layout.def',
  'locale/ru_RU/gamedata.po',
  'locale/ru_RU/ru_RU.translation',
];

function modFile(deps: string[] = []): Uint8Array {
  const f: DataFile = {
    fileType: FileType.Mod,
    header: { version: 1, author: encodeText('e2e'), description: encodeText(''), dependencies: joinModList(deps), references: encodeText('') },
    lastId: 0,
    records: [],
    tail: new Uint8Array(),
  };
  return writeDataFile(f);
}

function makeGame(mods: TestMod[], order: string[]): FakeGame {
  const real = resolveGamePaths(editorRoot);
  const base = join(outDir, 'tmp-game');
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'deps-'));
  const kenshi = join(root, 'steamapps', 'common', 'Kenshi');
  const workshop = join(root, 'steamapps', 'workshop', 'content', '233860');
  for (const rel of GAME_FILES) {
    const from = join(real.kenshi, rel);
    if (!existsSync(from)) continue;
    const to = join(kenshi, rel);
    mkdirSync(dirname(to), { recursive: true });
    try {
      linkSync(from, to);
    } catch {
      copyFileSync(from, to);
    }
  }
  const put = (path: string, bytes: Uint8Array): void => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
  };
  let workshopId = 910000;
  for (const m of mods) {
    const target = m.workshop ? join(workshop, String(workshopId++), m.name) : join(kenshi, 'mods', m.name.replace(/\.mod$/i, ''), m.name);
    // File type «mod» with a truncated header: the list shows an unreadable-header warning.
    put(target, m.broken ? new Uint8Array([16, 0, 0, 0]) : modFile(m.deps));
  }
  const cfg = join(kenshi, 'data', 'mods.cfg');
  writeFileSync(cfg, order.length > 0 ? `${order.join('\r\n')}\r\n` : '');
  return { kenshi, workshop, cfg };
}

async function launch(game: FakeGame): Promise<{ app: ElectronApplication; page: Page }> {
  const userData = mkdtempSync(join(tmpdir(), 'kedit-deps-e2e-'));
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RENDERER_URL') env[k] = v;
  env['KEDIT_USER_DATA'] = userData;
  env['KEDIT_LIVE_FILE'] = join(userData, 'live.json');
  env['KENSHI_DIR'] = game.kenshi;
  env['KENSHI_WORKSHOP_DIR'] = game.workshop;
  env['KEDIT_SKIP_GAME_CHECK'] = '1';
  const app = await electron.launch({ args: ['.'], cwd: appDir, env });
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(1500, 950);
  });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  return { app, page };
}

async function closeApp(app: ElectronApplication): Promise<void> {
  await app
    .evaluate(({ BrowserWindow }) => {
      for (const w of BrowserWindow.getAllWindows()) w.destroy();
    })
    .catch(() => undefined);
  await app.close();
}

async function openMods(page: Page): Promise<void> {
  await expect(page.getByTestId('open-vanilla')).toBeVisible({ timeout: 60_000 });
  await page.getByTestId('open-vanilla').click();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 120_000 });
  await page.getByTestId('window-menu').click();
  await page.getByTestId('window-panel-mods').click();
  await expect(page.getByTestId('mods-panel-table')).toBeVisible();
}

async function setLang(page: Page, lang: 'en' | 'ru' | 'zh'): Promise<void> {
  await page.getByTestId('lang-current').click();
  await page.getByTestId(`lang-${lang}`).click();
}

function cleanup(game: FakeGame): void {
  rmSync(dirname(dirname(dirname(game.kenshi))), { recursive: true, force: true });
}

test('dependencies ok: summary in ru, en and zh', async () => {
  const game = makeGame([{ name: 'Core.mod' }, { name: 'Addon.mod', deps: ['Core.mod'] }], ['Core.mod', 'Addon.mod']);
  const { app, page } = await launch(game);
  try {
    await openMods(page);
    await page.getByTestId('deps-check').click();
    await expect(page.getByTestId('deps-summary')).toHaveText('Всё в порядке.');
    await page.screenshot({ path: join(shots, 'deps-ok.png') });

    await setLang(page, 'en');
    await expect(page.getByTestId('deps-check')).toHaveText('Check dependencies');
    await page.getByTestId('deps-check').click();
    await expect(page.getByTestId('deps-summary')).toHaveText('Everything is fine.');
    await page.screenshot({ path: join(shots, 'deps-ok-en.png') });

    await setLang(page, 'zh');
    await expect(page.getByTestId('deps-check')).toHaveText('检查依赖');
    await page.getByTestId('deps-check').click();
    await expect(page.getByTestId('deps-summary')).toHaveText('一切正常。');
    await page.screenshot({ path: join(shots, 'deps-ok-zh.png') });
  } finally {
    await closeApp(app);
    cleanup(game);
  }
});

test('dependency problems: missing, disabled, after and missing-file; a click shows the mod', async () => {
  const game = makeGame(
    [
      { name: 'Core.mod' },
      { name: 'Addon.mod', deps: ['Core.mod'] },
      { name: 'Needs Missing Dep.mod', deps: ['Absent.mod'] },
      { name: 'Uses Off.mod', deps: ['Off.mod'] },
      { name: 'Off.mod' },
      { name: 'Vanilla User.mod', deps: ['gamedata.base', 'Newwworld.mod', 'Dialogue.mod', 'rebirth.mod'] },
    ],
    ['Addon.mod', 'Core.mod', 'Needs Missing Dep.mod', 'Uses Off.mod', 'Vanilla User.mod', 'Gone.mod'],
  );
  const { app, page } = await launch(game);
  try {
    await openMods(page);
    await page.getByTestId('deps-check').click();
    const summary = page.getByTestId('deps-summary');
    await expect(summary).toContainText('4 проблемы');
    await expect(summary).toContainText('4 ошибки');
    const list = page.getByTestId('deps-list');
    await expect(list.locator('li')).toHaveCount(4);
    await expect(list).toContainText('Core.mod');
    await expect(list).toContainText('Absent.mod');
    await expect(list).toContainText('Off.mod');
    await expect(list).toContainText('Gone.mod');
    await page.screenshot({ path: join(shots, 'deps-errors.png') });

    // A click on an issue fills the existing search: the mod row is highlighted.
    await list.locator('li', { hasText: 'Absent.mod' }).locator('button').click();
    await expect(page.getByTestId('mods-panel-search')).toHaveValue('Needs Missing Dep.mod');
    await expect(page.getByTestId('mod-row-Needs Missing Dep.mod')).toHaveClass(/deps-hit/);

    await setLang(page, 'en');
    await page.getByTestId('deps-check').click();
    await expect(page.getByTestId('deps-summary')).toContainText('4 errors');
    await page.screenshot({ path: join(shots, 'deps-errors-en.png') });

    await setLang(page, 'zh');
    await page.getByTestId('deps-check').click();
    await expect(page.getByTestId('deps-summary')).toContainText('错误 4');
    await page.screenshot({ path: join(shots, 'deps-errors-zh.png') });
  } finally {
    await closeApp(app);
    cleanup(game);
  }
});

test('sort preview: only the draft changes; apply keeps mods.cfg untouched', async () => {
  const game = makeGame(
    [{ name: 'Core.mod' }, { name: 'Addon.mod', deps: ['Core.mod'] }, { name: 'Off.mod' }, { name: 'Uses Off.mod', deps: ['Off.mod'] }],
    ['Addon.mod', 'Core.mod', 'Uses Off.mod'],
  );
  const before = readFileSync(game.cfg, 'utf-8');
  const { app, page } = await launch(game);
  try {
    await openMods(page);
    await page.getByTestId('deps-sort').click();
    const preview = page.getByTestId('deps-sort-preview');
    await expect(preview).toContainText('Переедет модов: 2');
    await expect(preview).toContainText('Addon.mod: место 1 → 2');
    await expect(preview).toContainText('Core.mod: место 2 → 1');
    await expect(preview).toContainText('Недостающие и выключенные зависимости');
    await expect(page.getByTestId('deps-sort-apply')).toBeVisible();
    await page.screenshot({ path: join(shots, 'deps-sort-preview.png') });

    await setLang(page, 'en');
    await expect(page.getByTestId('deps-sort-preview')).toContainText('Mods to move: 2');
    await page.screenshot({ path: join(shots, 'deps-sort-preview-en.png') });

    await setLang(page, 'zh');
    await expect(page.getByTestId('deps-sort-preview')).toContainText('将移动的 Mod：2');
    await page.screenshot({ path: join(shots, 'deps-sort-preview-zh.png') });

    await setLang(page, 'ru');
    await page.getByTestId('deps-sort-apply').click();
    await expect(page.getByTestId('mods-order-changed')).toContainText('модов 2');
    await expect(page.getByTestId('deps-sort-applied')).toContainText('Нажмите «Записать mods.cfg»');
    // The check follows the draft: the «after» issue is gone, only the disabled dependency remains.
    await expect(page.getByTestId('deps-summary')).toContainText('1 проблема');
    await expect(page.getByTestId('order-Core.mod')).toContainText('1');
    await expect(page.getByTestId('order-Addon.mod')).toContainText('2');
    await expect(page.getByTestId('deps-sort-preview')).toHaveCount(0);
    expect(readFileSync(game.cfg, 'utf-8')).toBe(before);
    await page.screenshot({ path: join(shots, 'deps-sort-applied.png') });
  } finally {
    await closeApp(app);
    cleanup(game);
  }
});

test('warnings: a shadowed Workshop duplicate and an unreadable header are not errors', async () => {
  const game = makeGame(
    [{ name: 'Dup.mod' }, { name: 'Dup.mod', workshop: true }, { name: 'Broken.mod', broken: true }],
    ['Dup.mod', 'Broken.mod'],
  );
  const { app, page } = await launch(game);
  try {
    await openMods(page);
    await page.getByTestId('deps-check').click();
    const summary = page.getByTestId('deps-summary');
    await expect(summary).toContainText('0 ошибок');
    await expect(summary).toContainText('2 предупреждения');
    const list = page.getByTestId('deps-list');
    await expect(list.locator('li.warning')).toHaveCount(2);
    await expect(list).toContainText('Dup.mod');
    await expect(list).toContainText('Broken.mod');
    await expect(summary).toHaveClass(/warn/);
    await page.screenshot({ path: join(shots, 'deps-warnings.png') });
  } finally {
    await closeApp(app);
    cleanup(game);
  }
});

test('a cycle blocks sorting and is shown as A → B → A', async () => {
  const game = makeGame(
    [{ name: 'Cycle A.mod', deps: ['Cycle B.mod'] }, { name: 'Cycle B.mod', deps: ['Cycle A.mod'] }],
    ['Cycle A.mod', 'Cycle B.mod'],
  );
  const before = readFileSync(game.cfg, 'utf-8');
  const { app, page } = await launch(game);
  try {
    await openMods(page);
    await page.getByTestId('deps-check').click();
    await expect(page.getByTestId('deps-list')).toContainText('Цикл зависимостей');
    await page.getByTestId('deps-sort').click();
    const preview = page.getByTestId('deps-sort-preview');
    await expect(preview).toContainText('Порядок не изменён');
    await expect(preview).toContainText('Cycle A.mod → Cycle B.mod → Cycle A.mod');
    await expect(page.getByTestId('deps-sort-apply')).toHaveCount(0);
    expect(readFileSync(game.cfg, 'utf-8')).toBe(before);
    await page.screenshot({ path: join(shots, 'deps-cycle.png') });
  } finally {
    await closeApp(app);
    cleanup(game);
  }
});

/**
 * Mod dependencies and the load order without a file system. The installed list comes from mod
 * headers (file names, declared dependencies), the enabled set and the order — from the current
 * `mods.cfg` draft in the window. A lower line loads earlier; a dependency must load before the
 * mod that requires it (in Kenshi the lower line wins).
 *
 * Only declared dependencies are checked. Vanilla files are always loaded and are ignored;
 * names are compared case-insensitively, paths are reduced to the file name and a missing
 * `.mod` extension is added.
 */
import { quote, type UiText } from '../ui-text.ts';

export type DependencyIssueCode = 'missing' | 'disabled' | 'after' | 'cycle' | 'missing-file' | 'shadowed' | 'unreadable';

export interface DependencyIssue {
  code: DependencyIssueCode;
  severity: 'error' | 'warning';
  /** File name of the mod the issue is about (the one requiring, or the entry in the load order). */
  mod: string;
  /** Required mod's file name, for dependency issues. */
  dependency?: string;
  message: UiText;
}

export interface DependencyReport {
  issues: DependencyIssue[];
  errors: number;
  warnings: number;
  /** No issues at all (warnings count too). */
  ok: boolean;
  /** Enabled mods that require each other; each group is a cycle of file names. */
  cycles: string[][];
}

/** What the check needs from an installed mod (a `ModEntry` fits). */
export interface ModDepInput {
  fileName: string;
  dependencies?: readonly string[];
  shadowedBy?: string;
  error?: string;
}

export interface DependencyMove {
  name: string;
  /** Position before (from 0). */
  from: number;
  /** Position after (from 0). */
  to: number;
}

export interface DependencySort {
  /** The new order; the original one when there is a cycle. */
  order: string[];
  /** Only mods whose position changes. */
  moved: DependencyMove[];
  /** Groups of enabled mods that require each other. */
  cycles: string[][];
}

/** Vanilla files: always loaded, so dependencies on them are not checked. */
const VANILLA_FILES: ReadonlySet<string> = new Set(['gamedata.base', 'newwworld.mod', 'dialogue.mod', 'rebirth.mod']);

/** File name without folders, lower case. */
function fileKey(name: string): string {
  return name.trim().replace(/^.*[\\/]/, '').toLowerCase();
}

interface DependencyRef {
  /** File name without folders, lower case, with `.mod`. */
  key: string;
  /** The same name for messages (the original case, with `.mod`). */
  display: string;
}

/** Dependency from a mod header: vanilla files and empty entries are dropped. */
function dependencyRef(raw: string): DependencyRef | undefined {
  const base = raw.trim().replace(/^.*[\\/]/, '');
  if (base === '') return undefined;
  const low = base.toLowerCase();
  if (VANILLA_FILES.has(low)) return undefined;
  const display = low.endsWith('.mod') ? base : `${base}.mod`;
  if (VANILLA_FILES.has(display.toLowerCase())) return undefined;
  return { key: display.toLowerCase(), display };
}

/**
 * Installed mods by file name. When the same file is in `mods/` and the Workshop, the copy from
 * `mods/` is the one the game loads (the Workshop entry has `shadowedBy`).
 */
function installedByName(mods: readonly ModDepInput[]): Map<string, ModDepInput> {
  const byName = new Map<string, ModDepInput>();
  for (const m of mods) {
    const key = fileKey(m.fileName);
    const prev = byName.get(key);
    if (!prev || (prev.shadowedBy !== undefined && m.shadowedBy === undefined)) byName.set(key, m);
  }
  return byName;
}

/** Installed mod by a dependency name; the header may omit `.mod`. */
function lookupMod(byName: ReadonlyMap<string, ModDepInput>, key: string): ModDepInput | undefined {
  const direct = byName.get(key);
  if (direct) return direct;
  return key.endsWith('.mod') ? byName.get(key.slice(0, -4)) : byName.get(`${key}.mod`);
}

function issueText(en: string, ru: string, zh: string, es: string): UiText {
  return { en, ru, zh, es };
}

function missingText(mod: string, dependency: string): UiText {
  return issueText(
    `${quote(mod, 'en')} requires ${quote(dependency, 'en')}, but it is not installed.`,
    `${quote(mod, 'ru')} требует ${quote(dependency, 'ru')}, но этот мод не установлен.`,
    `${quote(mod, 'zh')}依赖${quote(dependency, 'zh')}，但未安装该 Mod。`,
    `${quote(mod, 'es')} requiere ${quote(dependency, 'es')}, pero no está instalado.`,
  );
}

function disabledText(mod: string, dependency: string): UiText {
  return issueText(
    `${quote(mod, 'en')} requires ${quote(dependency, 'en')}, but it is disabled in the load order.`,
    `${quote(mod, 'ru')} требует ${quote(dependency, 'ru')}, но тот выключен в порядке загрузки.`,
    `${quote(mod, 'zh')}依赖${quote(dependency, 'zh')}，但它在加载顺序中被禁用。`,
    `${quote(mod, 'es')} requiere ${quote(dependency, 'es')}, pero está desactivado en el orden de carga.`,
  );
}

function afterText(mod: string, dependency: string): UiText {
  return issueText(
    `${quote(mod, 'en')} requires ${quote(dependency, 'en')}, which loads later. The dependency must load earlier.`,
    `${quote(mod, 'ru')} требует ${quote(dependency, 'ru')}, а тот грузится позже. Зависимость должна грузиться раньше.`,
    `${quote(mod, 'zh')}依赖${quote(dependency, 'zh')}，但它加载得更晚。依赖项必须先加载。`,
    `${quote(mod, 'es')} requiere ${quote(dependency, 'es')}, que se carga más tarde. La dependencia debe cargarse antes.`,
  );
}

function cycleText(cycle: readonly string[]): UiText {
  const path = [...cycle, cycle[0]!].join(' → ');
  return issueText(
    `Dependency cycle: ${path}. The load order cannot be sorted automatically.`,
    `Цикл зависимостей: ${path}. Порядок нельзя отсортировать автоматически.`,
    `依赖循环：${path}。无法自动排序加载顺序。`,
    `Ciclo de dependencias: ${path}. El orden de carga no se puede ordenar automáticamente.`,
  );
}

function missingFileText(mod: string): UiText {
  return issueText(
    `${quote(mod, 'en')} is enabled in mods.cfg, but its file was not found among the installed mods.`,
    `${quote(mod, 'ru')} включён в mods.cfg, но файл не найден среди установленных модов.`,
    `${quote(mod, 'zh')}在 mods.cfg 中启用，但在已安装的 Mod 中找不到该文件。`,
    `${quote(mod, 'es')} está activado en mods.cfg, pero su archivo no está entre los mods instalados.`,
  );
}

/** `D:\Kenshi\mods\A\A.mod` → `mods/A/A.mod`; another path is reduced to its file name. */
function shortModsPath(path: string): string {
  const match = /(?:^|[\\/])mods[\\/](.+)$/i.exec(path);
  if (match) return `mods/${match[1]!.replace(/\\/g, '/')}`;
  return path.trim().replace(/^.*[\\/]/, '');
}

function shadowedText(mod: string, path: string): UiText {
  const where = shortModsPath(path);
  return issueText(
    `${quote(mod, 'en')} is not loaded: the same file is already in mods/ (${where}). The game uses that copy.`,
    `${quote(mod, 'ru')} не грузится: такой же файл уже есть в mods/ (${where}). Игра возьмёт его.`,
    `${quote(mod, 'zh')}未加载：mods/ 中已有同名文件（${where}）。游戏将使用该副本。`,
    `${quote(mod, 'es')} no se carga: el mismo archivo ya está en mods/ (${where}). El juego usa esa copia.`,
  );
}

function unreadableText(mod: string): UiText {
  return issueText(
    `${quote(mod, 'en')}: the mod header could not be read. Its dependencies are not checked.`,
    `${quote(mod, 'ru')}: заголовок мода не прочитан. Его зависимости не проверяются.`,
    `${quote(mod, 'zh')}：无法读取 Mod 头信息。其依赖项未被检查。`,
    `${quote(mod, 'es')}: no se pudo leer el encabezado del mod. No se comprueban sus dependencias.`,
  );
}

/**
 * Groups of mods that require each other (strongly connected components of the dependency graph,
 * `edges`: mod → the mods it requires). A component of two or more mods is a cycle.
 */
function findCycles(nodes: readonly string[], edges: ReadonlyMap<string, readonly string[]>): string[][] {
  let next = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const cycles: string[][] = [];

  const visit = (v: string): void => {
    index.set(v, next);
    low.set(v, next);
    next++;
    stack.push(v);
    onStack.add(v);
    for (const w of edges.get(v) ?? []) {
      if (!index.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v)!, index.get(w)!));
      }
    }
    if (low.get(v) !== index.get(v)) return;
    const component: string[] = [];
    let w: string;
    do {
      w = stack.pop()!;
      onStack.delete(w);
      component.push(w);
    } while (w !== v);
    if (component.length > 1) cycles.push(component.reverse());
  };

  for (const n of nodes) if (!index.has(n)) visit(n);
  return cycles;
}

/** Check enabled mods (from the order draft) against their declared dependencies. */
export function checkDependencies(mods: readonly ModDepInput[], order: readonly string[]): DependencyReport {
  const installed = installedByName(mods);
  const position = new Map<string, number>();
  const orderKeys: string[] = [];
  const seen = new Set<string>();
  for (const name of order) {
    const key = fileKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    position.set(key, position.size);
    orderKeys.push(key);
  }

  const issues: DependencyIssue[] = [];
  const reportedMissing = new Set<string>();
  for (const name of order) {
    const key = fileKey(name);
    if (reportedMissing.has(key)) continue;
    reportedMissing.add(key);
    if (!installed.has(key)) {
      issues.push({ code: 'missing-file', severity: 'error', mod: name, message: missingFileText(name) });
    }
  }

  const edges = new Map<string, string[]>();
  const display = new Map<string, string>();
  for (const m of installed.values()) display.set(fileKey(m.fileName), m.fileName);
  for (const key of orderKeys) {
    const m = installed.get(key);
    // An unreadable header means the declared dependencies are unknown: only the warning.
    if (!m || m.error !== undefined) continue;
    const at = position.get(key)!;
    const deps: string[] = [];
    for (const raw of m.dependencies ?? []) {
      const ref = dependencyRef(raw);
      if (!ref || ref.key === key) continue;
      const dep = lookupMod(installed, ref.key);
      if (!dep) {
        issues.push({ code: 'missing', severity: 'error', mod: m.fileName, dependency: ref.display, message: missingText(m.fileName, ref.display) });
        continue;
      }
      const depKey = fileKey(dep.fileName);
      if (depKey === key) continue;
      const depAt = position.get(depKey);
      if (depAt === undefined) {
        issues.push({ code: 'disabled', severity: 'error', mod: m.fileName, dependency: dep.fileName, message: disabledText(m.fileName, dep.fileName) });
        continue;
      }
      deps.push(depKey);
      if (depAt > at) {
        issues.push({ code: 'after', severity: 'error', mod: m.fileName, dependency: dep.fileName, message: afterText(m.fileName, dep.fileName) });
      }
    }
    if (deps.length > 0) edges.set(key, deps);
  }

  const cycles = findCycles(orderKeys, edges).map((c) => c.map((k) => display.get(k) ?? k));
  for (const cycle of cycles) {
    issues.push({ code: 'cycle', severity: 'error', mod: cycle[0]!, dependency: cycle[1], message: cycleText(cycle) });
  }

  for (const m of mods) {
    if (m.shadowedBy !== undefined) {
      issues.push({ code: 'shadowed', severity: 'warning', mod: m.fileName, message: shadowedText(m.fileName, m.shadowedBy) });
    }
    if (m.error !== undefined) {
      issues.push({ code: 'unreadable', severity: 'warning', mod: m.fileName, message: unreadableText(m.fileName) });
    }
  }

  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.length - errors;
  return { issues, errors, warnings, ok: issues.length === 0, cycles };
}

/**
 * Stable topological sort of the enabled mods from the order draft: a dependency goes before the
 * mod that requires it. Among the available mods the one that was earlier in the original order
 * goes first; nothing is added or removed. Missing and disabled dependencies are skipped (they
 * have no place to move to); a cycle leaves the order as it is.
 */
export function sortByDependencies(mods: readonly ModDepInput[], order: readonly string[]): DependencySort {
  const installed = installedByName(mods);
  const nodes = order.map((name, index) => ({ name, key: fileKey(name), index }));
  const first = new Map<string, number>();
  for (const n of nodes) if (!first.has(n.key)) first.set(n.key, n.index);

  const out = new Map<number, number[]>();
  const indegree = new Array<number>(nodes.length).fill(0);
  const depsOf = new Map<string, string[]>();
  const edgeSeen = new Set<string>();
  const done = new Set<string>();
  for (const n of nodes) {
    if (done.has(n.key)) continue;
    done.add(n.key);
    const m = installed.get(n.key);
    if (!m || m.error !== undefined) continue;
    for (const raw of m.dependencies ?? []) {
      const ref = dependencyRef(raw);
      if (!ref || ref.key === n.key) continue;
      const dep = lookupMod(installed, ref.key);
      if (!dep) continue;
      const depKey = fileKey(dep.fileName);
      const from = first.get(depKey);
      const to = first.get(n.key);
      if (from === undefined || to === undefined || from === to) continue;
      const edge = `${from}:${to}`;
      if (edgeSeen.has(edge)) continue;
      edgeSeen.add(edge);
      const list = out.get(from) ?? [];
      list.push(to);
      out.set(from, list);
      indegree[to]!++;
      const deps = depsOf.get(n.key) ?? [];
      deps.push(depKey);
      depsOf.set(n.key, deps);
    }
  }

  const queue: number[] = [];
  for (let i = 0; i < nodes.length; i++) if (indegree[i] === 0) queue.push(i);
  const result: number[] = [];
  while (queue.length > 0) {
    queue.sort((a, b) => a - b);
    const i = queue.shift()!;
    result.push(i);
    for (const j of out.get(i) ?? []) {
      indegree[j]!--;
      if (indegree[j] === 0) queue.push(j);
    }
  }

  if (result.length !== nodes.length) {
    const keys = [...new Set(nodes.map((n) => n.key))];
    const cycles = findCycles(keys, depsOf).map((c) => c.map((k) => installed.get(k)?.fileName ?? k));
    return { order: [...order], moved: [], cycles };
  }

  const newIndex = new Array<number>(nodes.length);
  result.forEach((node, at) => {
    newIndex[node] = at;
  });
  const moved: DependencyMove[] = [];
  nodes.forEach((n, from) => {
    const to = newIndex[from]!;
    if (to !== from) moved.push({ name: n.name, from, to });
  });
  return { order: result.map((i) => nodes[i]!.name), moved, cycles: [] };
}

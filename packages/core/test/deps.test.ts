/**
 * Mod dependency check and safe sorting of the load order (without a file system).
 */
import { describe, expect, it } from 'vitest';
import { checkDependencies, sortByDependencies, type ModDepInput } from '../src/index.ts';

function mod(fileName: string, dependencies: string[] = [], extra: Partial<ModDepInput> = {}): ModDepInput {
  return { fileName, dependencies, ...extra };
}

describe('checkDependencies', () => {
  it('everything is fine without dependencies', () => {
    const mods = [mod('A.mod'), mod('B.mod')];
    const r = checkDependencies(mods, ['A.mod', 'B.mod']);
    expect(r).toMatchObject({ issues: [], errors: 0, warnings: 0, ok: true, cycles: [] });
  });

  it('missing dependency: installed files have no such mod', () => {
    const r = checkDependencies([mod('A.mod', ['B.mod'])], ['A.mod']);
    expect(r.ok).toBe(false);
    expect(r.errors).toBe(1);
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0]).toMatchObject({ code: 'missing', severity: 'error', mod: 'A.mod', dependency: 'B.mod' });
    expect(r.issues[0]!.message.ru).toContain('B.mod');
  });

  it('disabled dependency: installed but not in the order draft', () => {
    const r = checkDependencies([mod('A.mod', ['B.mod']), mod('B.mod')], ['A.mod']);
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0]).toMatchObject({ code: 'disabled', severity: 'error', mod: 'A.mod', dependency: 'B.mod' });
  });

  it('after: the dependency is enabled but loads later', () => {
    const r = checkDependencies([mod('A.mod', ['B.mod']), mod('B.mod')], ['A.mod', 'B.mod']);
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0]).toMatchObject({ code: 'after', severity: 'error', mod: 'A.mod', dependency: 'B.mod' });
  });

  it('a correct chain has no issues', () => {
    const mods = [mod('C.mod', ['B.mod']), mod('B.mod', ['A.mod']), mod('A.mod')];
    const r = checkDependencies(mods, ['A.mod', 'B.mod', 'C.mod']);
    expect(r.ok).toBe(true);
    expect(r.errors).toBe(0);
  });

  it('a cycle is an error, not a sortable order', () => {
    const mods = [mod('A.mod', ['B.mod']), mod('B.mod', ['A.mod'])];
    const r = checkDependencies(mods, ['A.mod', 'B.mod']);
    expect(r.errors).toBe(2); // the «after» issue and the cycle itself
    const cycle = r.issues.find((i) => i.code === 'cycle');
    expect(cycle).toMatchObject({ severity: 'error', mod: 'A.mod' });
    expect(cycle?.message.en).toContain('A.mod');
    expect(cycle?.message.en).toContain('B.mod');
    expect(r.cycles).toHaveLength(1);
    expect(new Set(r.cycles[0])).toEqual(new Set(['A.mod', 'B.mod']));
  });

  it('names are compared case-insensitively', () => {
    const mods = [mod('A.mod', ['b.MOD']), mod('B.mod')];
    const r = checkDependencies(mods, ['B.MOD', 'a.mod']);
    expect(r.ok).toBe(true);
    expect(sortByDependencies(mods, ['B.MOD', 'a.mod']).order).toEqual(['B.MOD', 'a.mod']);
  });

  it('vanilla dependencies are ignored', () => {
    const mods = [mod('A.mod', ['gamedata.base', 'Newwworld.mod', 'Dialogue.mod', 'rebirth.mod', 'data\\gamedata.base', 'GAMEDATA.BASE'])];
    const r = checkDependencies(mods, ['A.mod']);
    expect(r.ok).toBe(true);
  });

  it('self-dependency is ignored (no missing and no cycle)', () => {
    const mods = [mod('A.mod', ['A.mod', 'a.MOD', 'sub\\A'])];
    const r = checkDependencies(mods, ['A.mod']);
    expect(r.ok).toBe(true);
    expect(r.cycles).toEqual([]);
    expect(sortByDependencies(mods, ['A.mod']).moved).toEqual([]);
  });

  it('a path and a missing .mod are normalized', () => {
    const mods = [mod('A.mod', ['sub\\B', 'C.MOD']), mod('B.mod'), mod('C.mod')];
    const r = checkDependencies(mods, ['B.mod', 'C.mod', 'A.mod']);
    expect(r.ok).toBe(true);
  });

  it('an order entry without a file is a missing-file error', () => {
    const r = checkDependencies([mod('A.mod')], ['A.mod', 'Gone.mod']);
    expect(r.errors).toBe(1);
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0]).toMatchObject({ code: 'missing-file', severity: 'error', mod: 'Gone.mod' });
  });

  it('a shadowed Workshop copy is a warning, not an error', () => {
    const mods = [mod('A.mod'), mod('A.mod', [], { shadowedBy: 'C:\\Kenshi\\mods\\A\\A.mod' })];
    const r = checkDependencies(mods, ['A.mod']);
    expect(r.ok).toBe(false);
    expect(r.errors).toBe(0);
    expect(r.warnings).toBe(1);
    expect(r.issues[0]).toMatchObject({ code: 'shadowed', severity: 'warning', mod: 'A.mod' });
    expect(r.issues[0]!.message.en).toContain('mods/A/A.mod');
  });

  it('an unreadable header is a warning and its dependencies are not checked', () => {
    const r = checkDependencies([mod('Broken.mod', ['Nope.mod'], { error: 'bad header' })], ['Broken.mod']);
    expect(r.ok).toBe(false);
    expect(r.errors).toBe(0);
    expect(r.warnings).toBe(1);
    expect(r.issues[0]).toMatchObject({ code: 'unreadable', severity: 'warning', mod: 'Broken.mod' });
    expect(sortByDependencies([mod('Broken.mod', ['Nope.mod'], { error: 'bad header' })], ['Broken.mod']).moved).toEqual([]);
  });

  it('an empty order is fine', () => {
    const r = checkDependencies([mod('A.mod', ['B.mod'])], []);
    expect(r).toMatchObject({ issues: [], errors: 0, warnings: 0, ok: true, cycles: [] });
  });
});

describe('sortByDependencies', () => {
  it('a correct chain is not changed', () => {
    const mods = [mod('C.mod', ['B.mod']), mod('B.mod', ['A.mod']), mod('A.mod')];
    const r = sortByDependencies(mods, ['A.mod', 'B.mod', 'C.mod']);
    expect(r.order).toEqual(['A.mod', 'B.mod', 'C.mod']);
    expect(r.moved).toEqual([]);
    expect(r.cycles).toEqual([]);
  });

  it('a wrong chain is sorted and only moved mods are reported', () => {
    const mods = [mod('C.mod', ['B.mod']), mod('B.mod', ['A.mod']), mod('A.mod')];
    const r = sortByDependencies(mods, ['C.mod', 'B.mod', 'A.mod']);
    expect(r.order).toEqual(['A.mod', 'B.mod', 'C.mod']);
    expect(r.moved).toEqual([
      { name: 'C.mod', from: 0, to: 2 },
      { name: 'A.mod', from: 2, to: 0 },
    ]);
  });

  it('a cycle leaves the original order and lists the cycle', () => {
    const mods = [mod('A.mod', ['B.mod']), mod('B.mod', ['A.mod'])];
    const r = sortByDependencies(mods, ['A.mod', 'B.mod']);
    expect(r.order).toEqual(['A.mod', 'B.mod']);
    expect(r.moved).toEqual([]);
    expect(r.cycles).toHaveLength(1);
    expect(new Set(r.cycles[0])).toEqual(new Set(['A.mod', 'B.mod']));
  });

  it('missing and disabled dependencies do not block sorting', () => {
    const mods = [mod('A.mod', ['Nope.mod', 'Off.mod']), mod('Off.mod'), mod('B.mod')];
    const r = sortByDependencies(mods, ['A.mod', 'B.mod']);
    expect(r.order).toEqual(['A.mod', 'B.mod']);
    expect(r.moved).toEqual([]);
    expect(r.cycles).toEqual([]);
  });

  it('keeps unrelated mods in place (minimal movement)', () => {
    const mods = [mod('B.mod', ['A.mod']), mod('A.mod')];
    const r = sortByDependencies(mods, ['X.mod', 'B.mod', 'A.mod', 'Y.mod', 'Z.mod']);
    expect(r.order).toEqual(['X.mod', 'A.mod', 'B.mod', 'Y.mod', 'Z.mod']);
    expect(r.moved).toEqual([
      { name: 'B.mod', from: 1, to: 2 },
      { name: 'A.mod', from: 2, to: 1 },
    ]);
  });

  it('an empty order stays empty', () => {
    const r = sortByDependencies([mod('A.mod', ['B.mod'])], []);
    expect(r).toEqual({ order: [], moved: [], cycles: [] });
  });

  it('does not add mods that are installed but disabled', () => {
    const mods = [mod('A.mod', ['B.mod']), mod('B.mod')];
    const r = sortByDependencies(mods, ['A.mod']);
    expect(r.order).toEqual(['A.mod']);
  });
});

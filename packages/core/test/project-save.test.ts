import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emptyRecord, encodeText, FileType, itemTypeId, writeDataFile, type DataFile } from '../src/index.ts';
import {
  addBackup,
  autosaveFile,
  autosaveInfo,
  clearAutosave,
  decodeProjectSnapshot,
  encodeProjectSnapshot,
  findRecovery,
  isProjectSnapshot,
  keepAutosaveAsBackup,
  listBackups,
  readAutosave,
  readBackup,
  readBackupProject,
  readProjectAutosave,
  ProjectSaveError,
  safeSaveProject,
  writeAutosave,
  writeProjectAutosave,
  type FileOps,
  type ProjectSnapshot,
} from '../src/node/index.ts';
import { mergeStorePath } from '../src/node/merge-store.ts';

function modBytes(n: number): Uint8Array {
  const record = emptyRecord(itemTypeId('WEAPON')!, `${n}-test.mod`, encodeText(`Blade ${n}`));
  record.changeFlags = 0x80000002;
  record.ints.set('value', n);
  const file: DataFile = {
    fileType: FileType.Mod,
    header: { version: 1, author: encodeText('t'), description: encodeText(''), dependencies: encodeText(''), references: encodeText('') },
    lastId: n,
    records: [record],
    tail: new Uint8Array(),
  };
  return writeDataFile(file);
}

function worldBytes(n: number): Uint8Array {
  return writeDataFile({ fileType: FileType.Data, lastId: n, records: [], tail: new Uint8Array([n]) });
}

function container(entries: readonly { path: string; bytes: Uint8Array }[], version = 1): Uint8Array {
  const encoded = entries.map(({ path, bytes }) => {
    const name = new TextEncoder().encode(path);
    const out = new Uint8Array(8 + name.length + bytes.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, name.length, true);
    out.set(name, 4);
    view.setUint32(4 + name.length, bytes.length, true);
    out.set(bytes, 8 + name.length);
    return out;
  });
  const out = new Uint8Array(8 + encoded.reduce((sum, entry) => sum + entry.length, 0));
  out.set(new TextEncoder().encode('KBP1'));
  const view = new DataView(out.buffer);
  view.setUint16(4, version, true);
  view.setUint16(6, entries.length, true);
  let offset = 8;
  for (const entry of encoded) {
    out.set(entry, offset);
    offset += entry.length;
  }
  return out;
}

let root: string;
let data: string;
let modPath: string;
let ref: { path: string; modName: string };
const worldDir = (): string => join(dirname(modPath), 'leveldata');
const worldPath = (name: string): string => join(worldDir(), name);
const hash = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const options = (): { dataDir: string; keep: number; now: number } => ({ dataDir: data, keep: 5, now: 2000 });
const ls = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).sort() : []);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kedit-project-save-'));
  data = join(root, 'userData');
  modPath = join(root, 'mods', 'Test.mod');
  ref = { path: modPath, modName: 'Test.mod' };
  mkdirSync(dirname(modPath), { recursive: true });
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('project snapshot container', () => {
  it('round-trips mod, merge store and world files', () => {
    const snapshot: ProjectSnapshot = {
      mod: modBytes(1),
      mergeStore: '{"version":1}',
      world: [
        { path: 'zone.-2.30.zone', bytes: new Uint8Array([1, 2, 3]) },
        { path: 'leveldata.level', bytes: new Uint8Array([4]) },
        { path: 'interiors.level', bytes: new Uint8Array([5, 6]) },
      ],
    };
    const bytes = encodeProjectSnapshot(snapshot);
    expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe('KBP1');
    expect(isProjectSnapshot(bytes)).toBe(true);
    expect(decodeProjectSnapshot(bytes)).toEqual(snapshot);
  });

  it('supports a mod-only snapshot and rejects invalid input', () => {
    const bytes = encodeProjectSnapshot({ mod: modBytes(1) });
    expect(decodeProjectSnapshot(bytes)).toEqual({ mod: modBytes(1) });
    expect(isProjectSnapshot(new Uint8Array([1, 2, 3]))).toBe(false);
    expect(() => encodeProjectSnapshot({ mod: modBytes(1), world: [{ path: '../zone.1.2.zone', bytes: new Uint8Array() }] })).toThrow(/unsafe/);
    expect(() => encodeProjectSnapshot({ mod: modBytes(1), world: [{ path: 'other.zone', bytes: new Uint8Array() }] })).toThrow(/unsafe/);
    expect(() => encodeProjectSnapshot({
      mod: modBytes(1),
      world: [{ path: 'zone.1.2.zone', bytes: new Uint8Array() }, { path: 'zone.1.2.zone', bytes: new Uint8Array() }],
    })).toThrow(/duplicate/);
  });

  it('rejects bad magic, versions, sizes, duplicates, unsafe names and missing mod', () => {
    const mod = modBytes(1);
    expect(isProjectSnapshot(container([{ path: 'project.mod', bytes: mod }], 2))).toBe(false);
    expect(() => decodeProjectSnapshot(container([{ path: 'project.mod', bytes: mod }], 2))).toThrow(/version/);
    expect(() => decodeProjectSnapshot(container([{ path: 'project.mod', bytes: mod }, { path: 'project.mod', bytes: mod }]))).toThrow(/duplicate/);
    expect(() => decodeProjectSnapshot(container([{ path: 'leveldata/../zone.1.2.zone', bytes: mod }]))).toThrow(/unsafe/);
    expect(() => decodeProjectSnapshot(container([{ path: 'merge.json', bytes: mod }]))).toThrow(/no project.mod/);
    const bytes = encodeProjectSnapshot({ mod });
    expect(() => decodeProjectSnapshot(bytes.subarray(0, bytes.length - 1))).toThrow(/truncated/);
    expect(() => decodeProjectSnapshot(new Uint8Array([...bytes, 0]))).toThrow(/trailing/);
    const badMagic = bytes.slice();
    badMagic[0] = 0;
    expect(() => decodeProjectSnapshot(badMagic)).toThrow(/not a project/);
  });
});

describe('full project autosave and backups', () => {
  it('legacy raw autosaves and backups still read as mod-only snapshots', () => {
    writeAutosave(data, ref, modBytes(1), { now: 1000 });
    expect(readAutosave(data, ref)).toEqual(modBytes(1));
    expect(readProjectAutosave(data, ref)).toEqual({ mod: modBytes(1) });
    const backup = addBackup(data, ref, modBytes(2), 'backup', 5, 2000);
    expect(readBackupProject(data, ref, backup!.id)).toEqual({ mod: modBytes(2) });
    expect(readBackup(data, ref, backup!.id)).toEqual(modBytes(2));
  });

  it('autosave metadata is atomic and describes the full snapshot', () => {
    const snapshot: ProjectSnapshot = { mod: modBytes(1), mergeStore: '{}', world: [{ path: 'zone.1.2.zone', bytes: new Uint8Array([8]) }] };
    expect(writeProjectAutosave(data, ref, snapshot, { now: 1234 })).toEqual({ savedAt: 1234, size: snapshot.mod.length });
    expect(readProjectAutosave(data, ref)).toEqual(snapshot);
    expect(readAutosave(data, ref)).toEqual(snapshot.mod);
    expect(autosaveInfo(data, ref)).toEqual({ savedAt: 1234, size: snapshot.mod.length });
    const meta = JSON.parse(readFileSync(autosaveFile(data, ref).replace(/\.mod$/, '.json'), 'utf8')) as Record<string, unknown>;
    expect(meta).toMatchObject({ path: modPath, modName: 'Test.mod', worldFiles: ['zone.1.2.zone'], mergeStore: '{}' });
    expect(ls(join(data, 'autosave')).every((name) => !name.includes('.tmp'))).toBe(true);
    const metaFile = autosaveFile(data, ref).replace(/\.mod$/, '.json');
    writeFileSync(metaFile, '{broken');
    expect(autosaveInfo(data, ref)?.size).toBe(readFileSync(autosaveFile(data, ref)).length);
    expect(clearAutosave(data, ref)).toBe(true);
  });

  it('offers recovery when only world changed, even if mod bytes match', () => {
    writeFileSync(modPath, modBytes(1));
    utimesSync(modPath, Date.now() / 1000 - 60, Date.now() / 1000 - 60);
    mkdirSync(worldDir());
    writeFileSync(worldPath('zone.1.2.zone'), new Uint8Array([1]));
    const snapshot: ProjectSnapshot = { mod: modBytes(1), world: [{ path: 'zone.1.2.zone', bytes: new Uint8Array([2]) }] };
    writeProjectAutosave(data, ref, snapshot, { now: Date.now() + 10_000 });
    expect(findRecovery(data, ref)).toMatchObject({ modExists: true, size: modBytes(1).length });
    writeFileSync(worldPath('zone.1.2.zone'), new Uint8Array([2]));
    expect(findRecovery(data, ref)).toBeUndefined();
  });

  it('offers recovery when only merge changed and suppresses a fully equal snapshot', () => {
    writeFileSync(modPath, modBytes(1));
    utimesSync(modPath, Date.now() / 1000 - 60, Date.now() / 1000 - 60);
    const snapshot: ProjectSnapshot = { mod: modBytes(1), mergeStore: '{"changed":true}' };
    writeProjectAutosave(data, ref, snapshot, { now: Date.now() + 10_000 });
    expect(findRecovery(data, ref)).toBeDefined();
    mkdirSync(dirname(mergeStorePath(modPath)), { recursive: true });
    writeFileSync(mergeStorePath(modPath), snapshot.mergeStore!);
    expect(findRecovery(data, ref)).toBeUndefined();
  });

  it('keeping an autosave as a backup preserves world and merge', () => {
    const snapshot: ProjectSnapshot = {
      mod: modBytes(1),
      mergeStore: '{"kept":true}',
      world: [{ path: 'leveldata.level', bytes: new Uint8Array([3, 4]) }],
    };
    writeProjectAutosave(data, ref, snapshot, { now: 5000 });
    const entry = keepAutosaveAsBackup(data, ref, 5);
    expect(entry).toMatchObject({ kind: 'autosave', time: 5000, size: encodeProjectSnapshot(snapshot).length });
    expect(readBackupProject(data, ref, entry!.id)).toEqual(snapshot);
    expect(readBackup(data, ref, entry!.id)).toEqual(snapshot.mod);
    expect(readProjectAutosave(data, ref)).toBeUndefined();
  });
});

describe('safeSaveProject', () => {
  it('saves mod, merge and only the passed world files atomically', () => {
    safeSaveProject({ path: modPath, bytes: modBytes(1) }, options());
    mkdirSync(worldDir());
    writeFileSync(mergeStorePath(modPath), 'old merge');
    writeFileSync(worldPath('zone.9.9.zone'), 'untouched');
    const input = {
      path: modPath,
      bytes: modBytes(2),
      mergeStore: 'new merge',
      world: [{ path: 'zone.1.2.zone', bytes: worldBytes(7) }],
    };
    const result = safeSaveProject(input, options());
    expect(result.backup?.kind).toBe('backup');
    expect(readFileSync(modPath)).toEqual(Buffer.from(input.bytes));
    expect(readFileSync(mergeStorePath(modPath), 'utf8')).toBe('new merge');
    expect(readFileSync(worldPath('zone.1.2.zone'))).toEqual(Buffer.from(worldBytes(7)));
    expect(readFileSync(worldPath('zone.9.9.zone'), 'utf8')).toBe('untouched');
    expect(readBackupProject(data, ref, result.backup!.id)).toMatchObject({
      mod: modBytes(1),
      mergeStore: 'old merge',
      world: [{ path: 'zone.9.9.zone', bytes: new TextEncoder().encode('untouched') }],
    });
    expect(ls(dirname(modPath))).toEqual(['Test.kedit-merge.json', 'Test.mod', 'leveldata']);
    expect(ls(worldDir())).toEqual(['zone.1.2.zone', 'zone.9.9.zone']);
  });

  it('does not create a backup when every target is already identical', () => {
    safeSaveProject({ path: modPath, bytes: modBytes(1) }, options());
    const result = safeSaveProject({ path: modPath, bytes: modBytes(1) }, { ...options(), now: 3000 });
    expect(result.backup).toBeUndefined();
    expect(listBackups(data, ref)).toEqual([]);
  });

  it('a stale hash fails before writes or backups', () => {
    writeFileSync(modPath, modBytes(1));
    mkdirSync(worldDir());
    writeFileSync(worldPath('zone.1.2.zone'), 'old');
    expect(() => safeSaveProject(
      { path: modPath, bytes: modBytes(2), world: [{ path: 'zone.1.2.zone', bytes: worldBytes(2) }] },
      { ...options(), expectedModHash: hash(modBytes(9)) },
    )).toThrow(expect.objectContaining({ name: 'ProjectSaveError', code: 'stale' }));
    expect(readFileSync(modPath)).toEqual(Buffer.from(modBytes(1)));
    expect(readFileSync(worldPath('zone.1.2.zone'), 'utf8')).toBe('old');
    expect(listBackups(data, ref)).toEqual([]);
    expect(ls(dirname(modPath))).toEqual(['Test.mod', 'leveldata']);
  });

  it('accepts the current hash and validates mod and world paths before writing', () => {
    writeFileSync(modPath, modBytes(1));
    expect(() => safeSaveProject({ path: modPath, bytes: modBytes(2) }, { ...options(), expectedModHash: hash(modBytes(1)).toUpperCase() })).not.toThrow();
    expect(() => safeSaveProject({ path: modPath, bytes: new Uint8Array([1]) }, options())).toThrow();
    expect(() => safeSaveProject({ path: modPath, bytes: modBytes(3), world: [{ path: '../bad.zone', bytes: new Uint8Array() }] }, options())).toThrow(/unsafe/);
    expect(() => safeSaveProject({ path: modPath, bytes: modBytes(3), world: [{ path: 'zone.1.2.zone', bytes: new Uint8Array([1]) }] }, options())).toThrow();
    expect(readFileSync(modPath)).toEqual(Buffer.from(modBytes(2)));
  });

  it('a staging failure leaves all files unchanged and makes no backup', () => {
    writeFileSync(modPath, modBytes(1));
    mkdirSync(worldDir());
    writeFileSync(worldPath('zone.1.2.zone'), 'old');
    const ops: FileOps = {
      writeFile(path, bytes) {
        if (basename(path) === '1') throw new Error('disk full');
        writeFileSync(path, bytes);
      },
      rename(from, to) { renameSync(from, to); },
    };
    let caught: unknown;
    try {
      safeSaveProject(
        { path: modPath, bytes: modBytes(2), world: [{ path: 'zone.1.2.zone', bytes: worldBytes(2) }] },
        { ...options(), ops },
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ProjectSaveError);
    expect((caught as ProjectSaveError).code).toBe('io');
    expect((caught as ProjectSaveError).cause).toBeInstanceOf(Error);
    expect(readFileSync(modPath)).toEqual(Buffer.from(modBytes(1)));
    expect(readFileSync(worldPath('zone.1.2.zone'), 'utf8')).toBe('old');
    expect(listBackups(data, ref)).toEqual([]);
    expect(ls(dirname(modPath))).toEqual(['Test.mod', 'leveldata']);
  });

  it('a commit failure rolls back files already replaced', () => {
    writeFileSync(modPath, modBytes(1));
    mkdirSync(worldDir());
    writeFileSync(worldPath('zone.1.2.zone'), 'old first');
    writeFileSync(worldPath('zone.3.4.zone'), 'old second');
    let failed = false;
    const ops: FileOps = {
      writeFile: (path, bytes) => { writeFileSync(path, bytes); },
      rename(from, to) {
        if (!failed && dirname(from).includes('.kenshi-save-') && basename(from) === '3') {
          failed = true;
          throw Object.assign(new Error('locked'), { code: 'EIO' });
        }
        renameSync(from, to);
      },
    };
    let caught: unknown;
    try {
      safeSaveProject(
        {
          path: modPath,
          bytes: modBytes(2),
          mergeStore: 'new merge',
          world: [{ path: 'zone.1.2.zone', bytes: worldBytes(2) }, { path: 'zone.3.4.zone', bytes: worldBytes(3) }],
        },
        { ...options(), ops },
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ProjectSaveError);
    expect((caught as ProjectSaveError).code).toBe('io');
    expect((caught as ProjectSaveError).cause).toMatchObject({ message: 'locked' });
    expect(failed).toBe(true);
    expect(readFileSync(modPath)).toEqual(Buffer.from(modBytes(1)));
    expect(existsSync(mergeStorePath(modPath))).toBe(false);
    expect(readFileSync(worldPath('zone.1.2.zone'), 'utf8')).toBe('old first');
    expect(readFileSync(worldPath('zone.3.4.zone'), 'utf8')).toBe('old second');
    expect(ls(dirname(modPath))).toEqual(['Test.mod', 'leveldata']);
  });

  it('a backup error does not prevent saving', () => {
    writeFileSync(modPath, modBytes(1));
    const blocked = join(root, 'blocked');
    writeFileSync(blocked, 'x');
    const result = safeSaveProject({ path: modPath, bytes: modBytes(2) }, { dataDir: blocked, keep: 5 });
    expect(result.backupError).toBeTruthy();
    expect(result.backup).toBeUndefined();
    expect(readFileSync(modPath)).toEqual(Buffer.from(modBytes(2)));
  });
});

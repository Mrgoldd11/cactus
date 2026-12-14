/** Atomic, rollback-capable saving of a .mod together with its merge sidecar and world files. */
import { createHash } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import {
  addBackup,
  assertReadable,
  type FileOps,
  type SafeSaveOptions,
  type SafeSaveResult,
} from './backup.ts';
import { mergeStorePath } from './merge-store.ts';
import { assertProjectWorldPath, encodeProjectSnapshot, type ProjectSnapshot, type ProjectSnapshotWorld } from './project-snapshot.ts';

export class ProjectSaveError extends Error {
  readonly code: 'stale' | 'io';

  constructor(code: 'stale' | 'io', message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ProjectSaveError';
    this.code = code;
  }
}

export interface SafeProjectSaveInput {
  path: string;
  bytes: Uint8Array;
  mergeStore?: string;
  world?: readonly ProjectSnapshotWorld[];
}

interface Target {
  path: string;
  bytes: Uint8Array;
  previous?: Uint8Array;
}

const REAL_OPS: FileOps = {
  writeFile(path, bytes) {
    const fd = openSync(path, 'w');
    try {
      let offset = 0;
      while (offset < bytes.length) offset += writeSync(fd, bytes, offset, bytes.length - offset);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  },
  rename: renameSync,
};

function readBytes(path: string): Uint8Array {
  const bytes = readFileSync(path);
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length);
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && Buffer.compare(a, b) === 0;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function previousWorldFiles(path: string): ProjectSnapshotWorld[] {
  const dir = join(dirname(path), 'leveldata');
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(zone|level)$/i.test(entry.name))
    .map((entry) => entry.name)
    .sort()
    .map((name) => ({ path: name, bytes: readBytes(join(dir, name)) }));
}

function previousSnapshot(path: string): ProjectSnapshot {
  const snapshot: ProjectSnapshot = { mod: readBytes(path) };
  const merge = mergeStorePath(path);
  if (existsSync(merge)) snapshot.mergeStore = readFileSync(merge, 'utf8');
  const world = previousWorldFiles(path);
  if (world.length > 0) snapshot.world = world;
  return snapshot;
}

function renameWithRetry(ops: FileOps, from: string, to: string): void {
  for (let attempt = 0; ; attempt++) {
    try {
      ops.rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt >= 3 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60 * (attempt + 1));
    }
  }
}

function rollbackTarget(target: Target, ops: FileOps): void {
  if (target.previous === undefined) {
    if (existsSync(target.path)) unlinkSync(target.path);
    return;
  }
  const rollback = `${target.path}.rollback-${process.pid}`;
  try {
    ops.writeFile(rollback, target.previous);
    if (!sameBytes(readBytes(rollback), target.previous)) throw new Error(`rollback verification failed: ${target.path}`);
    renameWithRetry(ops, rollback, target.path);
  } finally {
    rmSync(rollback, { force: true });
  }
}

/**
 * Save the complete project. Every new file is staged and verified first; a failed commit restores
 * all files already replaced. Backup failures are reported but never prevent the save.
 */
export function safeSaveProject(
  input: SafeProjectSaveInput,
  options: SafeSaveOptions & { expectedModHash?: string },
): SafeSaveResult {
  assertReadable(input.bytes);
  const targets: Target[] = [{ path: input.path, bytes: input.bytes }];
  if (input.mergeStore !== undefined) targets.push({ path: mergeStorePath(input.path), bytes: new TextEncoder().encode(input.mergeStore) });
  for (const file of input.world ?? []) {
    assertProjectWorldPath(file.path);
    assertReadable(file.bytes);
    targets.push({ path: join(dirname(input.path), 'leveldata', file.path), bytes: file.bytes });
  }
  // The codec also rejects duplicate world entries.
  encodeProjectSnapshot({
    mod: input.bytes,
    ...(input.mergeStore !== undefined ? { mergeStore: input.mergeStore } : {}),
    ...(input.world !== undefined ? { world: [...input.world] } : {}),
  });

  if (options.expectedModHash !== undefined) {
    const current = existsSync(input.path) ? readBytes(input.path) : undefined;
    const hash = current ? createHash('sha256').update(current).digest('hex') : '';
    if (!current || hash !== options.expectedModHash.toLowerCase()) {
      throw new ProjectSaveError('stale', 'the mod changed on disk; reload it before saving');
    }
  }

  for (const target of targets) {
    if (existsSync(target.path)) target.previous = readBytes(target.path);
  }
  if (targets.every((target) => target.previous !== undefined && sameBytes(target.previous, target.bytes))) {
    return { path: input.path };
  }

  const ref = { path: input.path, modName: basename(input.path) };
  const out: SafeSaveResult = { path: input.path };
  const ops = options.ops ?? REAL_OPS;
  let staging: string | undefined;
  const replaced: Target[] = [];
  try {
    mkdirSync(dirname(input.path), { recursive: true });
    staging = mkdtempSync(join(dirname(input.path), '.kenshi-save-'));
    const staged = targets.map((target, index) => {
      const file = join(staging!, String(index));
      ops.writeFile(file, target.bytes);
      const written = readBytes(file);
      if (!sameBytes(written, target.bytes)) throw new Error(`verification failed: ${file} differs from the data being saved`);
      return file;
    });

    if (existsSync(input.path)) {
      try {
        const backup = addBackup(options.dataDir, ref, encodeProjectSnapshot(previousSnapshot(input.path)), 'backup', options.keep, options.now);
        if (backup) out.backup = backup;
      } catch (error) {
        out.backupError = message(error);
      }
    }

    for (let i = 0; i < targets.length; i++) {
      const target = targets[i]!;
      mkdirSync(dirname(target.path), { recursive: true });
      renameWithRetry(ops, staged[i]!, target.path);
      replaced.push(target);
    }
    return out;
  } catch (error) {
    const rollbackErrors: string[] = [];
    for (const target of replaced.reverse()) {
      try {
        rollbackTarget(target, ops);
      } catch (rollbackError) {
        rollbackErrors.push(`${target.path}: ${message(rollbackError)}`);
      }
    }
    const detail = rollbackErrors.length > 0 ? `; rollback failed for ${rollbackErrors.join('; ')}` : '';
    throw new ProjectSaveError('io', `could not save project: ${message(error)}${detail}`, { cause: error });
  } finally {
    if (staging) {
      try {
        rmSync(staging, { recursive: true, force: true });
      } catch {
        // Do not mask a save or rollback error if cleanup is also blocked.
      }
    }
  }
}

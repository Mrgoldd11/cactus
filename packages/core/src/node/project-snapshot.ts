/** Versioned container for a complete project: .mod, merge sidecar and edited world files. */
export interface ProjectSnapshotWorld {
  path: string;
  bytes: Uint8Array;
}

export interface ProjectSnapshot {
  mod: Uint8Array;
  mergeStore?: string;
  world?: ProjectSnapshotWorld[];
}

// Header: magic, u16 version, u16 entry count. Entry: u32 path length, UTF-8 path, u32 data length, data.
const MAGIC = 'KBP1';
const VERSION = 1;
const MAX_ENTRIES = 0xffff;
const MAX_PATH_BYTES = 1024;
const WORLD_NAME = /^(?:zone\.-?\d+\.-?\d+\.zone|leveldata\.level|interiors\.level)$/;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

export function assertProjectWorldPath(path: string): void {
  if (!WORLD_NAME.test(path)) throw new Error(`unsafe or unsupported world file name: ${path}`);
}

function u32Length(bytes: Uint8Array): number {
  if (bytes.length > 0xffff_ffff) throw new Error('project snapshot entry is too large');
  return bytes.length;
}

function concat(chunks: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function headerBytes(entryCount: number): Uint8Array {
  if (!Number.isInteger(entryCount) || entryCount < 1 || entryCount > MAX_ENTRIES) throw new Error('invalid project snapshot entry count');
  const out = new Uint8Array(8);
  out.set(textEncoder.encode(MAGIC), 0);
  new DataView(out.buffer).setUint16(4, VERSION, true);
  new DataView(out.buffer).setUint16(6, entryCount, true);
  return out;
}

function encodeEntry(path: string, bytes: Uint8Array): Uint8Array {
  const name = textEncoder.encode(path);
  if (name.length > MAX_PATH_BYTES) throw new Error('project snapshot entry path is too long');
  const out = new Uint8Array(8 + name.length + u32Length(bytes));
  const view = new DataView(out.buffer);
  view.setUint32(0, name.length, true);
  out.set(name, 4);
  view.setUint32(4 + name.length, bytes.length, true);
  out.set(bytes, 8 + name.length);
  return out;
}

export function encodeProjectSnapshot(snapshot: ProjectSnapshot): Uint8Array {
  const entries: { path: string; bytes: Uint8Array }[] = [{ path: 'project.mod', bytes: snapshot.mod }];
  if (snapshot.mergeStore !== undefined) entries.push({ path: 'merge.json', bytes: textEncoder.encode(snapshot.mergeStore) });
  for (const file of snapshot.world ?? []) {
    assertProjectWorldPath(file.path);
    entries.push({ path: `leveldata/${file.path}`, bytes: file.bytes });
  }
  const paths = new Set<string>();
  for (const entry of entries) {
    if (paths.has(entry.path)) throw new Error(`duplicate project snapshot entry: ${entry.path}`);
    paths.add(entry.path);
  }
  return concat([headerBytes(entries.length), ...entries.map((entry) => encodeEntry(entry.path, entry.bytes))]);
}

export function decodeProjectSnapshot(bytes: Uint8Array): ProjectSnapshot {
  if (bytes.length < 8 || textDecoder.decode(bytes.subarray(0, 4)) !== MAGIC) throw new Error('not a project snapshot');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(4, true) !== VERSION) throw new Error('unsupported project snapshot version');
  const count = view.getUint16(6, true);
  if (count < 1 || count > MAX_ENTRIES) throw new Error('invalid project snapshot entry count');
  const entries = new Map<string, Uint8Array>();
  let offset = 8;
  for (let i = 0; i < count; i++) {
    if (offset + 4 > bytes.length) throw new Error('truncated project snapshot entry');
    const nameLength = view.getUint32(offset, true);
    offset += 4;
    if (nameLength === 0 || nameLength > MAX_PATH_BYTES || offset + nameLength + 4 > bytes.length) throw new Error('invalid project snapshot entry path');
    const path = textDecoder.decode(bytes.subarray(offset, offset + nameLength));
    offset += nameLength;
    const length = view.getUint32(offset, true);
    offset += 4;
    if (offset + length > bytes.length) throw new Error('truncated project snapshot entry data');
    if (entries.has(path)) throw new Error(`duplicate project snapshot entry: ${path}`);
    if (path !== 'project.mod' && path !== 'merge.json') {
      if (!path.startsWith('leveldata/')) throw new Error(`unsafe project snapshot entry: ${path}`);
      assertProjectWorldPath(path.slice('leveldata/'.length));
    }
    entries.set(path, bytes.slice(offset, offset + length));
    offset += length;
  }
  if (offset !== bytes.length) throw new Error('trailing data in project snapshot');
  const mod = entries.get('project.mod');
  if (!mod) throw new Error('project snapshot has no project.mod');
  const snapshot: ProjectSnapshot = { mod };
  const merge = entries.get('merge.json');
  if (merge) snapshot.mergeStore = textDecoder.decode(merge);
  const world: ProjectSnapshotWorld[] = [];
  for (const [path, data] of entries) {
    if (path.startsWith('leveldata/')) world.push({ path: path.slice('leveldata/'.length), bytes: data });
  }
  if (world.length > 0 || entries.size > (merge ? 2 : 1)) snapshot.world = world;
  return snapshot;
}

export function isProjectSnapshot(bytes: Uint8Array): boolean {
  try {
    decodeProjectSnapshot(bytes);
    return true;
  } catch {
    return false;
  }
}

/**
 * Server state: game paths, vanilla layers (read once) and the open mod.
 * While no mod is open, commands work on vanilla (the context of a new empty mod).
 */
import { basename, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { LiveClient } from './live-client.ts';
import { readFileSync, statSync } from 'node:fs';
import { base64ToBytes, type DataFile, MergeLedger, type MergeSource, type LevelDataInfo, ModContext, readDataFile, serializeMergeStore, type GameSchema, type Layer, type LiveSnapshot, type LiveState, type PoFile, type ProposeResult, type TranslationIndex, type AiChangeset, type EditOp, WorldEdits, WorldIndex, writeDataFile } from '@kenshi-editor/core';
import {
  cactusDataDir,
  detectLevelData,
  extensionsFor,
  type FoundExtension,
  gamedataPoPath,
  loadMergeLedger,
  readMergeSource,
  mergeStorePath,
  hasGame,
  loadGamedataPo,
  isInGameFolders,
  isInWorkshop,
  loadGameSchema,
  loadModContext,
  loadVanillaLayers,
  loadWorld,
  Heightmap,
  heightmapPath,
  readWorldFiles,
  worldDirs,
  loadTranslation,
  resolveDataLocale,
  liveDiscoveryPath,
  loadModLayers,
  type ModLayers,
  readLiveDiscovery,
  resolveModPath,
  saveModContext,
  type GamePaths,
} from '@kenshi-editor/core/node';

export class SessionError extends Error {
  override name = 'SessionError';
}

export interface OpenRequest {
  /** Path to a .mod or an installed mod name; if the file does not exist — a new mod with this path. */
  mod?: string;
  /** File name of a new mod (`My mod.mod`) if `mod` is not given. */
  name?: string;
  dependencies?: string[];
}

export interface OpenResult {
  ctx: ModContext;
  path?: string;
  /** SHA-256 of the .mod as it was read from disk. */
  diskHash?: string;
  missingDependencies: string[];
  dependencyPaths: string[];
  /** Schema extensions (FCS Extended files of the mod and of its dependencies) applied to the schema. */
  extensions: FoundExtension[];
}

/** .mod files whose `leveldata` is overlaid on vanilla: dependencies, then the mod itself. */
function worldModFiles(cur: OpenResult | undefined): string[] {
  return [...(cur?.dependencyPaths ?? []), ...(cur?.path !== undefined ? [cur.path] : [])];
}

export class Session {
  readonly paths: GamePaths;
  readonly cwd: string;
  /** Cactus user data folder for safe-save backups. */
  readonly dataDir: string;
  /** Locale of translated names and texts (`ru_RU`); undefined — originals only. */
  readonly dataLocale: string | undefined;
  private vanillaCache?: Layer[];
  private poCache?: PoFile | null;
  private translationCache?: TranslationIndex | null;
  private current?: OpenResult;
  private worldCache?: { key: string; world: WorldIndex };
  /** World edits of the open mod (move, rotation, new and deleted objects) and the world with them. */
  private editsCache?: { owner: OpenResult; edits: WorldEdits; version: number; index?: { version: number; world: WorldIndex } };
  private heightmap?: Promise<Heightmap>;
  private live?: { client: LiveClient; state: LiveState; synced?: { session: number; version: number } };
  /** Merge decisions of the open mod (read from the sidecar file on first access). */
  private ledgerCache?: { owner: OpenResult; ledger: MergeLedger };
  private readonly depCache = new Map<string, Layer>();
  /** Parsed player mods for conflicts: path → size/time and file. */
  private readonly modFileCache = new Map<string, { stamp: string; file: DataFile }>();

  /** `dataLocale`: a locale code or `none`; default — KENSHI_DATA_LOCALE, then the game's settings.cfg. */
  constructor(paths: GamePaths, cwd: string, dataLocale: string | undefined = process.env['KENSHI_DATA_LOCALE'], env: NodeJS.ProcessEnv = process.env) {
    this.paths = paths;
    this.cwd = cwd;
    this.dataDir = cactusDataDir(env);
    this.dataLocale = resolveDataLocale(paths, dataLocale);
  }

  private vanilla(): Layer[] {
    if (!hasGame(this.paths)) throw new SessionError(`No game in ${this.paths.kenshi} (set KENSHI_DIR or --game)`);
    return (this.vanillaCache ??= loadVanillaLayers(this.paths));
  }

  /**
   * Schema of the opened mod: the game's schema with the schema extensions of the mod and of
   * its dependencies. Without a mod, the game's schema alone. Core keeps parsed schemas in
   * memory by the state of their files, so nothing is cached here.
   */
  schema(): GameSchema {
    if (!hasGame(this.paths)) throw new SessionError(`No game in ${this.paths.kenshi}`);
    return this.current?.ctx.schema ?? loadGameSchema(this.paths);
  }

  /** Translation of the game texts (`<locale>.translation`) of the data language, if any. */
  translation(): TranslationIndex | undefined {
    const locale = this.dataLocale;
    if (this.translationCache === undefined) this.translationCache = hasGame(this.paths) && locale !== undefined ? (loadTranslation(this.paths, locale) ?? null) : null;
    return this.translationCache ?? undefined;
  }

  po(): PoFile | undefined {
    const locale = this.dataLocale;
    if (this.poCache === undefined) this.poCache = locale !== undefined && existsSync(gamedataPoPath(this.paths, locale)) ? loadGamedataPo(this.paths, locale) : null;
    return this.poCache ?? undefined;
  }

  get opened(): OpenResult | undefined {
    return this.current;
  }

  /** The open mod; if nothing is open — a new empty mod on top of vanilla. */
  ctx(): ModContext {
    return (this.current ??= this.load({})).ctx;
  }

  open(req: OpenRequest): OpenResult {
    if (this.live) throw new SessionError('Connected to the editor: the mod is opened in the editor window (or connect_editor with disconnect: true)');
    return (this.current = this.load(req));
  }

  private load(req: OpenRequest): OpenResult {
    let path: string | undefined;
    if (req.mod !== undefined) path = resolveModPath(this.paths, req.mod, this.cwd) ?? resolve(this.cwd, req.mod);
    const loaded = loadModContext({
      paths: this.paths,
      vanilla: this.vanilla(),
      ...(path !== undefined ? { modPath: path } : {}),
      ...(req.name !== undefined ? { modName: req.name } : {}),
      ...(req.dependencies ? { dependencies: req.dependencies } : {}),
      // The schema depends on the mod (its schema extensions); core reads it from disk once
      // per state of the files. The translation is one for the session.
      schema: true,
      ...(this.po() ? { po: this.po()!, ...(this.dataLocale !== undefined ? { dataLocale: this.dataLocale } : {}) } : { po: false }),
    });
    const diskHash = path !== undefined && existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex') : undefined;
    return { ...loaded, ...(path !== undefined ? { path } : {}), ...(diskHash !== undefined ? { diskHash } : {}) };
  }

  /**
   * The world (towns, buildings, instances in zones) of vanilla and the `leveldata` folders of the dependencies and
   * the open mod. Read once per set of mods (~1–2 s).
   */
  world(): WorldIndex {
    const cur = this.current;
    const e = this.editsCache;
    if (e && cur && e.owner === cur) {
      if (e.index?.version !== e.version) e.index = { version: e.version, world: new WorldIndex(e.edits.files()) };
      return e.index.world;
    }
    const modFiles = worldModFiles(cur);
    const key = modFiles.join('\n');
    if (this.worldCache?.key !== key) this.worldCache = { key, world: loadWorld(this.paths, { modFiles }).world };
    return this.worldCache.world;
  }

  /**
   * World edits of the open mod: their own undo steps (not mixed with record edits). Level files
   * are read on first access. With the editor connected, the world is edited in its window.
   */
  worldEdits(): WorldEdits {
    if (this.live) throw new SessionError('Connected to the editor: world objects are moved in the editor window (the World panel). connect_editor with disconnect: true edits the mod file directly');
    this.ctx();
    const cur = this.current!;
    if (this.editsCache?.owner !== cur) {
      const { files } = readWorldFiles(worldDirs(this.paths, worldModFiles(cur)));
      const name = cur.ctx.modName;
      const layer = cur.path !== undefined ? basename(cur.path) : /\.mod$/i.test(name) ? name : `${name}.mod`;
      const entry: NonNullable<Session['editsCache']> = { owner: cur, edits: new WorldEdits(files, layer), version: 0 };
      entry.edits.onChange(() => {
        entry.version++;
      });
      this.editsCache = entry;
    }
    return this.editsCache.edits;
  }

  /**
   * World edits with interiors read in (`interiors.level` of vanilla, dependencies and the mod): the
   * same object and the same undo history as `worldEdits`.
   */
  interiorEdits(): WorldEdits {
    const edits = this.worldEdits();
    if (!edits.isLoaded('interiors.level')) {
      const { files } = readWorldFiles(worldDirs(this.paths, worldModFiles(this.current)), { interiors: true });
      edits.addFiles(files.filter((f) => f.path.toLowerCase() === 'interiors.level'));
    }
    return edits;
  }

  /** Whether the open mod has unsaved world edits. */
  worldDirty(): boolean {
    const e = this.editsCache;
    return e !== undefined && e.owner === this.current && e.edits.isDirty();
  }

  /** Ground height at world points (the game heightmap); undefined — no map. */
  async groundAt(points: readonly { x: number; z: number }[]): Promise<number[] | undefined> {
    const path = heightmapPath(this.paths.kenshi);
    if (!existsSync(path)) return undefined;
    this.heightmap ??= Heightmap.open(path);
    return (await this.heightmap).heightsAt(points);
  }

  /**
   * Layers for conflicts: vanilla, mods from `mods.cfg` (with `all` — all installed) and the open
   * mod (its records as they are now, with unsaved edits) in its place or last.
   * Mod files are read once, until they change. Read only.
   */
  modLayers(all: boolean): ModLayers & { opened?: string } {
    const read = (path: string): DataFile => {
      const st = statSync(path);
      const stamp = `${st.size}:${st.mtimeMs}`;
      const hit = this.modFileCache.get(path);
      if (hit?.stamp === stamp) return hit.file;
      const file = readDataFile(readFileSync(path));
      this.modFileCache.set(path, { stamp, file });
      return file;
    };
    const cur = this.current;
    const opened = cur && cur.ctx.modRecords().length > 0 ? cur.ctx.modName : undefined;
    const r = loadModLayers(this.paths, this.vanilla(), {
      all,
      read,
      ...(cur && opened !== undefined ? { extra: { name: opened, records: cur.ctx.modRecords() } } : {}),
    });
    return { ...r, ...(opened !== undefined ? { opened } : {}) };
  }

  /** Merge decisions of the open mod; written into the sidecar file together with saving the mod. */
  mergeLedger(): MergeLedger {
    this.ctx();
    const cur = this.current!;
    if (this.ledgerCache?.owner !== cur) this.ledgerCache = { owner: cur, ledger: loadMergeLedger(cur.path) };
    return this.ledgerCache.ledger;
  }

  /** Merge source mod by installed mod name or path. */
  mergeSource(spec: string, levels: boolean): { source: MergeSource; path: string; levelData?: LevelDataInfo } {
    const path = resolveModPath(this.paths, spec, this.cwd);
    if (!path) throw new SessionError(`Source mod not found: ${spec}`);
    const levelData = levels ? detectLevelData(path) : undefined;
    return { source: readMergeSource(path), path, ...(levelData ? { levelData } : {}) };
  }

  /** Write the mod. Without a path — to where it was opened from. Into the game folder — only with `force`. */
  save(path: string | undefined, force: boolean): { path: string; records: number; mergeStore?: string; world?: string[]; backupError?: string } {
    if (this.live) throw new SessionError('Connected to the editor: the user saves in the window (Ctrl+S)');
    const cur = this.current;
    if (!cur) throw new SessionError('No mod is open: open_mod first');
    const target = path !== undefined ? resolve(this.cwd, path) : cur.path;
    if (target === undefined) throw new SessionError('The mod is new: give a path');
    // Never overwrite an arbitrary file with mod bytes because of a wrong path.
    if (!target.toLowerCase().endsWith('.mod')) throw new SessionError(`${target} is not a .mod file: give a path ending in .mod`);
    if (isInWorkshop(this.paths, target)) {
      throw new SessionError(`${target} is in the Steam Workshop; we never write there, even with force. To edit someone else's mod, use a copy in mods/ (kedit mods copy or the button in the editor)`);
    }
    if (!force && isInGameFolders(this.paths, target)) {
      throw new SessionError(`${target} is in the game or Workshop folder; writing there needs force: true`);
    }
    const sameTarget = cur.path !== undefined && resolve(cur.path) === resolve(target);
    const world = this.worldFiles(cur, target, sameTarget);
    const ledger = this.ledgerCache?.owner === cur ? this.ledgerCache.ledger : undefined;
    const mergeStore = ledger?.hasChanges(cur.ctx) ? serializeMergeStore(ledger.store(cur.ctx)) : undefined;
    let backupError: string | undefined;
    const file = saveModContext(cur.ctx, target, {
      dataDir: this.dataDir,
      ...(mergeStore !== undefined ? { mergeStore } : {}),
      ...(world.length ? { world } : {}),
      ...(sameTarget && cur.diskHash !== undefined ? { expectedModHash: cur.diskHash } : {}),
      onBackupError: (error) => {
        backupError = error;
      },
    });
    if (world.length > 0) this.editsCache!.edits.markSaved();
    if (mergeStore !== undefined) ledger!.commit(cur.ctx);
    if (sameTarget || cur.path === undefined) cur.diskHash = createHash('sha256').update(readFileSync(target)).digest('hex');
    cur.path ??= target;
    const mergePath = mergeStore !== undefined ? mergeStorePath(target) : undefined;
    return {
      path: target,
      records: file.records.length,
      ...(mergePath !== undefined ? { mergeStore: mergePath } : {}),
      ...(world.length ? { world: world.map((f) => f.path) } : {}),
      ...(backupError !== undefined ? { backupError } : {}),
    };
  }

  /** Level files to write in the same transaction as the mod. */
  private worldFiles(cur: OpenResult, target: string, sameTarget: boolean): { path: string; bytes: Uint8Array }[] {
    const e = this.editsCache?.owner === cur ? this.editsCache.edits : undefined;
    if (!e) return [];
    const paths = sameTarget ? e.dirtyFiles() : e.modFiles();
    const out: { path: string; bytes: Uint8Array }[] = [];
    for (const path of paths) {
      const file = e.buildFile(path);
      if (file) out.push({ path, bytes: writeDataFile(file) });
    }
    return out;
  }

  // ------------------------------------------------------------ live link with the editor

  /** Whether the open editor is connected (and what is open in it as of the last sync). */
  get editor(): LiveState | undefined {
    return this.live && !this.live.client.closed ? this.live.state : undefined;
  }

  /** Connect to the open editor via the discovery file and take its mod. */
  async connectEditor(discoveryPath = liveDiscoveryPath()): Promise<LiveState> {
    const d = readLiveDiscovery(discoveryPath);
    if (!d) throw new SessionError(`The editor is not running (no ${discoveryPath}): open Cactus`);
    this.disconnectEditor();
    const client = await LiveClient.connect(d);
    try {
      const state = await client.request<LiveState>({ method: 'state' });
      this.live = { client, state };
      await this.sync();
      return this.live.state;
    } catch (e) {
      client.close();
      this.live = undefined;
      throw e;
    }
  }

  disconnectEditor(): void {
    if (!this.live) return;
    this.live.client.close();
    this.live = undefined;
    this.current = undefined;
  }

  /**
   * Before each command: if connected to the editor and something changed in the window — take
   * a fresh mod snapshot. The connection dropped — an error, then work goes on without the editor (on vanilla).
   */
  async sync(): Promise<void> {
    const live = this.live;
    if (!live) return;
    try {
      const state = await live.client.request<LiveState>({ method: 'state' });
      live.state = state;
      if (live.synced?.session === state.session && live.synced.version === state.version && this.current) return;
      const snap = await live.client.request<LiveSnapshot>({ method: 'snapshot' });
      this.current = this.fromSnapshot(snap);
      live.state = snap;
      live.synced = { session: snap.session, version: snap.version };
    } catch (e) {
      this.live = undefined;
      this.current = undefined;
      throw new SessionError(`${e instanceof Error ? e.message : String(e)}. Continuing without the editor; connect_editor to connect again`);
    }
  }

  private fromSnapshot(snap: LiveSnapshot): OpenResult {
    const deps = snap.dependencies.map((d) => {
      let layer = this.depCache.get(d.path);
      if (!layer) this.depCache.set(d.path, (layer = { name: d.name, file: readDataFile(readFileSync(d.path)) }));
      return layer;
    });
    const po = this.po();
    const dependencyPaths = snap.dependencies.map((d) => d.path);
    const extensions = extensionsFor(this.paths, [...(snap.modPath !== undefined ? [snap.modPath] : []), ...dependencyPaths]);
    const ctx = new ModContext({
      layers: [...this.vanilla(), ...deps],
      modName: snap.modName,
      mod: readDataFile(base64ToBytes(snap.mod)),
      schema: loadGameSchema(this.paths, { extensions }),
      ...(po ? { po, ...(this.dataLocale !== undefined ? { dataLocale: this.dataLocale } : {}) } : {}),
    });
    return { ctx, ...(snap.modPath !== undefined ? { path: snap.modPath } : {}), missingDependencies: [], dependencyPaths, extensions };
  }

  /** Send edits to the editor window as an AI change set. */
  async propose(title: string, ops: EditOp[]): Promise<ProposeResult> {
    const live = this.live;
    if (!live) throw new SessionError('The editor is not connected');
    const r = await live.client.request<ProposeResult>({ method: 'propose', title, ops });
    await this.sync();
    return r;
  }

  async editorChangesets(): Promise<AiChangeset[]> {
    const live = this.live;
    if (!live) throw new SessionError('The editor is not connected');
    return live.client.request<AiChangeset[]>({ method: 'changesets' });
  }
}

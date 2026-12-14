/** Bridge for the window: only the listed `KeditApi` calls, no Node access. */
import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { LiveRequestBody, UploaderMessage } from '@kenshi-editor/core';
import { IPC, type GameLinkStatus, type KeditApi, type LiveReply, type LiveStatus } from '../shared/api.ts';

const api: KeditApi = {
  detectGames: () => ipcRenderer.invoke(IPC.detectGames),
  chooseGameDir: () => ipcRenderer.invoke(IPC.chooseGameDir),
  listMods: (game) => ipcRenderer.invoke(IPC.listMods, game),
  readModOrder: (game) => ipcRenderer.invoke(IPC.readModOrder, game),
  writeModOrder: (game, names, expected) => ipcRenderer.invoke(IPC.writeModOrder, game, names, expected),
  copyModForEditing: (game, path) => ipcRenderer.invoke(IPC.copyModForEditing, game, path),
  readMergeSource: (path) => ipcRenderer.invoke(IPC.readMergeSource, path),
  chooseModFile: (game) => ipcRenderer.invoke(IPC.chooseModFile, game),
  openProject: (req) => ipcRenderer.invoke(IPC.openProject, req),
  chooseSavePath: (defaultPath) => ipcRenderer.invoke(IPC.chooseSavePath, defaultPath),
  saveMod: (req) => ipcRenderer.invoke(IPC.saveMod, req),
  loadWorld: (req) => ipcRenderer.invoke(IPC.loadWorld, req),
  readIcon: (game, iconPath) => ipcRenderer.invoke(IPC.readIcon, game, iconPath),
  readGameAsset: (game, relPath) => ipcRenderer.invoke(IPC.readGameAsset, game, relPath),
  listWorldDump: () => ipcRenderer.invoke(IPC.listWorldDump),
  readWorldDump: (kind, x, y) => ipcRenderer.invoke(IPC.readWorldDump, kind, x, y),
  readTerrainTile: (game, level, tx, ty) => ipcRenderer.invoke(IPC.readTerrainTile, game, level, tx, ty),
  savePngFile: (defaultName, png) => ipcRenderer.invoke(IPC.savePngFile, defaultName, png),
  chooseModAsset: (kind) => ipcRenderer.invoke(IPC.chooseModAsset, kind),
  importModAsset: (req) => ipcRenderer.invoke(IPC.importModAsset, req),
  meshSkeletonNames: (game, paths) => ipcRenderer.invoke(IPC.meshSkeletonNames, game, paths),
  readTranslation: (game, locale) => ipcRenderer.invoke(IPC.readTranslation, game, locale),
  readGamedataPo: (game, locale) => ipcRenderer.invoke(IPC.readGamedataPo, game, locale),
  listGameLocales: (game) => ipcRenderer.invoke(IPC.listGameLocales, game),
  saveTextFile: (defaultName, kind, text) => ipcRenderer.invoke(IPC.saveTextFile, defaultName, kind, text),
  openTextFile: () => ipcRenderer.invoke(IPC.openTextFile),
  getSettings: () => ipcRenderer.invoke(IPC.getSettings),
  setSettings: (patch) => ipcRenderer.invoke(IPC.setSettings, patch),
  autosave: (ref, bytes) => ipcRenderer.invoke(IPC.autosave, ref, bytes),
  autosaveProject: (ref, snapshot) => ipcRenderer.invoke(IPC.autosaveProject, ref, snapshot),
  autosaveClear: (ref) => ipcRenderer.invoke(IPC.autosaveClear, ref),
  findRecovery: (ref) => ipcRenderer.invoke(IPC.findRecovery, ref),
  readAutosave: (ref) => ipcRenderer.invoke(IPC.readAutosave, ref),
  readAutosaveProject: (ref) => ipcRenderer.invoke(IPC.readAutosaveProject, ref),
  keepAutosave: (ref) => ipcRenderer.invoke(IPC.keepAutosave, ref),
  listBackups: (ref) => ipcRenderer.invoke(IPC.listBackups, ref),
  readBackup: (ref, id) => ipcRenderer.invoke(IPC.readBackup, ref, id),
  readBackupProject: (ref, id) => ipcRenderer.invoke(IPC.readBackupProject, ref, id),
  addRestorePoint: (ref, bytes) => ipcRenderer.invoke(IPC.addRestorePoint, ref, bytes),
  addRestorePointProject: (ref, snapshot) => ipcRenderer.invoke(IPC.addRestorePointProject, ref, snapshot),
  exportBackup: (ref, id) => ipcRenderer.invoke(IPC.exportBackup, ref, id),
  readIgnoreList: (ref) => ipcRenderer.invoke(IPC.readIgnoreList, ref),
  writeIgnoreList: (ref, keys) => ipcRenderer.invoke(IPC.writeIgnoreList, ref, keys),
  setDirty: (dirty, title) => {
    ipcRenderer.send(IPC.setDirty, dirty, title);
  },
  onBeforeClose: (handler) => {
    const listener = (_e: unknown, requestId: number): void => {
      void (async () => {
        try {
          await handler();
        } finally {
          ipcRenderer.send(IPC.beforeCloseDone, requestId);
        }
      })();
    };
    ipcRenderer.removeAllListeners(IPC.beforeClose);
    ipcRenderer.on(IPC.beforeClose, listener);
    return () => {
      ipcRenderer.removeListener(IPC.beforeClose, listener);
    };
  },
  beforeCloseDone: (requestId) => {
    ipcRenderer.send(IPC.beforeCloseDone, requestId);
  },
  onLiveRequest: (handler) => {
    ipcRenderer.removeAllListeners(IPC.liveRequest);
    ipcRenderer.on(IPC.liveRequest, (_e, msg: { rid: number; req: LiveRequestBody }) => {
      let reply: LiveReply;
      try {
        reply = handler(msg.req);
      } catch (err) {
        reply = { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
      ipcRenderer.send(IPC.liveResponse, { rid: msg.rid, reply });
    });
  },
  getLiveStatus: () => ipcRenderer.invoke(IPC.getLiveStatus),
  publishPrepare: (modPath) => ipcRenderer.invoke(IPC.publishPrepare, modPath),
  publishChoosePreview: () => ipcRenderer.invoke(IPC.publishChoosePreview),
  publishPreviewFromPath: (path) => ipcRenderer.invoke(IPC.publishPreviewFromPath, path),
  pathForFile: (file) => webUtils.getPathForFile(file),
  publishStart: (req) => ipcRenderer.invoke(IPC.publishStart, req),
  publishCancel: () => ipcRenderer.invoke(IPC.publishCancel),
  onPublishEvent: (cb) => {
    const listener = (_e: unknown, m: UploaderMessage): void => {
      cb(m);
    };
    ipcRenderer.on(IPC.publishEvent, listener);
    return () => {
      ipcRenderer.removeListener(IPC.publishEvent, listener);
    };
  },
  publishOpenPage: (id) => ipcRenderer.invoke(IPC.publishOpenPage, id),
  publishWebPage: (id) => ipcRenderer.invoke(IPC.publishWebPage, id),
  publishCopyLink: (id) => ipcRenderer.invoke(IPC.publishCopyLink, id),
  publishOpenAgreement: () => ipcRenderer.invoke(IPC.publishOpenAgreement),
  publishShowLog: () => ipcRenderer.invoke(IPC.publishShowLog),
  onLiveStatus: (cb) => {
    const listener = (_e: unknown, s: LiveStatus): void => {
      cb(s);
    };
    ipcRenderer.on(IPC.liveStatus, listener);
    return () => {
      ipcRenderer.removeListener(IPC.liveStatus, listener);
    };
  },
  getGameStatus: () => ipcRenderer.invoke(IPC.getGameStatus),
  onGameStatus: (cb) => {
    const listener = (_e: unknown, s: GameLinkStatus): void => {
      cb(s);
    };
    ipcRenderer.on(IPC.gameStatus, listener);
    return () => {
      ipcRenderer.removeListener(IPC.gameStatus, listener);
    };
  },
  gameRequest: (cmd, args) => ipcRenderer.invoke(IPC.gameRequest, cmd, args ?? {}),
};

contextBridge.exposeInMainWorld('kedit', api);

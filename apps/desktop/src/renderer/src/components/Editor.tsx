/**
 * Open project window: command bar, workspace of panels (dockview), status
 * bar. Navigation through records — via the shared selection (back/forward), hotkeys.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { DockviewApi } from 'dockview-react';
import { createEventDialogue, createRaceFrom, createRecordIn, type EventDialogueResult } from '@kenshi-editor/core';
import type { Lang, Settings, WorkspaceSettings } from '../../../shared/api.ts';
import { errorText, useT } from '../i18n.ts';
import { isTypingIn, shortcut } from '../keys.ts';
import { useProjectVersion, tryEdit } from '../hooks.ts';
import { MOD_CHANGES_ID, publishable, reloadProject, reloadWithDependencies, restoreProject, type Project } from '../project.ts';
import { LangSwitch } from '../App.tsx';
import { BackupsModal, SettingsModal, formatClock, formatTime } from './BackupModals.tsx';
import { DependenciesModal, ModInfoModal, NewRecordModal } from './Modals.tsx';
import { NewRaceModal } from './NewRaceModal.tsx';
import { EventDialogueModal, type EventDialoguePreset } from './EventDialogueModal.tsx';
import { PublishModal } from './PublishModal.tsx';
import { ModMenu } from './ModMenu.tsx';
import { RESCAN_EVENT } from './IssueFixer.tsx';
import { useAiChangesets, useLiveStatus } from '../live.ts';
import { SelectionService, useSelectionVersion } from '../workbench/selection.ts';
import { ValueStore, useStore } from '../workbench/store.ts';
import { findNode, initialCategory } from '../workbench/category.ts';
import type { StatusMessage, Workbench as WorkbenchValue } from '../workbench/context.ts';
import { Workbench } from '../workbench/Workbench.tsx';
import { LayoutSwitch, WindowMenu } from '../workbench/WindowMenu.tsx';
import { UndoRedoButtons, stepOf } from './History.tsx';
import { GameIndicator } from './GameLink.tsx';
import { applyPreset, isPreset, openBelow, openPanel, type PresetId } from '../workbench/layouts.ts';
import type { PanelParams } from '../workbench/registry.ts';
import { raceCompatPair } from '../workbench/race-compat-pair.ts';

export type { StatusMessage } from '../workbench/context.ts';

interface Props {
  project: Project;
  onReplace: (p: Project) => void;
  onClose: () => void;
  lang: Lang;
  onLang: (l: Lang) => void;
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
}

type ModalKind = 'deps' | 'info' | 'new' | 'race' | 'event-dialogue' | 'backups' | 'settings' | 'publish';

function blurActive(): void {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

export function Editor({ project, onReplace, onClose, lang, onLang, settings, onSettings }: Props): ReactNode {
  const t = useT();
  const version = useProjectVersion(project);
  const ctx = project.ctx;
  const selection = useMemo(() => new SelectionService(), [project]);
  const extensionCount = project.bundle.extensions?.length ?? 0;
  const category = useMemo(() => new ValueStore(initialCategory(project)), [project]);
  useSelectionVersion(selection);
  const nodeId = useStore(category);
  const [status, setStatus] = useState<StatusMessage | undefined>();
  const [modal, setModal] = useState<ModalKind | undefined>();
  const [raceSample, setRaceSample] = useState<string | undefined>();
  const [eventPreset, setEventPreset] = useState<EventDialoguePreset>({});
  const searchRef = useRef<HTMLInputElement>(null);
  const aiChangesets = useAiChangesets();
  const liveStatus = useLiveStatus();
  const aiPending = aiChangesets.filter((c) => c.status === 'pending').length;
  const apiRef = useRef<DockviewApi | undefined>(undefined);
  const [, setLayoutTick] = useState(0);
  // For panels: the same layout tick, as a store (they are outside this component's render).
  const layout = useMemo(() => new ValueStore(0), []);
  // The saved layout is read before the workspace is first shown.
  const [workspace, setWorkspace] = useState<WorkspaceSettings | undefined | null>(null);
  const [preset, setPreset] = useState<PresetId>('data');
  useEffect(() => {
    void window.kedit.getSettings().then((s) => {
      const p = s.workspace?.preset;
      if (isPreset(p)) setPreset(p);
      setWorkspace(s.workspace);
    });
  }, []);

  // Autosave the whole project on a timer and once more before the window closes.
  const autosavedVersion = useRef(-1);
  const autosaveWritten = useRef(false);
  const autosaveTask = useRef<Promise<void> | undefined>(undefined);
  const autosaveMinutes = settings.autosaveMinutes;
  const flushAutosave = useCallback(
    async (force = false): Promise<void> => {
      while (autosaveTask.current) await autosaveTask.current;
      if (!project.dirty) {
        if (autosaveWritten.current) {
          autosaveWritten.current = false;
          await window.kedit.autosaveClear(project.ref);
        }
        return;
      }
      if (!force && project.version === autosavedVersion.current) return;
      const version = project.version;
      const task = (async (): Promise<void> => {
        try {
          const snapshot = project.snapshot();
          const r = await window.kedit.autosaveProject(project.ref, snapshot);
          if (r.ok) {
            autosavedVersion.current = version;
            autosaveWritten.current = true;
            const time = formatClock(r.savedAt, lang);
            setStatus({ text: (s) => s.autosavedAt(time), kind: 'info' });
          } else {
            setStatus({ text: (s) => s.autosaveFailed(r.error), kind: 'error' });
          }
        } catch (e) {
          setStatus({ text: (s) => s.autosaveFailed(errorText(e)), kind: 'error' });
        }
      })();
      autosaveTask.current = task;
      try {
        await task;
      } finally {
        if (autosaveTask.current === task) autosaveTask.current = undefined;
      }
    },
    [project, lang],
  );

  useEffect(() => {
    autosavedVersion.current = -1;
    autosaveWritten.current = false;
    if (!(autosaveMinutes > 0)) return;
    const id = setInterval(() => void flushAutosave(), autosaveMinutes * 60_000);
    return () => {
      clearInterval(id);
    };
  }, [flushAutosave, autosaveMinutes]);

  useEffect(() => window.kedit.onBeforeClose(() => flushAutosave(true)), [flushAutosave]);

  const go = useCallback(
    (sid: string) => {
      selection.select({ kind: 'record', sid });
    },
    [selection],
  );

  const report = useCallback((err: string | undefined) => {
    if (err !== undefined) setStatus({ text: (s) => `${s.editFailed}: ${err}`, kind: 'error' });
  }, []);

  const tRef = useRef(t);
  tRef.current = t;
  const open = useCallback((panelId: string, params?: PanelParams) => {
    const api = apiRef.current;
    if (api) openPanel(api, tRef.current, panelId, params, params?.sid !== undefined ? panelId : undefined);
  }, []);

  const saveRef = useRef<(saveAs: boolean) => Promise<void>>(() => Promise.resolve());
  const wb = useMemo<WorkbenchValue>(
    () => ({
      project,
      selection,
      go,
      report,
      status: setStatus,
      open,
      hasPanel: (panelId) => apiRef.current?.panels.some((p) => p.api.component === panelId) ?? false,
      reveal: (panelId) => {
        const panels = (apiRef.current?.panels ?? []).filter((p) => p.api.component === panelId);
        if (panels.length > 0 && !panels.some((p) => p.api.isVisible)) panels[0]!.api.setActive();
      },
      panelParams: (panelId) => (apiRef.current?.panels ?? []).filter((p) => p.api.component === panelId).map((p) => (p.params ?? {}) as PanelParams),
      layout,
      newRecord: () => {
        setModal('new');
      },
      newRace: (sample) => {
        setRaceSample(sample);
        setModal('race');
      },
      newEventDialogue: (preset) => {
        setEventPreset(preset ?? {});
        setModal('event-dialogue');
      },
      save: (saveAs) => saveRef.current(saveAs),
      searchRef,
      category,
      reload: (change) =>
        reloadProject(project, change).then(onReplace, (e: unknown) => {
          const msg = errorText(e);
          setStatus({ text: () => msg, kind: 'error' });
        }),
    }),
    [project, selection, go, report, open, category, onReplace, layout],
  );

  // Records that no longer exist (creation undone) are removed from the selection.
  useEffect(() => {
    selection.prune((sid) => project.record(sid) !== undefined);
  }, [selection, project, version]);

  // A new AI edit arrived — show the panel.
  const aiSeen = useRef(0);
  useEffect(() => {
    if (aiChangesets.length > aiSeen.current) open('ai');
    aiSeen.current = aiChangesets.length;
  }, [aiChangesets.length, open]);
  const aiOpen = apiRef.current?.getPanel('ai') !== undefined;
  const toggleAi = (): void => {
    const p = apiRef.current?.getPanel('ai');
    if (p) p.api.close();
    else open('ai');
  };

  const choosePreset = (p: PresetId): void => {
    setPreset(p);
    if (apiRef.current) applyPreset(apiRef.current, p, t);
  };

  const back = (): void => {
    selection.back();
  };
  const forward = (): void => {
    selection.forward();
  };

  const undo = (): void => {
    const cs = ctx.undo();
    if (cs) setStatus({ text: (s) => `${s.undo}: ${stepOf(project, cs, lang).text}`, kind: 'info' });
  };
  const redo = (): void => {
    const cs = ctx.redo();
    if (cs) setStatus({ text: (s) => `${s.redo}: ${stepOf(project, cs, lang).text}`, kind: 'info' });
  };
  const save = async (saveAs: boolean): Promise<void> => {
    blurActive();
    const r = await project.save(saveAs);
    if (r.ok) {
      autosaveWritten.current = false;
      const warn = r.backupError;
      if (warn !== undefined) setStatus({ text: (s) => s.backupWarn(warn), kind: 'error' });
      else setStatus({ text: (s) => `${s.saved}: ${r.path}`, kind: 'info' });
    } else if (r.cancelled) setStatus({ text: (s) => s.saveCancelled, kind: 'info' });
    else if (r.workshop === true) setStatus({ text: (s) => s.saveWorkshop, kind: 'error' });
    else if (r.stale === true) setStatus({ text: (s) => s.saveStale, kind: 'error' });
    else setStatus({ text: (s) => `${s.saveFailed}: ${r.error ?? ''}`, kind: 'error' });
  };
  saveRef.current = save;
  const copyForEditing = async (): Promise<void> => {
    blurActive();
    const r = await project.copyForEditing();
    if (r.ok) setStatus({ text: (s) => `${s.copiedForEditing}: ${r.path}`, kind: 'info' });
    else if (!r.cancelled) setStatus({ text: (s) => `${s.copyFailed}: ${r.error ?? ''}`, kind: 'error' });
  };
  const restoreBackup = (snapshot: Parameters<typeof restoreProject>[1], time: number): void => {
    setModal(undefined);
    restoreProject(project, snapshot).then(
      (p) => {
        onReplace(p);
        p.bump();
        const when = formatTime(time, lang);
        setStatus({ text: (s) => s.backupRestored(when), kind: 'info' });
      },
      (e: unknown) => {
        const msg = errorText(e);
        setStatus({ text: () => msg, kind: 'error' });
      },
    );
  };
  const prov = project.provenance;

  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keyHandler.current = (e: KeyboardEvent): void => {
    const sc = shortcut(e);
    if (sc === 'ctrl+s' || sc === 'ctrl+shift+s') {
      e.preventDefault();
      void save(e.shiftKey);
    } else if (sc === 'ctrl+n') {
      e.preventDefault();
      setModal('new');
    } else if (sc === 'ctrl+f') {
      e.preventDefault();
      if (!searchRef.current) open('records');
      requestAnimationFrame(() => {
        searchRef.current?.focus();
        searchRef.current?.select();
      });
    } else if (sc === 'alt+arrowleft') back();
    else if (sc === 'alt+arrowright') forward();
    else if (!isTypingIn(e.target) && (sc === 'ctrl+shift+z' || sc === 'ctrl+y')) {
      e.preventDefault();
      redo();
    } else if (!isTypingIn(e.target) && sc === 'ctrl+z') {
      e.preventDefault();
      undo();
    }
  };
  useEffect(() => {
    const h = (e: KeyboardEvent): void => {
      keyHandler.current(e);
    };
    window.addEventListener('keydown', h);
    return () => {
      window.removeEventListener('keydown', h);
    };
  }, []);

  const node = nodeId === MOD_CHANGES_ID ? undefined : findNode(project.tree, nodeId);
  const latestRecord = selection.latest((s) => s.kind === 'record');
  const selectedSid = latestRecord?.kind === 'record' ? latestRecord.sid : undefined;
  const modCount = useMemo(() => ctx.modRecords().length, [ctx, version]);

  const applyDeps = (deps: string[]): void => {
    setModal(undefined);
    void reloadWithDependencies(project, deps).then(onReplace, (e: unknown) => {
      const msg = errorText(e);
      setStatus({ text: () => msg, kind: 'error' });
    });
  };

  return (
    <div className="editor" data-testid="editor">
      <div className="toolbar">
        <button onClick={onClose} title={t.close} data-testid="home">
          ⌂
        </button>
        <span className="sep" />
        <button data-testid="save" className={project.dirty ? 'primary' : ''} onClick={() => void save(false)} title="Ctrl+S">
          {t.save}
        </button>
        <button data-testid="save-as" onClick={() => void save(true)} title="Ctrl+Shift+S">
          {t.saveAs}
        </button>
        <span className="sep" />
        <UndoRedoButtons
          project={project}
          status={setStatus}
          onAll={() => {
            open('history');
          }}
        />
        <span className="sep" />
        <button disabled={!selection.canBack} onClick={back} title={`${t.back} (Alt+←)`}>
          ←
        </button>
        <button disabled={!selection.canForward} onClick={forward} title={`${t.forward} (Alt+→)`}>
          →
        </button>
        <span className="sep" />
        <ModMenu
          testId="create-menu"
          label={t.crMenu}
          title={t.crMenuTip}
          items={[
            {
              testId: 'create-new-record',
              label: t.crNewRecord,
              title: t.crNewRecordTip,
              onClick: () => {
                setModal('new');
              },
            },
            {
              testId: 'new-race-btn',
              label: t.nrOpen,
              title: t.nrOpenTip,
              onClick: () => {
                setRaceSample(undefined);
                setModal('race');
              },
            },
            {
              testId: 'new-event-dialogue',
              label: t.edOpen,
              title: t.edOpenTip,
              onClick: () => {
                setEventPreset(selectedSid !== undefined ? { who: selectedSid } : {});
                setModal('event-dialogue');
              },
            },
            { testId: 'new-item-soon', label: t.crNewItem, disabledHint: t.crSoon, onClick: () => undefined },
            { testId: 'new-creature', label: t.crNewCreature, title: t.creatureHint, onClick: () => { open('creature'); } },
          ]}
        />
        <ModMenu
          title={extensionCount > 0 ? t.extBadgeTip : undefined}
          badge={
            extensionCount > 0 && (
              <span className="badge tiny" data-testid="ext-badge">
                {t.extBadge(extensionCount)}
              </span>
            )
          }
          items={[
            {
              testId: 'mod-info',
              label: t.modInfo,
              title: extensionCount > 0 ? t.extBadgeTip : undefined,
              onClick: () => {
                setModal('info');
              },
            },
            {
              testId: 'deps',
              label: `${t.dependencies} (${ctx.info.dependencies.length})`,
              onClick: () => {
                setModal('deps');
              },
            },
            {
              testId: 'backups-btn',
              label: t.backups,
              title: t.backupsTip,
              onClick: () => {
                setModal('backups');
              },
            },
            {
              testId: 'publish-btn',
              label: t.publishBtn,
              title: t.publishBtnTip,
              disabledHint: publishable(project) ? undefined : t.publishBtnOff,
              onClick: () => {
                setModal('publish');
              },
            },
          ]}
        />
        <button
          data-testid="validate"
          title={t.checkBtnTip}
          onClick={() => {
            const api = apiRef.current;
            // Beside the line panel (dialogue layout), not as a tab over it.
            if (!api || !openBelow(api, t, 'diagnostics', 'line')) open('diagnostics');
            window.dispatchEvent(new Event(RESCAN_EVENT));
          }}
        >
          {t.checkBtn}
        </button>
        <span className="grow" />
        <LayoutSwitch api={apiRef.current} preset={preset} onPreset={choosePreset} />
        <WindowMenu api={apiRef.current} preset={preset} onPreset={choosePreset} onOpen={open} />
        <span className="sep" />
        <button
          data-testid="live-status"
          className={`live-btn${liveStatus.clients.length > 0 ? ' connected' : ''}${aiOpen ? ' active' : ''}`}
          title={liveStatus.clients.length > 0 ? `${t.aiConnected}: ${liveStatus.clients.map((c) => c.name).join(', ')}` : t.aiChanges}
          onClick={toggleAi}
        >
          <span className="live-dot" />
          {t.aiButton}
          {aiPending > 0 && <span className="live-badge">{aiPending}</span>}
        </button>
        <span className="mod-title" title={project.path ?? project.bundle.suggestedPath}>
          {project.dirty && <span className="dirty-dot">● </span>}
          {project.title}
        </span>
        <button
          data-testid="settings-btn"
          title={t.settings}
          onClick={() => {
            setModal('settings');
          }}
        >
          ⚙
        </button>
        <LangSwitch lang={lang} onLang={onLang} />
      </div>
      {prov?.inWorkshop === true && (
        <div className="banner warn" data-testid="workshop-banner">
          <span>{t.workshopBanner(prov.workshopId)}</span>
          <button className="small primary" onClick={() => void copyForEditing()} data-testid="copy-for-editing" title={t.copyForEditingTip}>
            {t.copyForEditing}
          </button>
        </div>
      )}
      {prov?.copyOf && (
        <div className={`banner ${prov.copyOf.changed === true ? 'warn' : 'info'}`} data-testid="copy-banner" title={prov.copyOf.source}>
          <span>{t.copyBanner(prov.copyOf.workshopId, prov.copyOf.author, prov.copyOf.copiedAt.slice(0, 10))}</span>
          {prov.copyOf.changed === true && <span data-testid="copy-origin-changed">{t.copyOriginChanged}</span>}
          {prov.copyOf.gone === true && <span className="muted">{t.copyOriginGone}</span>}
        </div>
      )}
      {project.bundle.missingDependencies.length > 0 && (
        <div className="banner error">
          {t.missingDeps}: {project.bundle.missingDependencies.join(', ')}
        </div>
      )}
      {workspace !== null && (
        <Workbench
          wb={wb}
          initial={workspace}
          preset={preset}
          onApi={(api) => {
            apiRef.current = api;
            setLayoutTick((n) => n + 1);
            layout.set(layout.get() + 1);
          }}
          onChange={() => {
            setLayoutTick((n) => n + 1);
            layout.set(layout.get() + 1);
          }}
        />
      )}
      <div className="statusbar" data-testid="statusbar">
        <span>
          {t.modRecords}: {modCount}
        </span>
        {/* Monospace only for the path: in Consolas the label's space looks doubled. */}
        {project.path !== undefined ? (
          <span className="mono muted">{project.path}</span>
        ) : (
          <span className="muted" data-testid="status-unsaved" title={t.unsavedWhereTip}>
            {t.unsavedWhere(project.bundle.suggestedPath.replace(/[^\\/]*$/, ''))}
          </span>
        )}
        <GameIndicator />
        {status && (
          <span className={`status-msg ${status.kind}`} data-testid="status-msg">
            {status.text(t)}
          </span>
        )}
      </div>
      {modal === 'deps' && (
        <DependenciesModal
          project={project}
          onApply={applyDeps}
          onClose={() => {
            setModal(undefined);
          }}
        />
      )}
      {modal === 'info' && (
        <ModInfoModal
          project={project}
          onReport={report}
          onClose={() => {
            setModal(undefined);
          }}
        />
      )}
      {modal === 'publish' && (
        <PublishModal
          project={project}
          onSave={() => save(false)}
          onReport={(text) => {
            report(text);
          }}
          onClose={() => {
            setModal(undefined);
          }}
        />
      )}
      {modal === 'backups' && (
        <BackupsModal
          project={project}
          onRestore={(bytes, item) => {
            restoreBackup(bytes, item.time);
          }}
          onStatus={(text, kind) => {
            setStatus({ text: () => text, kind });
          }}
          onClose={() => {
            setModal(undefined);
          }}
        />
      )}
      {modal === 'settings' && (
        <SettingsModal
          game={project.bundle.game}
          settings={settings}
          onChange={onSettings}
          onClose={() => {
            setModal(undefined);
          }}
        />
      )}
      {modal === 'race' && (
        <NewRaceModal
          project={project}
          defaultSample={raceSample}
          onCreate={(sample, name, compat) => {
            setModal(undefined);
            let sid: string | undefined;
            const err = tryEdit(() => {
              sid = createRaceFrom(ctx, sample, name);
            });
            report(err);
            if (sid === undefined) return;
            go(sid);
            setStatus({ text: (s) => s.nrDone(name), kind: 'info' });
            if (compat) {
              raceCompatPair.set({ race: sid, sample, stamp: Date.now() });
              open('race-compat');
            }
          }}
          onClose={() => {
            setModal(undefined);
          }}
        />
      )}
      {modal === 'event-dialogue' && (
        <EventDialogueModal
          project={project}
          preset={eventPreset}
          onCreate={(spec) => {
            let res: EventDialogueResult | undefined;
            const err = tryEdit(() => {
              res = createEventDialogue(ctx, spec);
            });
            report(err);
            if (!res) return;
            setModal(undefined);
            const made = res;
            // The «Package» panel follows the latest package selected: show the one the wizard used.
            selection.select({ kind: 'record', sid: made.pkg }, { history: false });
            go(made.dialog);
            setStatus({ text: (s) => s.edDone(project.entry(made.dialog)?.name ?? made.dialog, project.entry(made.pkg)?.name ?? made.pkg), kind: 'info' });
          }}
          onClose={() => {
            setModal(undefined);
          }}
        />
      )}
      {modal === 'new' && (
        <NewRecordModal
          project={project}
          node={node}
          selected={selectedSid}
          onCreate={(choice) => {
            setModal(undefined);
            report(
              tryEdit(() => {
                go(createRecordIn(ctx, choice));
              }),
            );
          }}
          onClose={() => {
            setModal(undefined);
          }}
        />
      )}
    </div>
  );
}

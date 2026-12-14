/**
 * Window root: language and settings, game lookup, start screen or open project.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { dataLocaleFor, LANGS, type GameInstallInfo, type Lang, type ModRef, type ProjectRequest, type ProjectSnapshot, type RecoveryInfo, type Settings } from '../../shared/api.ts';
import { errorText, LangContext, setErrorLang, STRINGS } from './i18n.ts';
import { useDismiss } from './hooks.ts';
import { openProject, openRecoveredProject, prefetchVanilla, type Project } from './project.ts';
import { setLiveProject } from './live.ts';
import { StartScreen } from './components/StartScreen.tsx';
import { Editor } from './components/Editor.tsx';
import { RecoveryModal, SettingsModal, type RecoveryChoice } from './components/BackupModals.tsx';

export function App(): ReactNode {
  const [settings, setSettings] = useState<Settings>({ lang: 'ru', recent: [], autosaveMinutes: 5, backupCount: 5 });
  const [games, setGames] = useState<GameInstallInfo[] | undefined>();
  const [game, setGame] = useState<GameInstallInfo | undefined>();
  const [folderError, setFolderError] = useState<string | undefined>();
  const [project, setProject] = useState<Project | undefined>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [recovery, setRecovery] = useState<{ req: ProjectRequest; ref: ModRef; info: RecoveryInfo } | undefined>();
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    void (async () => {
      const s = await window.kedit.getSettings();
      setSettings(s);
      const found = await window.kedit.detectGames();
      setGames(found);
      setGame(found.find((g) => g.kenshi === s.gameDir) ?? found[0]);
    })();
  }, []);

  useEffect(() => {
    setLiveProject(project);
  }, [project]);

  // While the start screen is shown — prepare vanilla in the background so «Vanilla» opens at once.
  useEffect(() => {
    if (!game || project || loading) return;
    const id = setTimeout(() => {
      void prefetchVanilla(game).catch(() => undefined);
    }, 50);
    return () => {
      clearTimeout(id);
    };
  }, [game, project, loading]);

  const dataLocale = dataLocaleFor(settings.lang, settings.dataLocale);
  const lang = useMemo(() => ({ lang: settings.lang, t: STRINGS[settings.lang], dataLocale }), [settings.lang, dataLocale]);
  setErrorLang(settings.lang);

  // The data language changed while a project is open: load the names of the new locale.
  useEffect(() => {
    if (project) void project.setDataLocale(dataLocale);
  }, [project, dataLocale]);

  const updateSettings = (patch: Partial<Settings>): void => {
    void window.kedit.setSettings(patch).then(setSettings);
  };

  const chooseGame = (g: GameInstallInfo): void => {
    setGame(g);
    setFolderError(undefined);
    updateSettings({ gameDir: g.kenshi });
  };

  const chooseFolder = (): void => {
    void window.kedit.chooseGameDir().then((r) => {
      if (r === null) return;
      if ('error' in r) {
        setFolderError(r.error);
        return;
      }
      setGames((prev) => [...(prev ?? []).filter((g) => g.kenshi !== r.kenshi), r]);
      chooseGame(r);
    });
  };

  /** Open a project; `recovered` — full autosave snapshot to restore the edits from. */
  const load = (request: ProjectRequest, recovered?: ProjectSnapshot): void => {
    setLoading(true);
    setError(undefined);
    const req: ProjectRequest = { ...request, ...(dataLocale !== undefined ? { dataLocale } : {}) };
    void (async () => {
      try {
        const p = recovered ? await openRecoveredProject(req, recovered) : await openProject(req);
        setProject(p);
        p.bump();
      } catch (e) {
        setError(errorText(e));
      } finally {
        setLoading(false);
      }
    })();
  };

  /** Before opening a mod: is there an autosave newer than the file (after a crash) — offer to restore. */
  const open = (req: ProjectRequest): void => {
    const ref: ModRef =
      req.modPath !== undefined
        ? { path: req.modPath, modName: req.modPath.split(/[\\/]/).pop() ?? req.modPath }
        : { modName: req.modName ?? 'untitled.mod' };
    setLoading(true);
    void window.kedit.findRecovery(ref).then(
      (info) => {
        if (info === null) load(req);
        else {
          setLoading(false);
          setRecovery({ req, ref, info });
        }
      },
      () => {
        load(req);
      },
    );
  };

  const chooseRecovery = (choice: RecoveryChoice): void => {
    const r = recovery;
    if (!r) return;
    setRecovery(undefined);
    void (async () => {
      try {
        if (choice === 'restore') {
          const snapshot = await window.kedit.readAutosaveProject(r.ref);
          if (snapshot !== null) {
            load(r.req, snapshot);
            return;
          }
        } else if (choice === 'as-is') await window.kedit.keepAutosave(r.ref);
        else await window.kedit.autosaveClear(r.ref);
      } catch {
        // Backup unavailable — open the mod as it is.
      }
      load(r.req);
    })();
  };

  const setLang = (l: Lang): void => {
    updateSettings({ lang: l });
  };

  let body: ReactNode;
  if (loading) body = <div className="loading" data-testid="loading">{lang.t.loadingData}</div>;
  else if (project) {
    body = (
      <Editor
        project={project}
        onReplace={setProject}
        onClose={() => {
          if (project.dirty && !window.confirm(lang.t.unsavedChanges)) return;
          const finish = (): void => {
            window.kedit.setDirty(false, 'Cactus');
            setProject(undefined);
          };
          if (!project.dirty) {
            finish();
            return;
          }
          // Keep the latest full project snapshot before discarding the open window.
          void Promise.resolve(project.snapshot())
            .then((snapshot) => window.kedit.autosaveProject(project.ref, snapshot))
            .then((r) => {
              if (!r.ok) throw new Error(r.error);
            })
            .then(() => window.kedit.keepAutosave(project.ref))
            .catch(() => undefined)
            .finally(finish);
        }}
        lang={settings.lang}
        onLang={setLang}
        settings={settings}
        onSettings={updateSettings}
      />
    );
  } else {
    body = (
      <>
        <div className="start-lang">
          <button
            data-testid="settings-btn"
            title={lang.t.settings}
            onClick={() => {
              setSettingsOpen(true);
            }}
          >
            ⚙
          </button>
          <LangSwitch lang={settings.lang} onLang={setLang} />
        </div>
        <StartScreen
          games={games}
          game={game}
          onGame={chooseGame}
          onChooseFolder={chooseFolder}
          folderError={folderError}
          onOpen={open}
          recent={settings.recent}
        />
        {error !== undefined && <p className="error start-error">{error}</p>}
      </>
    );
  }
  return (
    <LangContext.Provider value={lang}>
      {body}
      {recovery && <RecoveryModal name={recovery.ref.modName} info={recovery.info} onChoose={chooseRecovery} />}
      {settingsOpen && !project && (
        <SettingsModal
          game={game}
          settings={settings}
          onChange={updateSettings}
          onClose={() => {
            setSettingsOpen(false);
          }}
        />
      )}
    </LangContext.Provider>
  );
}

/** Language dropdown: a button with the current language, the other languages in blocks below it. */
export function LangSwitch({ lang, onLang }: { lang: Lang; onLang: (l: Lang) => void }): ReactNode {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  useDismiss(open, root, () => {
    setOpen(false);
  });
  const current = LANGS.find((l) => l.code === lang) ?? LANGS[0];
  return (
    <span className="lang-switch" data-testid="lang-switch" ref={root}>
      <button
        className="lang-current"
        data-testid="lang-current"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {current.name} <span className="lang-arrow">▾</span>
      </button>
      {open && (
        <div className="lang-menu" role="listbox" data-testid="lang-menu">
          {LANGS.map((l) => (
            <button
              key={l.code}
              role="option"
              aria-selected={l.code === lang}
              className={l.code === lang ? 'active' : ''}
              data-testid={`lang-${l.code}`}
              onClick={() => {
                onLang(l.code);
                setOpen(false);
              }}
            >
              {l.name}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

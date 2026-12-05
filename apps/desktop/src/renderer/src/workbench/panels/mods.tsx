/**
 * «Mods» panel: installed mods (the `mods/` folder and the Workshop), their place in `mods.cfg`,
 * and which of them are layered under the edited mod («context»). The list is built from
 * headers (file starts) when the panel opens; the mods themselves are read only when they are
 * added to the context — through the parsed file cache, like vanilla.
 *
 * Load order: rows of enabled mods can be dragged (or ▲▼), the «In game» check mark
 * enables/disables a mod. This is a draft; «Write mods.cfg» sends it to main, which
 * asks for confirmation (it is a game file), checks that the game is closed, and keeps a copy.
 */
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import {
  applyModsCfgChange,
  checkDependencies,
  describeOrderChange,
  isVanillaLayer,
  modIndex,
  placeMod,
  sortByDependencies,
  uiText,
  type DependencyIssue,
  type DependencySort,
  type ModPlace,
} from '@kenshi-editor/core';
import type { GameInstallInfo, ModEntry } from '../../../../shared/api.ts';
import { errorText, useLang, type Strings, useT } from '../../i18n.ts';
import { useProjectVersion } from '../../hooks.ts';
import type { Project } from '../../project.ts';
import { registerPanel } from '../registry.ts';
import { useWorkbench } from '../context.ts';

/** Mod list per game: read once, «Refresh» reads it again. */
const listCache = new Map<string, Promise<ModEntry[]>>();

export function installedMods(game: GameInstallInfo, refresh = false): Promise<ModEntry[]> {
  let p = listCache.get(game.kenshi);
  if (!p || refresh) {
    p = window.kedit.listMods(game);
    listCache.set(game.kenshi, p);
    p.catch(() => listCache.delete(game.kenshi));
  }
  return p;
}

export function useInstalledMods(game: GameInstallInfo): { mods: ModEntry[] | undefined; error: string | undefined; refresh: () => void } {
  const [mods, setMods] = useState<ModEntry[]>();
  const [error, setError] = useState<string>();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    installedMods(game, tick > 0).then(
      (m) => {
        if (alive) setMods(m);
      },
      (e: unknown) => {
        if (alive) setError(errorText(e));
      },
    );
    return () => {
      alive = false;
    };
  }, [game, tick]);
  return { mods, error, refresh: () => { setTick((n) => n + 1); } };
}

/** Mods the game loads: enabled and not shadowed by the same file from `mods/`. */
export function activeMods(mods: readonly ModEntry[]): ModEntry[] {
  return mods.filter((m) => m.enabled && !m.shadowedBy).sort((a, b) => (a.loadIndex ?? 0) - (b.loadIndex ?? 0));
}

type Role = 'self' | 'dep' | 'context' | undefined;

function roleOf(project: Project, fileName: string): Role {
  const k = fileName.toLowerCase();
  if (project.ctx.modName.toLowerCase() === k) return 'self';
  if (project.contextMods.some((n) => n.toLowerCase() === k)) return 'context';
  if (project.bundle.dependencies.some((d) => d.name.toLowerCase() === k)) return 'dep';
  return undefined;
}

export function sourceLabel(t: Strings, m: ModEntry): string {
  if (m.copyOf !== undefined) return t.modsCopyOf(m.copyOf);
  return m.source === 'workshop' ? `${t.modsWorkshop} ${m.workshopId ?? ''}`.trim() : m.source;
}

type Filter = 'all' | 'enabled' | 'context';

type OrderMsg = { text: string; error?: boolean };

/** `A.mod → B.mod → A.mod`: a dependency cycle for display. */
function cyclePath(cycle: readonly string[]): string {
  return [...cycle, cycle[0]!].join(' → ');
}

/** `mods.cfg` order: the written one (`saved`) and the edit draft (`order`). */
function useModOrder(game: GameInstallInfo): {
  saved: string[] | undefined;
  order: string[] | undefined;
  setOrder: (o: string[]) => void;
  markSaved: (o: string[]) => void;
  reread: () => void;
} {
  const [saved, setSaved] = useState<string[]>();
  const [order, setOrder] = useState<string[]>();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    window.kedit.readModOrder(game).then(
      (o) => {
        if (!alive) return;
        setSaved(o);
        setOrder(o);
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [game, tick]);
  return {
    saved,
    order,
    setOrder,
    markSaved: (o) => {
      setSaved(o);
      setOrder(o);
    },
    reread: () => { setTick((n) => n + 1); },
  };
}

function ModsPanel(): ReactNode {
  const t = useT();
  const { project, reload } = useWorkbench();
  useProjectVersion(project);
  const game = project.bundle.game;
  const { mods, error, refresh } = useInstalledMods(game);
  const { saved, order, setOrder, markSaved, reread } = useModOrder(game);
  const [orderMsg, setOrderMsg] = useState<OrderMsg>();
  const dragged = useRef<string | undefined>(undefined);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [busy, setBusy] = useState(false);
  const lang = useLang();
  const [depsShown, setDepsShown] = useState(false);
  const [sortPreview, setSortPreview] = useState<{ from: readonly string[]; sort: DependencySort }>();
  const [sortApplied, setSortApplied] = useState(false);
  const [highlight, setHighlight] = useState<string>();
  // Choice before «Apply»: file names in the context.
  const current = project.contextMods;
  const [picked, setPicked] = useState<string[]>(current);
  useEffect(() => {
    setPicked(project.contextMods);
  }, [project]);
  const pickedSet = useMemo(() => new Set(picked.map((n) => n.toLowerCase())), [picked]);
  const changed = picked.length !== current.length || current.some((n) => !pickedSet.has(n.toLowerCase()));

  const shown = useMemo(() => {
    if (!mods) return [];
    const q = query.trim().toLowerCase();
    const list = mods.filter((m) => {
      if (filter === 'enabled' && !m.enabled) return false;
      if (filter === 'context' && !pickedSet.has(m.fileName.toLowerCase()) && roleOf(project, m.fileName) !== 'dep') return false;
      return q === '' || `${m.fileName}\n${m.author ?? ''}\n${m.workshopId ?? ''}`.toLowerCase().includes(q);
    });
    // Places follow the order draft (before writing it may differ from mods.cfg).
    const rank = (m: ModEntry): number => {
      const i = order && !m.shadowedBy ? modIndex(order, m.fileName) : -1;
      return i >= 0 ? i : 100_000;
    };
    return list.sort((a, b) => rank(a) - rank(b) || a.fileName.localeCompare(b.fileName));
  }, [mods, query, filter, pickedSet, project, order]);
  const orderChanges = saved && order ? describeOrderChange(saved, order).length : 0;
  // Pure recalculation: the draft order and the installed headers, never the disk.
  const depsReport = useMemo(() => (mods && order ? checkDependencies(mods, order) : undefined), [mods, order]);
  const depsDisabled = !mods || !order || busy;
  // A preview belongs to the order it was calculated from; any manual edit makes it stale.
  const sort = sortPreview && sortPreview.from === order ? sortPreview.sort : undefined;
  const sortUnsolved = depsReport?.issues.some((i) => i.code === 'missing' || i.code === 'disabled') ?? false;

  const changeOrder = (next: string[]): void => {
    setSortPreview(undefined);
    setSortApplied(false);
    setOrder(next);
  };
  const checkDeps = (): void => {
    setDepsShown(true);
  };
  const previewSort = (): void => {
    if (!mods || !order) return;
    setDepsShown(true);
    setSortApplied(false);
    setSortPreview({ from: order, sort: sortByDependencies(mods, order) });
  };
  const applySort = (): void => {
    if (!mods || !order) return;
    const r = sortByDependencies(mods, order);
    if (r.cycles.length > 0 || r.moved.length === 0) return;
    setSortPreview(undefined);
    setSortApplied(true);
    setOrder(r.order);
  };
  const focusIssue = (issue: DependencyIssue): void => {
    setQuery(issue.mod);
    setFilter('all');
    setHighlight(issue.mod.toLowerCase());
  };

  const placeIn = (name: string, place: ModPlace): void => {
    if (order) changeOrder(placeMod(order, name, place));
  };
  const setInGame = (name: string, on: boolean): void => {
    if (order) changeOrder(applyModsCfgChange(order, on ? { op: 'enable', name } : { op: 'disable', name }));
  };
  const onDrop = (e: DragEvent, target: string): void => {
    e.preventDefault();
    const from = dragged.current;
    dragged.current = undefined;
    if (!order || from === undefined || from.toLowerCase() === target.toLowerCase()) return;
    placeIn(from, modIndex(order, from) < modIndex(order, target) ? { after: target } : { before: target });
  };
  const saveOrder = async (): Promise<void> => {
    if (!order || !saved) return;
    setBusy(true);
    setOrderMsg(undefined);
    try {
      const r = await window.kedit.writeModOrder(game, order, saved);
      if (r.ok) {
        markSaved(order);
        setOrderMsg({ text: t.modsOrderSaved(r.backup ?? '—') });
        refresh();
        // Dependencies and context mods follow mods.cfg: rebuild the layers in the new order.
        if (project.bundle.dependencies.length > 1) await reload({ contextMods: project.contextMods });
      } else if (r.stale === true) {
        setOrderMsg({ text: t.modsOrderStale, error: true });
        reread();
        refresh();
      } else if (!r.cancelled) setOrderMsg({ text: t.modsOrderError(r.error ?? '?'), error: true });
    } finally {
      setBusy(false);
    }
  };

  const toggle = (name: string, on: boolean): void => {
    setPicked((p) => (on ? [...p, name] : p.filter((n) => n.toLowerCase() !== name.toLowerCase())));
  };
  const allEnabled = (): void => {
    if (!mods) return;
    setPicked(activeMods(mods).map((m) => m.fileName).filter((n) => roleOf(project, n) !== 'self' && roleOf(project, n) !== 'dep'));
  };
  const apply = (): void => {
    setBusy(true);
    void reload({ contextMods: picked }).finally(() => { setBusy(false); });
  };

  const depCount = project.bundle.dependencies.length - current.length;
  return (
    <div className="mods-panel" data-testid="mods-panel">
      <div className="mods-panel-bar">
        <input
          type="search"
          placeholder={t.modsSearch}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setHighlight(undefined);
          }}
          data-testid="mods-panel-search"
        />
        <select value={filter} onChange={(e) => { setFilter(e.target.value as Filter); }} data-testid="mods-panel-filter">
          <option value="all">{t.modsFilterAll}</option>
          <option value="enabled">{t.modsFilterEnabled}</option>
          <option value="context">{t.modsFilterContext}</option>
        </select>
        <button className="small" onClick={allEnabled} disabled={!mods || busy} title={t.modsAllEnabledTip} data-testid="mods-all-enabled">
          {t.modsAllEnabled}
        </button>
        <button className="small" onClick={() => { setPicked([]); }} disabled={busy || picked.length === 0}>
          {t.modsClear}
        </button>
        <button className="small primary" onClick={apply} disabled={!changed || busy} data-testid="mods-apply">
          {busy ? t.loading : t.modsApply}
        </button>
        <button
          className="small"
          onClick={() => {
            refresh();
            reread();
          }}
          title={t.modsRefresh}
          disabled={busy}
        >
          ⟳
        </button>
      </div>
      <div className="muted mods-panel-note">
        {t.modsLayers(depCount, current.length)} {t.modsContextNote}
      </div>
      {orderChanges > 0 && (
        <div className="mods-panel-bar" data-testid="mods-order-bar">
          <span className="changed" data-testid="mods-order-changed">
            {t.modsOrderChanged(orderChanges)}
          </span>
          <button className="small primary" onClick={() => void saveOrder()} disabled={busy} title={t.modsOrderSaveTip} data-testid="mods-order-save">
            {t.modsOrderSave}
          </button>
          <button className="small" onClick={() => { if (saved) changeOrder(saved); }} disabled={busy} data-testid="mods-order-reset">
            {t.modsOrderReset}
          </button>
        </div>
      )}
      {orderMsg && (
        <div className={orderMsg.error ? 'error' : 'muted'} data-testid="mods-order-msg">
          {orderMsg.text}
        </div>
      )}
      <div className="deps-block" data-testid="deps-block">
        <div className="mods-panel-bar">
          <button className="small" onClick={checkDeps} disabled={depsDisabled} title={t.depsCheckTip} data-testid="deps-check">
            {t.depsCheck}
          </button>
          <button className="small" onClick={previewSort} disabled={depsDisabled} title={t.depsSortTip} data-testid="deps-sort">
            {t.depsSort}
          </button>
        </div>
        {depsShown && depsReport && (
          <div
            className={`deps-summary ${depsReport.ok ? 'ok' : depsReport.errors > 0 ? 'bad' : 'warn'}`}
            data-testid="deps-summary"
          >
            {depsReport.ok ? t.depsOk : t.depsSummary(depsReport.errors, depsReport.warnings)}
          </div>
        )}
        {depsShown && depsReport && !depsReport.ok && (
          <ul className="issues deps-list" data-testid="deps-list">
            {depsReport.issues.map((issue, i) => {
              const text = uiText(issue.message, lang);
              const severity = issue.severity === 'error' ? t.depsSeverityError : t.depsSeverityWarning;
              return (
                <li key={`${issue.code}:${issue.mod}:${issue.dependency ?? ''}:${i}`} className={issue.severity}>
                  <button
                    className="link deps-issue"
                    onClick={() => { focusIssue(issue); }}
                    title={t.depsIssueTip}
                    aria-label={`${severity}: ${text}`}
                  >
                    <span className="deps-mark" aria-hidden="true">{issue.severity === 'error' ? '✖' : '⚠'}</span>{' '}
                    {text}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {sort && (
          <div className="deps-preview" data-testid="deps-sort-preview">
            {sort.cycles.length > 0 ? (
              <>
                <div className="error">{t.depsSortCycles}</div>
                <ul className="deps-list deps-cycles">
                  {sort.cycles.map((cycle) => (
                    <li key={cycle.join('|')} className="mono">{cyclePath(cycle)}</li>
                  ))}
                </ul>
              </>
            ) : sort.moved.length === 0 ? (
              <div className="muted">{t.depsSortNoChange}</div>
            ) : (
              <>
                <div>{t.depsSortMoves(sort.moved.length)}</div>
                <ul className="deps-list deps-moves">
                  {sort.moved.map((m) => (
                    <li key={`${m.name}:${m.from}`}>{t.depsMove(m.name, m.from + 1, m.to + 1)}</li>
                  ))}
                </ul>
                <div className="muted">{t.depsSortDraftOnly}</div>
                <div>
                  <button className="small primary" onClick={applySort} title={t.depsSortApplyTip} data-testid="deps-sort-apply">
                    {t.depsSortApply}
                  </button>
                </div>
              </>
            )}
            {sortUnsolved && <div className="muted deps-sort-note">{t.depsSortSkipLine}</div>}
          </div>
        )}
        {sortApplied && orderChanges > 0 && (
          <div className="deps-applied" data-testid="deps-sort-applied">{t.depsSortApplied}</div>
        )}
      </div>
      {error !== undefined && <div className="error">{error}</div>}
      {mods === undefined && error === undefined ? (
        <div className="muted">{t.loading}</div>
      ) : (
        <div className="table-wrap">
          <table className="table" data-testid="mods-panel-table">
            <thead>
              <tr>
                <th title={t.colInContextTip}>
                  {t.colInContext}{' '}
                  <span className="help-mark" aria-label={t.colInContextHelp}>ⓘ</span>
                </th>
                <th title={t.colInGameTip}>{t.colInGame}</th>
                <th className="num" title={t.colLoadOrderTip}>
                  {t.colLoadOrder}
                </th>
                <th>{t.colMod}</th>
                <th>{t.colSource}</th>
                <th className="num">{t.colRecords}</th>
                <th>{t.colDeps}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((m) => {
                const role = roleOf(project, m.fileName);
                const fixed = role === 'self' || role === 'dep';
                const on = fixed || pickedSet.has(m.fileName.toLowerCase());
                const at = order && !m.shadowedBy ? modIndex(order, m.fileName) : -1;
                const inGame = at >= 0;
                const wasAt = saved ? modIndex(saved, m.fileName) : -1;
                const canOrder = !m.shadowedBy && !busy && order !== undefined;
                const last = (order?.length ?? 0) - 1;
                const hit = highlight === m.fileName.toLowerCase();
                return (
                  <tr
                    key={m.path}
                    className={[m.shadowedBy ? 'muted' : '', hit ? 'deps-hit' : ''].filter((s) => s !== '').join(' ') || undefined}
                    title={m.shadowedBy ? `${t.modsShadowed}: ${m.shadowedBy}` : (m.error ?? m.path)}
                    draggable={canOrder && inGame}
                    onDragStart={(e) => {
                      dragged.current = m.fileName;
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', m.fileName);
                    }}
                    onDragOver={(e) => {
                      if (canOrder && inGame && dragged.current !== undefined) e.preventDefault();
                    }}
                    onDrop={(e) => { onDrop(e, m.fileName); }}
                    data-testid={`mod-row-${m.fileName}`}
                  >
                    <td>
                      <input
                        type="checkbox"
                        checked={on}
                        disabled={fixed || busy || m.shadowedBy !== undefined || m.error !== undefined}
                        onChange={(e) => { toggle(m.fileName, e.target.checked); }}
                        data-testid={`ctx-${m.fileName}`}
                      />
                      {role === 'self' && <span className="tag">{t.modsRoleSelf}</span>}
                      {role === 'dep' && <span className="tag">{t.modsRoleDep}</span>}
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        checked={inGame}
                        disabled={!canOrder || m.error !== undefined}
                        onChange={(e) => { setInGame(m.fileName, e.target.checked); }}
                        title={t.colInGameTip}
                        data-testid={`cfg-${m.fileName}`}
                      />
                    </td>
                    <td className={`num mod-order${inGame && at !== wasAt ? ' changed' : ''}`} title={inGame ? t.modsOrderDragTip : undefined} data-testid={`order-${m.fileName}`}>
                      {inGame && (
                        <>
                          <span className="drag-handle">⠿</span>
                          <button className="icon" disabled={!canOrder || at === 0} onClick={() => { placeIn(m.fileName, { index: at - 1 }); }} title={t.modsOrderUp} data-testid={`order-up-${m.fileName}`}>
                            ▲
                          </button>
                          <button className="icon" disabled={!canOrder || at === last} onClick={() => { placeIn(m.fileName, { index: at + 1 }); }} title={t.modsOrderDown} data-testid={`order-down-${m.fileName}`}>
                            ▼
                          </button>
                          <span className="mod-order-num">{at + 1}</span>
                        </>
                      )}
                    </td>
                    <td>
                      {m.fileName}
                      {m.error !== undefined && <span className="error"> ⚠</span>}
                    </td>
                    <td>{sourceLabel(t, m)}</td>
                    <td className="num">{m.recordCount}</td>
                    <td className="muted">{(m.dependencies ?? []).filter((d) => !isVanillaLayer(d)).join(', ')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

registerPanel({
  id: 'mods', group: 'mod',
  title: (t) => t.panel_mods,
  icon: '⧉',
  component: ModsPanel,
  area: 'center',
  order: 40,
  hint: (t) => t.modsHint,
});

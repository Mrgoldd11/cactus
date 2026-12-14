import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { buildingContents, buildingSquads, squadComposition, type BuildingPlacement, type ModContext, type SquadComposition, type SquadVendor, type WorldEdits } from '@kenshi-editor/core';
import { VirtualList } from '../../components/VirtualList.tsx';
import { useProjectVersion } from '../../hooks.ts';
import { errorText, useLang } from '../../i18n.ts';
import type { WorldObject } from '../../three/world/objects.ts';
import { useWorkbench } from '../context.ts';
import { interiorRequest } from './interior.tsx';
import { explorerStrings } from './world-explorer-strings.ts';
import './world-explorer.css';

function label(ctx: ModContext, sid: string): string {
  return ctx.localizedName(sid) || ctx.name(sid) || sid;
}

function keywords(ctx: ModContext, sid?: string): string {
  return sid ? [sid, ctx.name(sid), ctx.localizedName(sid)].join(' ').toLowerCase() : '';
}

export function instanceName(ctx: ModContext, o: WorldObject): string {
  const name = o.b?.name;
  return name && name !== ctx.name(o.p.target) ? name : label(ctx, o.p.target);
}

interface Entry {
  o: WorldObject;
  title: string;
  detail: string;
  search: string;
  trader: boolean;
  residents: boolean;
}
interface Group {
  id: string;
  title: string;
  entries: Entry[];
}

/** Cache shared templates while indexing. Never expand all the town rows into DOM nodes. */
function sceneIndex(ctx: ModContext, objects: readonly WorldObject[], outside: string): Group[] {
  const groups = new Map<string, Group>();
  const squads = new Map<string, SquadComposition | undefined>();
  for (const o of objects) {
    if (o.gone) continue;
    const b = o.b;
    const id = b?.town ?? '';
    let group = groups.get(id);
    if (!group) {
      group = { id, title: id ? label(ctx, id) : outside, entries: [] };
      groups.set(id, group);
    }
    const title = instanceName(ctx, o);
    const type = label(ctx, o.p.target);
    const words = [keywords(ctx, id), keywords(ctx, o.p.target), keywords(ctx, b?.faction), b?.name, b?.interior, o.p.key];
    let trader = false;
    let residents = false;
    for (const sid of new Set([b?.squadTemplate, b?.residentsTemplate])) {
      if (!sid) continue;
      if (!squads.has(sid)) squads.set(sid, squadComposition(ctx, sid));
      const squad = squads.get(sid);
      words.push(keywords(ctx, sid));
      if (!squad) continue;
      trader ||= squad.trader;
      residents ||= squad.members.length > 0;
      for (const member of squad.members) words.push(keywords(ctx, member.sid));
    }
    const detail = [title !== type ? type : '', `${Math.round(o.pos.x)}  ${Math.round(o.pos.z)}`].filter(Boolean).join(' · ');
    group.entries.push({ o, title, detail, search: words.join(' ').toLowerCase(), trader, residents });
  }
  for (const g of groups.values()) g.entries.sort((a, b) => Number(b.trader) - Number(a.trader) || Number(b.residents) - Number(a.residents) || a.title.localeCompare(b.title));
  return [...groups.values()].sort((a, b) => Number(!a.id) - Number(!b.id) || a.title.localeCompare(b.title));
}

interface TreeProps {
  objects: readonly WorldObject[];
  selected: WorldObject | undefined;
  pick: (o: WorldObject) => void;
  close: () => void;
  empty: string;
  visible: boolean;
}

export function SceneTree({ objects, selected, pick, close, empty, visible }: TreeProps): ReactNode {
  const { project } = useWorkbench();
  const t = explorerStrings[useLang()];
  const version = useProjectVersion(project);
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState('all');
  const [toggled, setToggled] = useState(new Set<string>());
  const groups = useMemo(() => sceneIndex(project.ctx, objects, t.other), [project, version, objects, t]);
  const rows = useMemo(() => {
    const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const result: (Entry | { group: Group; expanded: boolean; count: number })[] = [];
    for (const group of groups) {
      const matches = group.entries.filter((e) => {
        if (mode === 'trade' && !e.trader || mode === 'homes' && !e.residents || mode === 'layouts' && !e.o.b?.interior) return false;
        return words.every((word) => e.search.includes(word));
      });
      if (!matches.length) continue;
      const expanded = (words.length > 0 || mode !== 'all' || !!selected && (selected.b?.town ?? '') === group.id) !== toggled.has(group.id);
      result.push({ group, expanded, count: matches.length });
      if (expanded) result.push(...matches);
    }
    return result;
  }, [groups, query, mode, toggled, selected]);
  const index = rows.findIndex((r) => 'o' in r && r.o === selected);
  return (
    <div className="wx-tree" hidden={!visible} data-testid="scene-tree">
      <div className="wx-line">
        <b>{t.tree}</b>
        {selected && <button className="small" onClick={close}>← {t.back}</button>}
        {!selected && <button className="small" aria-label={t.close} onClick={close}>×</button>}
      </div>
      <input type="search" data-testid="scene-filter" placeholder={t.filter} value={query} onChange={(e) => { setQuery(e.target.value); setToggled(new Set()); }} />
      <div className="wx-filters">
        {(['all', 'trade', 'homes', 'layouts'] as const).map((m) =>
          <button key={m} className="small" data-testid={'scene-' + m} aria-pressed={mode === m} onClick={() => { setMode(m); setToggled(new Set()); }}>{t[m]}</button>)}
      </div>
      {!rows.length && <span className="muted">{empty}</span>}
      <VirtualList items={rows} rowHeight={42} scrollToIndex={visible ? Math.max(0, index) : -1} renderRow={(row) => {
        if ('group' in row) {
          const { group, expanded } = row;
          return <button className="wx-group" aria-expanded={expanded} onClick={() => {
            const next = new Set(toggled);
            if (!next.delete(group.id)) next.add(group.id);
            setToggled(next);
          }}><span>{expanded ? '▾' : '▸'} {group.title}</span><small>{row.count}</small></button>;
        }
        return <button className="wx-entry" data-testid="scene-object" data-key={row.o.p.key} aria-pressed={row.o === selected} title={row.title + ' · ' + row.detail} onClick={() => { pick(row.o); }}>
          <span>{row.title}<small>{row.detail}</small></span>
          {row.trader && <em>{t.vendor}</em>}
        </button>;
      }} />
    </div>
  );
}

function RecordLink({ sid }: { sid: string }): ReactNode {
  const { project: { ctx }, go } = useWorkbench();
  if (!ctx.headline(sid)) return <span className="error">{sid}</span>;
  return <button className="link" title={[ctx.name(sid), sid].join('\n')} onClick={() => { go(sid); }}>{label(ctx, sid)}</button>;
}

function Stocks({ vendors, empty }: { vendors: SquadVendor[]; empty: string }): ReactNode {
  const { project: { ctx } } = useWorkbench();
  const t = explorerStrings[useLang()];
  const [filter, setFilter] = useState('');
  const q = filter.toLowerCase().trim();
  const lists = vendors.map((v, i) => {
    const match = keywords(ctx, v.sid).includes(q);
    const categories = [...(ctx.get(v.sid)?.refs ?? [])].map(([key, refs]) => ({
      key, items: refs.filter((r) => match || keywords(ctx, r.target).includes(q)),
    })).filter((g) => g.items.length);
    if (!match && !categories.length) return null;
    return <details key={`${i}:${v.sid}`} open={!!q} className="wx-stock">
      <summary>{label(ctx, v.sid)} <small>· {v.percent}%</small></summary>
      <RecordLink sid={v.sid} />
      {categories.map(({ key, items }) => <div key={key}>
        <div className="muted">{Object.hasOwn(t.categories, key) ? t.categories[key as keyof typeof t.categories] : key} ({items.length})</div>
        <div className="wx-links">{items.map((r, j) => <RecordLink key={j} sid={r.target} />)}</div>
      </div>)}
    </details>;
  });
  return <details className="wx-section" data-testid="world-goods">
    <summary>{t.goods} <small>{vendors.length}</small></summary>
    <div className="wx-note">{t.hint}</div>
    <input type="search" value={filter} placeholder={t.search} onChange={(e) => { setFilter(e.target.value); }} />
    {lists.some(Boolean) ? lists : <span className="muted">{empty}</span>}
  </details>;
}

function Inventory({ title, items, building }: { title: string; items: Map<string, string[]>; building: BuildingPlacement }): ReactNode {
  const { go, open } = useWorkbench();
  const t = explorerStrings[useLang()];
  if (!items.size) return null;
  return <details className="wx-stock">
    <summary>{title} <small>· {[...items.values()].reduce((a, keys) => a + keys.length, 0)}</small></summary>
    {[...items].map(([sid, keys]) => <div key={sid} className="wx-member">
      <RecordLink sid={sid} /><small>×{keys.length}</small>
      <span className="wx-locations">{keys.map((key, i) => <button key={key} className="small" title={t.locate + ' · ' + key} data-testid="world-locate" data-key={key} onClick={() => {
        if (!building.interior) return;
        interiorRequest.set({ building: building.target, layout: building.interior, key });
        go(building.target);
        open('interior');
      }}>⌖{keys.length > 1 ? i + 1 : ''}</button>)}</span>
    </div>)}
  </details>;
}

export function BuildingInfo({ building, empty, inside }: { building: BuildingPlacement; empty: string; inside: boolean }): ReactNode {
  const { project, open } = useWorkbench();
  const version = useProjectVersion(project);
  const t = explorerStrings[useLang()];
  const [edits, setEdits] = useState<WorldEdits>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!inside) return;
    let live = true;
    project.interiorEdits().then((ed) => { if (live) setEdits(ed); }, (e: unknown) => { if (live) setError(errorText(e)); });
    return () => { live = false; };
  }, [inside, project]);
  const squads = useMemo(() => buildingSquads(project.ctx, building), [project, building, version]);
  const contents = useMemo(() => buildingContents(project.ctx, building, edits), [project, version, building, edits]);
  const layout = contents.layout;
  const tags = [layout?.bar && t.bar, layout?.shop && t.shop, layout?.recruitment && t.recruits, layout?.flophouse && t.beds].filter(Boolean);
  return <>
    {squads.map((squad) => <div key={squad.sid}>
      <section className="wx-section" data-testid="world-squad">
        <div className="wx-line"><b>{t.people}</b>{squad.trader && <em>{t.vendor}</em>}</div>
        <div className="wx-note"><RecordLink sid={squad.sid} />{squad.faction && squad.faction.sid !== building.faction && <> · <RecordLink sid={squad.faction.sid} /></>}</div>
        {[...squad.members, ...squad.squads].map((m, i) => <div key={i} className="wx-member">
          <RecordLink sid={m.sid} />
          <small>{m.field === 'leader' ? t.leader : m.chance !== undefined ? t.choice : m.max > 0 ? `×${m.min}${m.max > m.min ? `–${m.max}` : ''}` : ''}</small>
          {m.type === 'CHARACTER' && <button className="small" data-testid="world-talk" onClick={() => { open('player', { sid: m.sid }); }}>▶ {t.talk}</button>}
        </div>)}
        {!squad.members.length && !squad.squads.length && <span className="muted">{empty}</span>}
      </section>
      {!!squad.vendors.length && <Stocks vendors={squad.vendors} empty={empty} />}
    </div>)}
    {inside && <section className="wx-section" data-testid="world-contents">
      <div className="wx-line"><b>{t.contents}</b><span>{building.interior ?? ''}</span></div>
      {error ? <div className="error">{error}</div> : !edits ? '…' : layout ? <>
        {!!tags.length && <em>{tags.join(' · ')}</em>}
        <Inventory title={t.furniture} items={contents.furniture} building={building} />
        <Inventory title={t.items} items={contents.itemPoints} building={building} />
        {!layout.objects && <span className="muted">{empty}</span>}
      </> : <div className="wx-note">{building.interior ? t.missing : `${t.automatic} · ${contents.alternatives}`}</div>}
    </section>}
    {!!contents.products.size && <details className="wx-section"><summary>{t.products}</summary>
      {[...contents.products].map(([sid, products]) => <div key={sid}>
        <RecordLink sid={sid} />
        <div className="wx-links">{products.map((p) => <RecordLink key={p} sid={p} />)}</div>
      </div>)}
    </details>}
  </>;
}

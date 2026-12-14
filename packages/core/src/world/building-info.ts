import type { ModContext } from '../model/context.ts';
import { CRAFT_FIELDS, squadComposition, type SquadComposition } from '../model/graphs.ts';
import type { BuildingPlacement } from './world.ts';
import { interiorLayouts, layoutOfBuilding, layoutObjects, type InteriorLayout } from './interior.ts';
import type { WorldEdits } from './edit.ts';

/** Explicit templates on this instance only. A town's residents need not live in this building. */
export function buildingSquads(ctx: ModContext, b: BuildingPlacement): SquadComposition[] {
  const squads: SquadComposition[] = [];
  for (const sid of new Set([b.squadTemplate, b.residentsTemplate])) {
    const squad = sid && squadComposition(ctx, sid);
    if (squad) squads.push(squad);
  }
  return squads;
}

export interface BuildingContents {
  layout?: InteriorLayout;
  alternatives: number;
  furniture: Map<string, string[]>;
  itemPoints: Map<string, string[]>;
  products: Map<string, string[]>;
}

/** Exact named layout only. Never report the first available layout as the actual one. */
export function buildingContents(ctx: ModContext, b: BuildingPlacement, edits?: WorldEdits): BuildingContents {
  const layout = edits && layoutOfBuilding(edits, b);
  const alternatives = edits && !b.interior ? interiorLayouts(edits, b.target).filter((l) => !l.exterior).length : 0;
  const out: BuildingContents = { alternatives, furniture: new Map(), itemPoints: new Map(), products: new Map() };
  if (layout) {
    out.layout = layout;
    for (const obj of layoutObjects(edits, ctx, layout.sid)) {
      const bucket = obj.kind === 'items' ? out.itemPoints : out.furniture;
      const sid = obj.items || obj.target;
      const keys = bucket.get(sid) ?? [];
      keys.push(obj.key);
      bucket.set(sid, keys);
    }
  }
  for (const sid of new Set([b.target, ...out.furniture.keys()])) {
    const products = new Set<string>();
    for (const ref of ctx.get(sid)?.refs.get('functionality') ?? []) {
      const func = ctx.get(ref.target);
      for (const key of CRAFT_FIELDS) {
        for (const product of func?.refs.get(key) ?? []) products.add(product.target);
      }
    }
    if (products.size) out.products.set(sid, [...products]);
  }
  return out;
}

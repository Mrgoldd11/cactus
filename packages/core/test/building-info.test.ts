import { describe, expect, it } from 'vitest';
import {
  buildingContents, buildingSquads, emptyRecord, encodeText, FileType, INTERIORS, itemTypeId,
  ModContext, WorldEdits, type BuildingPlacement, type DataFile, type GameRecord,
} from '../src/index.ts';

const record = (type: string, id: string): GameRecord => emptyRecord(itemTypeId(type)!, id, encodeText(id));
const file = (...records: GameRecord[]): DataFile => ({ fileType: FileType.Data, records, lastId: 1, tail: new Uint8Array() });
const house: BuildingPlacement = {
  key: 'first', file: 'zone.32.32.zone', holder: '0-buildinglist', holderType: 'INSTANCE_COLLECTION', target: 'house',
  position: [1, 0, 1], rotation: [1, 0, 0, 0], layer: 'base', states: ['state'], town: 'town',
};
const ref = (target: string) => ({ target, v0: 1, v1: 0, v2: 0 });

function fixture() {
  const town = record('TOWN', 'town');
  town.refs.set('residents', [ref('crew')]);
  const squad = record('SQUAD_TEMPLATE', 'crew');
  squad.refs.set('squad', [ref('resident')]);
  const bench = record('BUILDING', 'bench');
  bench.refs.set('functionality', [ref('work')]);
  const work = record('BUILDING_FUNCTIONALITY', 'work');
  work.refs.set('produces', [ref('bread')]);
  const layout = record('INSTANCE_COLLECTION', 'house-Shop');
  layout.name = encodeText('Shop');
  layout.strings.set('associated building', encodeText('house'));
  for (const key of ['a', 'b']) layout.instances.set(key, { target: 'bench', position: [0, 0, 0], rotation: [1, 0, 0, 0], states: [] });
  const ctx = new ModContext({ layers: [{ name: 'base', file: file(town, squad, record('CHARACTER', 'resident'), bench, work) }], modName: 'edit.mod' });
  const edits = new WorldEdits([{ layer: 'base', path: INTERIORS, file: file(layout) }], 'edit.mod');
  return { ctx, edits };
}

describe('world building details', () => {
  it('uses explicit squads once, without assigning town residents to every house', () => {
    const { ctx } = fixture();
    expect(buildingSquads(ctx, house)).toEqual([]);
    const squads = buildingSquads(ctx, { ...house, squadTemplate: 'crew', residentsTemplate: 'crew' });
    expect(squads).toHaveLength(1);
    expect(squads[0]?.members[0]?.sid).toBe('resident');
  });

  it('keeps individual keys, production and undo in sync, and never guesses a layout', () => {
    const { ctx, edits } = fixture();
    const shop = { ...house, interior: 'shop' };
    const read = () => buildingContents(ctx, shop, edits);
    expect(buildingContents(ctx, house, edits).alternatives).toBe(1);
    expect(buildingContents(ctx, house, edits).furniture.size).toBe(0);
    expect(buildingContents(ctx, { ...house, interior: 'unknown' }, edits).layout).toBeUndefined();
    expect(read().furniture.get('bench')).toEqual(['a', 'b']);
    expect(read().products.get('bench')).toEqual(['bread']);
    edits.remove(INTERIORS, 'house-Shop', 'a');
    expect(read().furniture.get('bench')).toEqual(['b']);
    edits.undo();
    expect(read().furniture.get('bench')).toEqual(['a', 'b']);
  });

  it('distinguishes placement and state changes from edits to neighbours and other zones', () => {
    const holder = record('INSTANCE_COLLECTION', house.holder);
    holder.instances.set(house.key, { target: house.target, position: house.position, rotation: house.rotation, states: [encodeText('state')] });
    const neighbour = record('INSTANCE_COLLECTION', house.holder);
    neighbour.instances.set('second', holder.instances.get(house.key)!);
    const state = record('GAMESTATE_BUILDING', 'state');
    const edits = new WorldEdits([
      { layer: 'base', path: house.file, file: file(holder) },
      { layer: 'other', path: house.file, file: file(neighbour) },
      { layer: 'different', path: 'zone.31.32.zone', file: file(state) },
      { layer: 'owner', path: house.file, file: file(state) },
    ], 'edit.mod');
    const read = () => edits.instanceLayers(house.file, house.holder, house.key, house.states);
    expect(read()).toEqual(['base', 'owner']);
    edits.move(house.file, house.holder, house.key, [10, 0, 10], house.rotation);
    expect(read()).toEqual(['base', 'owner', 'edit.mod']);
    edits.undo();
    expect(read()).toEqual(['base', 'owner']);
  });
});

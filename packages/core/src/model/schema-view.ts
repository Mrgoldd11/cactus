/**
 * Game schema as text — for the CLI (`kedit schema`) and MCP resources: list of types, fields of a type
 * with kind, default value and description from fcs.def, enum values.
 */
import type { FieldDef } from '../schema/fcs-def.ts';
import { itemTypeId } from '../format/item-types.ts';
import type { GameSchema, SchemaWarning, TypeSchema } from '../schema/game-schema.ts';

export interface TypeSummary {
  name: string;
  fields: number;
  references: number;
  inferred: boolean;
  /** Schema extension that introduced the type; absent for the game's own types. */
  extension?: string;
  /** Fields that schema extensions added to a type they did not introduce. */
  extensionFields: number;
}

/** Record types in alphabetical order. */
export function listTypes(schema: GameSchema): TypeSummary[] {
  return [...schema.types.values()]
    .map((t) => ({
      name: t.name,
      fields: t.fields.size,
      references: [...t.fields.values()].filter((f) => f.kind === 'reference').length,
      inferred: t.inferred === true,
      ...(t.extension !== undefined ? { extension: t.extension } : {}),
      extensionFields: [...t.fields.values()].filter((f) => f.extension !== undefined && f.extension !== t.extension).length,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The mark of a schema extension in schema listings: ` [extension NAME]`. */
/** Words of the schema texts in one interface language. */
interface SchemaWords {
  fromData: string;
  inferred: string;
  fields: string;
  owned: string;
  condition: (field: string, dependsOn: string, op: string, values: string) => string;
  builtIn: (name: string, users: string) => string;
  shared: string;
  values: string;
}

const SCHEMA_WORDS: Record<string, SchemaWords> = {
  en: {
    fromData: 'from data',
    inferred: ' (inferred from data)',
    fields: 'fields',
    owned: 'owned by records:',
    condition: (f, d, op, v) => `condition: ${f} is visible if ${d} ${op} ${v}`,
    builtIn: (n, u) => `${n}: built into the game, no values in fcs_enums.def; used by ${u}`,
    shared: ' (shared)',
    values: 'values',
  },
  ru: {
    fromData: 'из данных',
    inferred: ' (выведен из данных)',
    fields: 'полей',
    owned: 'принадлежат записи:',
    condition: (f, d, op, v) => `условие: ${f} видно, если ${d} ${op} ${v}`,
    builtIn: (n, u) => `${n}: встроено в игру, значений в fcs_enums.def нет; используют ${u}`,
    shared: ' (общий)',
    values: 'значений',
  },
  zh: {
    fromData: '来自数据',
    inferred: '（由数据推断）',
    fields: '字段',
    owned: '所属记录：',
    condition: (f, d, op, v) => `条件：当 ${d} ${op} ${v} 时显示 ${f}`,
    builtIn: (n, u) => `${n}：游戏内置，fcs_enums.def 中没有取值；使用者 ${u}`,
    shared: '（共享）',
    values: '取值',
  },
  es: {
    fromData: 'de los datos',
    inferred: ' (inferido de los datos)',
    fields: 'campos',
    owned: 'pertenecen a registros:',
    condition: (f, d, op, v) => `condición: ${f} se ve si ${d} ${op} ${v}`,
    builtIn: (n, u) => `${n}: integrado en el juego, sin valores en fcs_enums.def; lo usan ${u}`,
    shared: ' (compartido)',
    values: 'valores',
  },
};
const schemaWords = (lang: string): SchemaWords => SCHEMA_WORDS[lang] ?? SCHEMA_WORDS.en!;

function extensionMark(name: string): string {
  return ` [extension ${name}]`;
}

/** Where a type of the type list comes from; empty for a type the extensions did not touch. */
export function typeOriginNote(t: TypeSummary): string {
  if (t.extension !== undefined) return extensionMark(t.extension);
  return t.extensionFields > 0 ? ` [${String(t.extensionFields)} from extensions]` : '';
}

function formatDefault(f: FieldDef): string {
  if (f.default === undefined) return '';
  if (f.kind === 'color' && typeof f.default === 'number') return ` = #${(f.default >>> 0).toString(16).padStart(6, '0')}`;
  return ` = ${typeof f.default === 'string' && f.kind !== 'enum' ? JSON.stringify(f.default) : String(f.default)}`;
}

/**
 * A field on one line: `name: kind [details] = default — description`.
 * A field added by a schema extension is flagged `extension NAME`, unless that extension is
 * `typeExtension`, the one that introduced the whole type.
 */
export function formatFieldDef(f: FieldDef, typeExtension?: string, lang = 'en'): string {
  let kind: string = f.kind;
  if (f.kind === 'enum' && f.enumName) kind = `enum ${f.enumName}`;
  else if (f.kind === 'reference') kind = `ref → ${f.targetType ?? '?'}${f.refDefaults ? ` (${f.refDefaults.join(', ')})` : ''}`;
  else if (f.kind === 'instance') kind = `instance → ${f.targetType ?? '?'}`;
  else if (f.kind === 'file' && f.fileFilter) kind = `file ${f.fileFilter}`;
  const flags = [
    f.looped && 'looped',
    f.multiline && 'multiline',
    f.bitset && 'bitset',
    f.inferred && schemaWords(lang).fromData,
    f.extension !== undefined && f.extension !== typeExtension && `extension ${f.extension}`,
  ].filter(Boolean);
  const desc = f.description ? ` — ${f.description.replace(/\s*\n\s*/g, ' ')}` : '';
  return `${f.name}: ${kind}${formatDefault(f)}${flags.length ? ` [${flags.join(', ')}]` : ''}${desc}`;
}

/** Type description: fields by group (fcs.def categories), then visibility conditions. */
export function formatTypeSchema(type: TypeSchema, lang = 'en'): string[] {
  const w = schemaWords(lang);
  const origin = type.extension !== undefined ? extensionMark(type.extension) : '';
  const out = [`[${type.name}]${type.inferred ? w.inferred : ''} — ${w.fields} ${type.fields.size}${origin}`];
  const groups = new Map<string, FieldDef[]>();
  for (const f of type.fields.values()) {
    const g = f.category ?? '';
    let list = groups.get(g);
    if (!list) groups.set(g, (list = []));
    list.push(f);
  }
  for (const [g, list] of groups) {
    if (g) out.push(`${g}:`);
    for (const f of list) out.push(`  ${formatFieldDef(f, type.extension, lang)}`);
  }
  if (type.owned.length) out.push(`${w.owned} ${type.owned.join(', ')}`);
  for (const c of type.conditions) out.push(w.condition(c.field, c.dependsOn, c.negate ? '≠' : '=', c.values.join(' | ')));
  return out;
}

/** Enum values: `NAME = value — description`. */
export function formatEnum(schema: GameSchema, name: string, lang = 'en'): string[] | undefined {
  const w = schemaWords(lang);
  const e = schema.enums.get(name);
  if (!e) {
    const users = schema.externalEnums.get(name);
    return users ? [w.builtIn(name, users.join(', '))] : undefined;
  }
  const out = [`${e.name}${e.shared ? w.shared : ''} — ${w.values} ${e.values.length}${e.extension !== undefined ? extensionMark(e.extension) : ''}`];
  let group: string | undefined;
  for (const v of e.values) {
    if (v.group !== undefined && v.group !== group) {
      group = v.group;
      out.push(`${group}:`);
    }
    const origin = v.extension !== undefined && v.extension !== e.extension ? extensionMark(v.extension) : '';
    out.push(`  ${v.name} = ${v.value}${origin}${v.description ? ` — ${v.description}` : ''}`);
  }
  return out;
}

/** Case-insensitive type lookup. */
export function findTypeSchema(schema: GameSchema, name: string): TypeSchema | undefined {
  return schema.types.get(name) ?? [...schema.types.values()].find((t) => t.name.toLowerCase() === name.toLowerCase());
}

/** What one schema extension (FCS Extended files of a mod) adds to the schema. */
export interface ExtensionSummary {
  name: string;
  /** Record types the extension introduced; `id` is absent when the type got no number. */
  types: { name: string; id?: number }[];
  /** Fields added to types the extension did not introduce, as `TYPE.field`. */
  fields: string[];
  /** Enums the extension created. */
  enums: string[];
  /** Values appended to enums the extension did not create, as `Enum.VALUE`. */
  enumValues: string[];
  /** Warnings about the files of the extension. */
  warnings: SchemaWarning[];
}

/** The schema extensions applied to the schema, in load order, with what each one adds. */
export function summarizeExtensions(schema: GameSchema): ExtensionSummary[] {
  const byName = new Map<string, ExtensionSummary>();
  const of = (name: string): ExtensionSummary => {
    let s = byName.get(name);
    if (!s) byName.set(name, (s = { name, types: [], fields: [], enums: [], enumValues: [], warnings: [] }));
    return s;
  };
  for (const name of schema.extensions ?? []) of(name);
  for (const t of schema.types.values()) {
    if (t.extension !== undefined) {
      const id = itemTypeId(t.name, schema.itemTypes);
      of(t.extension).types.push({ name: t.name, ...(id !== undefined ? { id } : {}) });
    }
    for (const f of t.fields.values()) {
      if (f.extension !== undefined && f.extension !== t.extension) of(f.extension).fields.push(`${t.name}.${f.name}`);
    }
  }
  for (const e of schema.enums.values()) {
    if (e.extension !== undefined) of(e.extension).enums.push(e.name);
    for (const v of e.values) {
      if (v.extension !== undefined && v.extension !== e.extension) of(v.extension).enumValues.push(`${e.name}.${v.name}`);
    }
  }
  for (const w of schema.warnings) if (w.extension !== undefined) of(w.extension).warnings.push(w);
  return [...byName.values()];
}

/** Names of a list, cut after `max` with the number of the rest. */
function shortList(items: readonly string[], max: number): string {
  return items.length <= max ? items.join(', ') : `${items.slice(0, max).join(', ')}, +${String(items.length - max)} more`;
}

/** One line about a schema extension: `schema extension NAME: types …; fields …; warnings N`. */
export function formatExtensionSummary(s: ExtensionSummary, max = 6): string {
  const parts: string[] = [];
  if (s.types.length) parts.push(`types ${shortList(s.types.map((t) => (t.id !== undefined ? `${t.name}=${String(t.id)}` : `${t.name} (no number)`)), max)}`);
  if (s.fields.length) parts.push(`fields ${shortList(s.fields, max)}`);
  if (s.enums.length) parts.push(`enums ${shortList(s.enums, max)}`);
  if (s.enumValues.length) parts.push(`enum values ${shortList(s.enumValues, max)}`);
  if (parts.length === 0) parts.push('adds nothing');
  if (s.warnings.length) parts.push(`warnings ${String(s.warnings.length)}`);
  return `schema extension ${s.name}: ${parts.join('; ')}`;
}

/** Everything a schema extension adds, in full, then its warnings with file and line. */
export function formatExtensionDetail(s: ExtensionSummary): string[] {
  const out = [formatExtensionSummary(s, Infinity)];
  for (const w of s.warnings) out.push(`warning: ${w.source}:${String(w.line)}: ${w.message}`);
  return out;
}

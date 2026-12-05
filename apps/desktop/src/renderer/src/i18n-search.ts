/** Record list search syntax strings (merged into the shared dictionary `i18n.ts`). */
export const searchEn = {
  searchHelpTip: 'Search syntax',
  searchHelpTitle: 'Search: words and conditions',
  searchHelpIntro: 'Plain words look in the name, the translation and the id. Conditions are separated by ;',
  searchHelpOps: '= equal, != not equal, > < >= <= numbers, : contains, !: does not contain, ? regular expression, key? — the field is set',
  searchHelpKeywords: 'type — record type, state — new / changed / deleted / base / mod, ref — a referenced record (ref>0 — how many records reference this one)',
  searchHelpPath: 'list.field — through references: some record in the list matches. "type" in quotes — a field named type, not the keyword.',
  searchHelpExamples: 'Examples (click to try):',
  searchHelpEx: [
    ['bandit; type=CHARACTER', 'characters with “bandit” in the name'],
    ['type=WEAPON; blunt damage multiplier>=0.5', 'heavy weapons: the game weighs a weapon as 40 kg × blunt multiplier, weight kg is only the minimum'],
    ['state=mod', 'everything the mod adds or changes'],
    ['name?^hive soldier', 'names by regular expression'],
    ['ref=Katana', 'records that reference the Katana'],
    ['type=SQUAD_TEMPLATE; vendors.weapons:katana', 'shops and squads whose trade lists name the katana directly (two levels of references; shops are squads)'],
  ] as readonly (readonly [string, string])[],
  searchBadCondition: (err: string): string => `Condition ignored: ${err}`,
  searchUnknownKeys: (keys: string): string => `No such field in any type: ${keys} — this condition matches nothing`,
};

export type SearchStrings = typeof searchEn;

export const searchRu: SearchStrings = {
  searchHelpTip: 'Синтаксис поиска',
  searchHelpTitle: 'Поиск: слова и условия',
  searchHelpIntro: 'Обычные слова ищутся в имени, переводе и id. Условия разделяются знаком ;',
  searchHelpOps: '= равно, != не равно, > < >= <= числа, : содержит, !: не содержит, ? регулярное выражение, поле? — поле задано',
  searchHelpKeywords: 'type — тип записи, state — new / changed / deleted / base / mod, ref — запись, на которую ссылаются (ref>0 — сколько записей ссылаются на эту)',
  searchHelpPath: 'список.поле — через ссылки: подходит хотя бы одна запись списка. "type" в кавычках — поле с именем type, а не ключевое слово.',
  searchHelpExamples: 'Примеры (нажмите, чтобы попробовать):',
  searchHelpEx: [
    ['bandit; type=CHARACTER', 'персонажи со словом «bandit» в имени'],
    ['type=WEAPON; blunt damage multiplier>=0.5', 'тяжёлое оружие: игра считает вес как 40 кг × множитель дробящего урона, weight kg — только минимум'],
    ['state=mod', 'всё, что мод добавляет или меняет'],
    ['name?^hive soldier', 'имена по регулярному выражению'],
    ['ref=Katana', 'записи, которые ссылаются на Катану'],
    ['type=SQUAD_TEMPLATE; vendors.weapons:katana', 'магазины и отряды, в чьих списках товаров прямо указана катана (две ступени ссылок; магазин — это отряд)'],
  ],
  searchBadCondition: (err: string): string => `Условие пропущено: ${err}`,
  searchUnknownKeys: (keys: string): string => `Такого поля нет ни в одном типе: ${keys} — это условие ничего не найдёт`,
};

export const searchZh: SearchStrings = {
  searchHelpTip: '搜索语法',
  searchHelpTitle: '搜索：词语与条件',
  searchHelpIntro: '普通词语在名称、译名和 ID 中查找。条件之间用 ; 分隔',
  searchHelpOps: '= 等于，!= 不等于，> < >= <= 数字，: 包含，!: 不包含，? 正则表达式，字段? — 字段已设置',
  searchHelpKeywords: 'type — 记录类型，state — new / changed / deleted / base / mod，ref — 被引用的记录（ref>0 — 有多少记录引用此记录）',
  searchHelpPath: '列表.字段 — 通过引用：列表中至少一条记录符合。加引号的 "type" — 名为 type 的字段，而不是关键字。',
  searchHelpExamples: '示例（点击试用）：',
  searchHelpEx: [
    ['bandit; type=CHARACTER', '名称含 “bandit” 的角色'],
    ['type=WEAPON; blunt damage multiplier>=0.5', '重型武器：游戏按 40 千克 × 钝击伤害倍率计算重量，weight kg 只是下限'],
    ['state=mod', '模组新增或修改的全部内容'],
    ['name?^hive soldier', '按正则表达式匹配名称'],
    ['ref=Katana', '引用武士刀（Katana）的记录'],
    ['type=SQUAD_TEMPLATE; vendors.weapons:katana', '商品清单中直接列出武士刀的商店和小队（两层引用；商店即小队）'],
  ],
  searchBadCondition: (err: string): string => `已忽略条件：${err}`,
  searchUnknownKeys: (keys: string): string => `任何类型都没有此字段：${keys} — 此条件找不到任何记录`,
};

export const searchEs: SearchStrings = {
  searchHelpTip: 'Sintaxis de búsqueda',
  searchHelpTitle: 'Búsqueda: palabras y condiciones',
  searchHelpIntro: 'Las palabras sueltas se buscan en el nombre, la traducción y el id. Las condiciones se separan con «;»',
  searchHelpOps: '= igual, != distinto, > < >= <= números, : contiene, !: no contiene, ? expresión regular, campo? — el campo está definido',
  searchHelpKeywords: 'type — tipo de registro, state — new / changed / deleted / base / mod, ref — un registro referenciado (ref>0 — cuántos registros hacen referencia a este)',
  searchHelpPath: 'lista.campo — a través de referencias: algún registro de la lista coincide. "type" entre comillas — un campo llamado type, no la palabra clave.',
  searchHelpExamples: 'Ejemplos (haz clic para probar):',
  searchHelpEx: [
    ['bandit; type=CHARACTER', 'personajes con «bandit» en el nombre'],
    ['type=WEAPON; blunt damage multiplier>=0.5', 'armas pesadas: el juego calcula el peso como 40 kg × multiplicador de daño contundente; weight kg solo es el mínimo'],
    ['state=mod', 'todo lo que el mod añade o cambia'],
    ['name?^hive soldier', 'nombres por expresión regular'],
    ['ref=Katana', 'registros que hacen referencia a la Katana'],
    ['type=SQUAD_TEMPLATE; vendors.weapons:katana', 'tiendas y escuadrones cuyas listas de comercio mencionan la katana directamente (dos niveles de referencias; las tiendas son escuadrones)'],
  ],
  searchBadCondition: (err: string): string => `Condición ignorada: ${err}`,
  searchUnknownKeys: (keys: string): string => `No existe ese campo en ningún tipo: ${keys}; esta condición no encuentra nada`,
};

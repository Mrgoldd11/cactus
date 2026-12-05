/**
 * Strings of the dependency check and the safe load order sorting in the «Mods» panel,
 * in the three interface languages. Merged into the common dictionary of `i18n.ts`.
 * Issue texts themselves come from core as `UiText`.
 */
export const depsEn = {
  depsCheck: 'Check dependencies',
  depsCheckTip: 'Check the declared dependencies against the draft load order. Nothing is read from disk.',
  depsSort: 'Arrange by dependencies',
  depsSortTip: 'Put dependencies before the mods that require them. Only the draft changes; mods.cfg is not written.',
  depsOk: 'Everything is fine.',
  depsSummary: (errors: number, warnings: number): string => {
    const total = errors + warnings;
    const count = (n: number, one: string, many: string): string => `${String(n)} ${n === 1 ? one : many}`;
    return `${count(total, 'problem', 'problems')}: ${count(errors, 'error', 'errors')}, ${count(warnings, 'warning', 'warnings')}`;
  },
  depsSeverityError: 'Error',
  depsSeverityWarning: 'Warning',
  depsIssueTip: 'Show this mod in the table',
  depsSortNoChange: 'The order is already correct.',
  depsSortMoves: (n: number): string => `Mods to move: ${String(n)}`,
  depsMove: (name: string, from: number, to: number): string => `${name}: position ${String(from)} → ${String(to)}`,
  depsSortDraftOnly: 'Only the draft changes. mods.cfg is not written until you press “Write mods.cfg”.',
  depsSortApply: 'Apply to draft',
  depsSortApplyTip: 'Change the draft load order. mods.cfg is not touched.',
  depsSortCycles: 'The order was not changed: a dependency cycle has no correct order.',
  depsSortSkipLine: 'Missing or disabled dependencies are not fixed by sorting: install and enable them separately.',
  depsSortApplied: 'The load order was changed in the draft. Press “Write mods.cfg” to save it.',
};

export type DependencyStrings = typeof depsEn;

/** Russian plural form for `n`: 1 проблема, 2 проблемы, 5 проблем. */
function ruCount(n: number, one: string, few: string, many: string): string {
  const last = n % 10;
  const lastTwo = n % 100;
  if (last === 1 && lastTwo !== 11) return `${String(n)} ${one}`;
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return `${String(n)} ${few}`;
  return `${String(n)} ${many}`;
}

export const depsRu: DependencyStrings = {
  depsCheck: 'Проверить зависимости',
  depsCheckTip: 'Проверить заявленные зависимости по черновику порядка загрузки. С диска ничего не читается.',
  depsSort: 'Расставить по зависимостям',
  depsSortTip: 'Поставить зависимости раньше модов, которым они нужны. Меняется только черновик, mods.cfg не записывается.',
  depsOk: 'Всё в порядке.',
  depsSummary: (errors, warnings) => {
    const total = errors + warnings;
    return `${ruCount(total, 'проблема', 'проблемы', 'проблем')}: ${ruCount(errors, 'ошибка', 'ошибки', 'ошибок')}, ${ruCount(warnings, 'предупреждение', 'предупреждения', 'предупреждений')}`;
  },
  depsSeverityError: 'Ошибка',
  depsSeverityWarning: 'Предупреждение',
  depsIssueTip: 'Показать этот мод в таблице',
  depsSortNoChange: 'Порядок уже правильный.',
  depsSortMoves: (n) => `Переедет модов: ${String(n)}`,
  depsMove: (name, from, to) => `${name}: место ${String(from)} → ${String(to)}`,
  depsSortDraftOnly: 'Меняется только черновик. mods.cfg не записывается, пока вы не нажмёте «Записать mods.cfg».',
  depsSortApply: 'Применить к черновику',
  depsSortApplyTip: 'Изменить черновик порядка загрузки. mods.cfg не трогается.',
  depsSortCycles: 'Порядок не изменён: у цикла зависимостей нет правильного порядка.',
  depsSortSkipLine: 'Недостающие и выключенные зависимости сортировка не исправит: установите и включите их отдельно.',
  depsSortApplied: 'Порядок изменён в черновике. Нажмите «Записать mods.cfg», чтобы сохранить.',
};

export const depsZh: DependencyStrings = {
  depsCheck: '检查依赖',
  depsCheckTip: '按加载顺序草稿检查已声明的依赖项。不会从磁盘读取任何内容。',
  depsSort: '按依赖排序',
  depsSortTip: '把依赖项放到需要它的 Mod 之前。只修改草稿，不会写入 mods.cfg。',
  depsOk: '一切正常。',
  depsSummary: (errors, warnings) => `问题 ${String(errors + warnings)} 个：错误 ${String(errors)}，警告 ${String(warnings)}`,
  depsSeverityError: '错误',
  depsSeverityWarning: '警告',
  depsIssueTip: '在表格中显示该 Mod',
  depsSortNoChange: '顺序已经正确。',
  depsSortMoves: (n) => `将移动的 Mod：${String(n)}`,
  depsMove: (name, from, to) => `${name}：位置 ${String(from)} → ${String(to)}`,
  depsSortDraftOnly: '只修改草稿。按下“写入 mods.cfg”之前不会写入 mods.cfg。',
  depsSortApply: '应用到草稿',
  depsSortApplyTip: '更改加载顺序草稿，不会改动 mods.cfg。',
  depsSortCycles: '顺序未更改：依赖循环不存在正确的顺序。',
  depsSortSkipLine: '排序不会修复缺失或禁用的依赖项：请单独安装并启用它们。',
  depsSortApplied: '加载顺序已在草稿中更改。按“写入 mods.cfg”保存。',
};

export const depsEs: DependencyStrings = {
  depsCheck: 'Comprobar dependencias',
  depsCheckTip: 'Comprueba las dependencias declaradas con el borrador del orden de carga. No se lee nada del disco.',
  depsSort: 'Ordenar por dependencias',
  depsSortTip: 'Pone las dependencias antes que los mods que las necesitan. Solo cambia el borrador; no se escribe mods.cfg.',
  depsOk: 'Todo correcto.',
  depsSummary: (errors, warnings) => {
    const total = errors + warnings;
    const count = (n: number, one: string, many: string): string => `${String(n)} ${n === 1 ? one : many}`;
    return `${count(total, 'problema', 'problemas')}: ${count(errors, 'error', 'errores')}, ${count(warnings, 'advertencia', 'advertencias')}`;
  },
  depsSeverityError: 'Error',
  depsSeverityWarning: 'Advertencia',
  depsIssueTip: 'Mostrar este mod en la tabla',
  depsSortNoChange: 'El orden ya es correcto.',
  depsSortMoves: (n) => `Mods que se moverán: ${String(n)}`,
  depsMove: (name, from, to) => `${name}: posición ${String(from)} → ${String(to)}`,
  depsSortDraftOnly: 'Solo cambia el borrador. mods.cfg no se escribe hasta que pulses «Escribir mods.cfg».',
  depsSortApply: 'Aplicar al borrador',
  depsSortApplyTip: 'Cambiar el borrador del orden de carga. No se toca mods.cfg.',
  depsSortCycles: 'El orden no se ha cambiado: un ciclo de dependencias no tiene un orden correcto.',
  depsSortSkipLine: 'Las dependencias que faltan o están desactivadas no se arreglan ordenando: instálalas y actívalas por separado.',
  depsSortApplied: 'El orden de carga ha cambiado en el borrador. Pulsa «Escribir mods.cfg» para guardarlo.',
};

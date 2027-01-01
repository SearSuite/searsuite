import {
  ReadDataValidationCellRulesQuery,
  type DataValidationCondition,
  DataValidationKind,
  DataValidationDropdownMode,
  resolveDropdownSelection,
} from '@searsuite/sear-plugin-data-validation';
import { type DropdownCellInput, type DropdownCellSnapshot, type DropdownCellOption, DropdownLimits } from './DropdownContracts';
import { DropdownError, DropdownErrorCode } from './DropdownError';
import { type SheetDropdownOptions } from './SheetDropdownOptions';
/** Validates a cell before any source traversal or mutation. */
export function assertDropdownCell(input: DropdownCellInput, shape: readonly number[]): void {
  if (
    !input ||
    !Number.isSafeInteger(input.row) ||
    !Number.isSafeInteger(input.column) ||
    input.row < 0 ||
    input.column < 0 ||
    input.row >= shape[0] ||
    input.column >= shape[1]
  )
    throw new DropdownError(DropdownErrorCode.Invalid, 'Dropdown cell is outside the Sheet.');
}
/** Resolves the last covering dropdown rule and bounded, distinct choices. */
export function readDropdownCell(
  input: DropdownCellInput, options: SheetDropdownOptions, mode: 'strict' | 'picker' = 'strict',
): DropdownCellSnapshot | null {
  assertDropdownCell(input, options.readShape());
  const entry = options.queries
    .run(ReadDataValidationCellRulesQuery, [input.row, input.column])
    .filter(({ rule }) => rule.condition.kind === DataValidationKind.Dropdown)
    .at(-1);
  if (!entry) return null;
  const condition = entry.rule.condition;
  let result: DropdownCellOption[] = [];
  let limitMessage: string | undefined;
  try {
    result = readChoices(condition, options);
  } catch (error) {
    if (mode !== 'picker' || !(error instanceof DropdownError) || error.code !== DropdownErrorCode.Limit) throw error;
    limitMessage = error.message;
  }
  const text = options.readText(input.row, input.column),
    multiple = condition.dropdownMode === DataValidationDropdownMode.Multiple;
  return {
    ...input,
    ruleId: entry.rule.id,
    options: result,
    ...(limitMessage ? { limitMessage } : {}),
    selected: text ? (multiple ? resolveDropdownSelection(text, result.map((option) => option.label)) : [text]) : [],
    multiple,
    showArrow: condition.showDropdownArrow !== false,
    ...(entry.rule.inputMessage ? { inputMessage: entry.rule.inputMessage } : {}),
  };
}

function readChoices(condition: DataValidationCondition, options: SheetDropdownOptions): DropdownCellOption[] {
  const result: DropdownCellOption[] = [];
  const seen = new Set<string>();
  let visited = 0;
  const add = (label: string, color?: string, value?: number | boolean) => {
    if (!label || seen.has(label)) return;
    if (result.length >= DropdownLimits.Options)
      throw new DropdownError(DropdownErrorCode.Limit,
        `Dropdown supports at most ${DropdownLimits.Options} distinct options. Reduce the source range.`);
    seen.add(label);
    result.push({ label, ...(color ? { color } : {}), ...(value !== undefined ? { value } : {}) });
  };
  if (!condition.sourceRange) {
    for (const option of condition.options ?? []) add(option.label, option.color);
    return result;
  }
  // Group equal displays before deduplication so rounding never aliases different numbers.
  const entries: Array<{ display: string; raw: unknown }> = [];
  const first = new Map<string, unknown>();
  const collisions = new Set<string>();
  options.forEachSourceValue(condition.sourceRange.start, condition.sourceRange.end, (displayValue, rawValue) => {
    if (++visited > DropdownLimits.SourceValues)
      throw new DropdownError(DropdownErrorCode.Limit,
        `Dropdown supports at most ${DropdownLimits.SourceValues} source values. Reduce the source range.`);
    if (displayValue == null) return;
    const display = String(displayValue);
    const raw = rawValue === undefined ? displayValue : rawValue;
    if (!first.has(display)) first.set(display, raw);
    else if (first.get(display) !== raw) collisions.add(display);
    entries.push({ display, raw });
  });
  for (const { display, raw } of entries) {
    const label = collisions.has(display) && typeof raw === 'number' ? String(raw) : display;
    const value = (
      (typeof raw === 'number' && Number.isFinite(raw) && label === String(raw))
      || (typeof raw === 'boolean' && label === (raw ? 'TRUE' : 'FALSE'))
    ) ? raw : undefined;
    add(label, undefined, value);
  }
  return result;
}

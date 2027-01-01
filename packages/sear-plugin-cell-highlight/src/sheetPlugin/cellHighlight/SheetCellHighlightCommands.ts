import type { PositionedRangeRule } from '@searsuite/sear-domain-matrix';
import {
  createSheetTransaction, defineSheetCommand, defineSheetQuery, SheetCommandBus, SheetQueryRegistry,
  TransactionPipelineCommand, type SheetCommandResult, type SheetRangeInput,
} from '@searsuite/sear-assembly-commands';
import { type PluginKey } from '@searsuite/sear-assembly-plugin';
import { createUpdateCellOTOperation, type UpdateCellOTOperation } from '@searsuite/sear-domain-ot';
import { SearError } from '@searsuite/sear-foundation-error';
import { type CellHighlightMatrix } from '../../CellHighlightMatrix';
import { assertCellHighlightRule, CellHighlightKind, type CellHighlightCondition, type CellHighlightRule, type CellHighlightStyle } from '../../CellHighlightRule';
import { createReplaceCellHighlightRuleOperations } from './CellHighlightRuleTransfer';

export interface AddCellHighlightRuleInput extends SheetRangeInput {
  readonly condition: CellHighlightCondition;
  readonly style: CellHighlightStyle;
}
export interface UpdateCellHighlightRuleInput extends AddCellHighlightRuleInput { readonly id: string }
export interface RemoveCellHighlightRuleInput { readonly id: string }
export interface ClearCellHighlightRulesInput {
  readonly range?: SheetRangeInput;
  readonly historyGroup?: SheetCommandResult['historyGroup'];
}

export const AddCellHighlightRuleCommand = defineSheetCommand<AddCellHighlightRuleInput & {
  readonly additionalRanges?: readonly SheetRangeInput[];
}>('cellHighlight.addRule');
export const UpdateCellHighlightRuleCommand = defineSheetCommand<UpdateCellHighlightRuleInput>('cellHighlight.updateRule');
export const RemoveCellHighlightRuleCommand = defineSheetCommand<RemoveCellHighlightRuleInput>('cellHighlight.removeRule');
export const ClearCellHighlightRulesCommand = defineSheetCommand<ClearCellHighlightRulesInput>('cellHighlight.clearRules');
export const ReadCellHighlightRulesQuery = defineSheetQuery<void, readonly PositionedRangeRule<CellHighlightRule>[]>('cellHighlight.readRules');

export interface CellHighlightCommandSource {
  readonly target: PluginKey;
  readMatrix(): CellHighlightMatrix;
  createId(): string;
  readonly nextPriority?: (() => number) | undefined;
}

export function registerCellHighlightCommands(commands: SheetCommandBus, source: CellHighlightCommandSource): void {
  commands.register(AddCellHighlightRuleCommand, (input) => {
    const matrix = source.readMatrix();
    const areas = [input, ...input.additionalRanges ?? []].map((area) => normalizeRange(area, matrix));
    const shared = areas.length > 1 &&
      (input.condition.kind === CellHighlightKind.Duplicate || input.condition.kind === CellHighlightKind.Unique);
    const comparisonGroup = shared ? source.createId() : undefined;
    const priority = source.nextPriority?.() ?? matrix.getRules().reduce((max, entry) => Math.max(max, entry.rule.priority), 0) + 1;
    const changes = new Map<string, { row: number; column: number; rules: CellHighlightRule[] }>();
    for (const [row, column, endRow, endColumn] of areas) {
      const rule: CellHighlightRule = {
        id: source.createId(), priority, ...(comparisonGroup ? { comparisonGroup } : {}),
        endRow, endColumn, condition: { ...input.condition }, style: input.style,
      };
      assertCellHighlightRule(rule, row, column, matrix.shape);
      const key = `${row}:${column}`;
      const change = changes.get(key) ?? { row, column, rules: [...matrix.getItem(row, column) ?? []] };
      change.rules.push(rule);
      changes.set(key, change);
    }
    const operations = [...changes.values()].map(({ row, column, rules }) =>
      createUpdateCellOTOperation([row, column], rules, matrix.getItem(row, column)));
    return new TransactionPipelineCommand(AddCellHighlightRuleCommand.id, createSheetTransaction(source.target, operations));
  });
  commands.register(UpdateCellHighlightRuleCommand, (input) => {
    const matrix = source.readMatrix();
    const previousRule = matrix.getRules().find(({ rule }) => rule.id === input.id);
    if (!previousRule) throw new SearError('Cell highlight rule does not exist.', { id: input.id });
    const [row, column, endRow, endColumn] = normalizeRange(input, matrix);
    const { comparisonGroup, ...base } = previousRule.rule;
    const updatedRule: CellHighlightRule = {
      ...base, ...(comparisonGroup && input.condition.kind === base.condition.kind ? { comparisonGroup } : {}),
      endRow, endColumn, condition: { ...input.condition }, style: input.style,
    };
    assertCellHighlightRule(updatedRule, row, column, matrix.shape);
    const sameAnchor = previousRule.row === row && previousRule.column === column;
    const previous = matrix.getItem(row, column);
    const next = sameAnchor
      ? previous!.map((rule) => rule.id === input.id ? updatedRule : rule)
      : [...(previous ?? []), updatedRule];
    const operations: UpdateCellOTOperation<CellHighlightRule[] | null>[] = [];
    if (!sameAnchor) {
      const oldRules = matrix.getItem(previousRule.row, previousRule.column);
      const remaining = oldRules?.filter((rule) => rule.id !== input.id) ?? [];
      operations.push(createUpdateCellOTOperation([previousRule.row, previousRule.column],
        remaining.length ? remaining : null, oldRules));
    }
    operations.push(createUpdateCellOTOperation([row, column], next, previous));
    return new TransactionPipelineCommand(UpdateCellHighlightRuleCommand.id, createSheetTransaction(source.target, operations));
  });
  commands.register(RemoveCellHighlightRuleCommand, (input) => {
    const matrix = source.readMatrix();
    const found = matrix.getRules().find((entry) => entry.rule.id === input.id);
    const operations: UpdateCellOTOperation<CellHighlightRule[] | null>[] = [];
    if (found) {
      const previous = matrix.getItem(found.row, found.column);
      const next = previous?.filter((rule) => rule.id !== input.id) ?? [];
      operations.push(createUpdateCellOTOperation([found.row, found.column], next.length ? next : null, previous));
    }
    return new TransactionPipelineCommand(RemoveCellHighlightRuleCommand.id, createSheetTransaction(source.target, operations));
  });
  commands.register(ClearCellHighlightRulesCommand, (input) => {
    const matrix = source.readMatrix();
    const bounds = input.range ? normalizeRange(input.range, matrix) : null;
    const operations = createReplaceCellHighlightRuleOperations(matrix, bounds, source.createId);
    return new TransactionPipelineCommand(
      ClearCellHighlightRulesCommand.id, createSheetTransaction(source.target, operations), input.historyGroup,
    );
  });
}

export function registerCellHighlightQueries(queries: SheetQueryRegistry, readMatrix: () => CellHighlightMatrix): void {
  queries.register(ReadCellHighlightRulesQuery, () => readMatrix().getRules().sort((a, b) => a.rule.priority - b.rule.priority));
}

function normalizeRange(input: SheetRangeInput, matrix: CellHighlightMatrix): [number, number, number, number] {
  const { anchor, focus } = input;
  if (![...anchor, ...focus].every(Number.isInteger)) throw new SearError('Cell highlight range must contain integer coordinates.');
  const startRow = Math.min(anchor[0], focus[0]);
  const startColumn = Math.min(anchor[1], focus[1]);
  const endRow = Math.max(anchor[0], focus[0]);
  const endColumn = Math.max(anchor[1], focus[1]);
  if (startRow < 0 || startColumn < 0 || endRow >= matrix.shape[0] || endColumn >= matrix.shape[1])
    throw new SearError('Cell highlight range is outside sheet bounds.');
  return [startRow, startColumn, endRow, endColumn];
}

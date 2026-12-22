import { defineDocCommand } from '@searsuite/sear-assembly-commands';
import { type DocTransaction } from '@searsuite/sear-domain-commands';
import { DocTableSelectionMode, type DocNodeRegistry, type DocTableSelection } from '@searsuite/sear-domain-doc';
import { type DocTableActionDefinition, type DocTableActionTarget } from './DocTableActions';
import { editDocTableGrid } from './DocTableGridEdit';

/** Inserts the selected number of rows before the selected row range. */
export const InsertDocTableRowsAboveCommand = defineDocCommand<void>('doc.table.insertRowsAbove');
/** Inserts the selected number of rows after the selected row range. */
export const InsertDocTableRowsBelowCommand = defineDocCommand<void>('doc.table.insertRowsBelow');
/** Deletes the selected rows and their contents while retaining at least one row. */
export const DeleteDocTableRowsCommand = defineDocCommand<void>('doc.table.deleteRows');
/** Inserts the selected number of columns before the selected column range. */
export const InsertDocTableColumnsLeftCommand = defineDocCommand<void>('doc.table.insertColumnsLeft');
/** Inserts the selected number of columns after the selected column range. */
export const InsertDocTableColumnsRightCommand = defineDocCommand<void>('doc.table.insertColumnsRight');
/** Deletes the selected columns and their contents while retaining at least one column. */
export const DeleteDocTableColumnsCommand = defineDocCommand<void>('doc.table.deleteColumns');

enum AxisOperation {
  Before,
  After,
  Delete,
}

type AxisMode = DocTableSelectionMode.Rows | DocTableSelectionMode.Columns;

interface AxisAction extends DocTableActionDefinition {
  readonly apply: (transaction: DocTransaction, target: DocTableActionTarget, nodes: DocNodeRegistry) => DocTableSelection | undefined;
}

function axisAction(
  command: DocTableActionDefinition['command'], label: string, mode: AxisMode, operation: AxisOperation,
): AxisAction {
  const row = mode === DocTableSelectionMode.Rows;
  const coordinate = row ? 0 : 1;
  const isVisible = (target: DocTableActionTarget) => target.selection.mode === mode;
  const isEnabled = (target: DocTableActionTarget) => {
    if (!isVisible(target)) return false;
    const [start, end] = target.range.shape;
    const count = end[coordinate] - start[coordinate] + 1;
    const total = row ? target.grid.rows.length : target.grid.columns;
    return operation === AxisOperation.Delete
      ? count < total
      : Number.isSafeInteger((total + count) * (row ? target.grid.columns : target.grid.rows.length));
  };
  return {
    command, label, isVisible, isEnabled, destructive: operation === AxisOperation.Delete,
    apply(transaction, target, nodes) {
      if (!isEnabled(target)) return undefined;
      const [start, end] = target.range.shape;
      const count = end[coordinate] - start[coordinate] + 1;
      const index = operation === AxisOperation.After ? end[coordinate] + 1 : start[coordinate];
      const delta = operation === AxisOperation.Delete ? -count : count;
      const change = { index, delta };
      const unchanged = { index: 0, delta: 0 };
      editDocTableGrid(transaction, target.table, target.selection.tablePath, target.grid,
        row ? change : unchanged, row ? unchanged : change, nodes);
      // Select the inserted axes, or the nearest surviving axis after deleting.
      const total = (row ? target.grid.rows.length : target.grid.columns) + delta;
      const first = Math.min(index, total - 1);
      const last = delta > 0 ? first + count - 1 : first;
      const point = (position: number) => ({ row: row ? position : 0, column: row ? 0 : position });
      return { ...target.selection, anchor: point(first), head: point(last) };
    },
  };
}

/** Contextual action contributions and their business handlers share the same axis rules. */
export const docTableAxisActions: readonly AxisAction[] = [
  axisAction(InsertDocTableRowsAboveCommand, 'Insert rows above', DocTableSelectionMode.Rows, AxisOperation.Before),
  axisAction(InsertDocTableRowsBelowCommand, 'Insert rows below', DocTableSelectionMode.Rows, AxisOperation.After),
  axisAction(DeleteDocTableRowsCommand, 'Delete selected rows', DocTableSelectionMode.Rows, AxisOperation.Delete),
  axisAction(InsertDocTableColumnsLeftCommand, 'Insert columns left', DocTableSelectionMode.Columns, AxisOperation.Before),
  axisAction(InsertDocTableColumnsRightCommand, 'Insert columns right', DocTableSelectionMode.Columns, AxisOperation.After),
  axisAction(DeleteDocTableColumnsCommand, 'Delete selected columns', DocTableSelectionMode.Columns, AxisOperation.Delete),
];

import { CellType, type CellClipboardCodecDefinition } from '@searsuite/sear-domain-cell-types';
import { isFormulaErrorCode } from '@searsuite/sear-domain-formula-engine';
import type { CellDisplayTextProvider } from './CellDisplayTextRegistry';
import { CellTypeDefinition } from './CellTypeDefinition';

/** A constant error retains its code without storing or recalculating a formula. */
export class ErrorCellTypeDefinition extends CellTypeDefinition {
  readonly type = CellType.Error;

  override isStoredValue(cell: { value?: unknown }): boolean {
    return isFormulaErrorCode(cell.value);
  }

  override createDisplayTextProvider(): CellDisplayTextProvider {
    return { cellType: this.type, getDisplayText: (cell) => isFormulaErrorCode(cell.value) ? cell.value : '' };
  }

  override createClipboardCodec(): CellClipboardCodecDefinition {
    return {
      cellType: this.type,
      encode: (cell) => ({ value: cell.value }),
      decode: (data) => {
        const value = data && typeof data === 'object' && 'value' in data ? data.value : undefined;
        return isFormulaErrorCode(value) ? { type: this.type, value } : null;
      },
      toPlainText: (cell) => isFormulaErrorCode(cell.value) ? cell.value : '',
    };
  }
}

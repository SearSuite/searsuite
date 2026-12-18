import { SearError } from '@searsuite/sear-foundation-error';
import {
  MatrixOTActionName,
  createInsertRowOTOperation,
  createDeleteRowOTOperation,
  createMoveRowOTOperation,
  createInsertColOTOperation,
  createDeleteColOTOperation,
  createMoveColOTOperation,
  type MatrixOTOperation,
  type Operation,
} from '@searsuite/sear-domain-ot';
import { type CSRMatrix } from './CSRMatrix';

/** Projects a row or column structure operation onto a feature-owned matrix. */
export function projectMatrixStructureOperation<Value>(
  matrix: Pick<CSRMatrix<Value>, 'shape' | 'getItem'>,
  operation: Operation,
  errorMessage: string,
): MatrixOTOperation<Value> {
  if (MatrixOTActionName.RowInsert in operation && operation.ri !== void 0)
    return createInsertRowOTOperation(operation.p, Array<Value | null>(matrix.shape[1]).fill(null));
  if (MatrixOTActionName.RowDelete in operation && operation.rd !== void 0)
    return createDeleteRowOTOperation(
      operation.p,
      Array.from({ length: matrix.shape[1] }, (_, column) => matrix.getItem(operation.p[0], column)),
    );
  if (MatrixOTActionName.RowMove in operation && operation.rm !== void 0)
    return createMoveRowOTOperation(operation.p, operation.rm);
  if (MatrixOTActionName.ColInsert in operation && operation.ci !== void 0)
    return createInsertColOTOperation(operation.p, Array<Value | null>(matrix.shape[0]).fill(null));
  if (MatrixOTActionName.ColDelete in operation && operation.cd !== void 0)
    return createDeleteColOTOperation(
      operation.p,
      Array.from({ length: matrix.shape[0] }, (_, row) => matrix.getItem(row, operation.p[0])),
    );
  if (MatrixOTActionName.ColMove in operation && operation.cm !== void 0)
    return createMoveColOTOperation(operation.p, operation.cm);
  throw new SearError(errorMessage);
}

import { isNonArrayObject } from '@searsuite/sear-foundation-utils';
import { type DocNodeId, resolveDocNodeId, type RichDocNode } from '@searsuite/sear-domain-doc';
import { RichDocOTActionName, type RichDocOTOperation } from '@searsuite/sear-domain-ot';
import { type Transaction } from '@searsuite/sear-domain-transaction';
import { DocEditingTransactionMeta, type DocPluginRenderImpact } from '@searsuite/sear-assembly-doc';

/** Layout work selected by the presentation consumer after a document commit. */
export enum DocRenderOperationType {
  Reflow = 'reflow',
  Repaint = 'repaint',
}

/** Render-facing operation derived from a RichDoc OT operation. */
export interface DocRenderOperation {
  readonly type: DocRenderOperationType;
  readonly ot: RichDocOTOperation;
}

/** Render operations derived from document transactions, or null when they cannot be converted safely. */
export type DocRenderOperations = readonly DocRenderOperation[] | null;

/** Dirty block ids extracted from document render operations, or null when reflow cannot be localized safely. */
export type DocRenderDirtyBlockIds = ReadonlySet<DocNodeId> | null;

/** Collects render operations derived from committed RichDoc OT transactions. */
export function collectDocRenderOperations(transactions: readonly Transaction[]): DocRenderOperations {
  const renderOperations: DocRenderOperation[] = [];
  for (const transaction of transactions) {
    const impact = transaction.getMeta<DocPluginRenderImpact>(DocEditingTransactionMeta.RenderImpact);
    if (impact && !impact.repaint && !impact.reflow) continue;
    // Structural changes invalidate cached node paths even when the feature only alters paint.
    const type =
      impact?.repaint &&
      !impact.reflow &&
      transaction.operations.every((operation) => RichDocOTActionName.UpdateAttrs in operation)
        ? DocRenderOperationType.Repaint
        : DocRenderOperationType.Reflow;
    for (const operation of transaction.operations) {
      const renderOperation = createDocRenderOperation(operation, type);
      if (!renderOperation) return null;
      renderOperations.push(renderOperation);
    }
  }
  return renderOperations;
}

/** Collects blocks whose layout cache must be refreshed for reflow operations. */
export function collectDocReflowBlockIds(
  renderOperations: DocRenderOperations,
  document: readonly RichDocNode[],
): DocRenderDirtyBlockIds {
  if (renderOperations === null) return null;
  const blockIds = new Set<DocNodeId>();
  for (const operation of renderOperations) {
    if (operation.type !== DocRenderOperationType.Reflow) continue;
    if (isTopLevelStructureOperation(operation.ot)) return null;
    const blockId = resolveOperationBlockId(operation.ot, document);
    if (!blockId) return null;
    blockIds.add(blockId);
  }
  return blockIds;
}

/** Collects blocks whose render nodes must be repainted without invalidating layout cache. */
export function collectDocRepaintBlockIds(
  renderOperations: DocRenderOperations,
  document: readonly RichDocNode[],
): ReadonlySet<DocNodeId> {
  const blockIds = new Set<DocNodeId>();
  if (renderOperations === null) return blockIds;
  for (const operation of renderOperations) {
    if (operation.type !== DocRenderOperationType.Repaint) continue;
    const blockId = resolveOperationBlockId(operation.ot, document);
    if (blockId) blockIds.add(blockId);
  }
  return blockIds;
}

/** Bound a structural transaction in rank space without scanning the committed document.
 * Walk backwards because each operation's path is relative to its own pre-edit sequence.
 */
export function collectDocBlockSplice(operations: DocRenderOperations, blockCount: number) {
  if (!operations?.length) return null;
  let start = blockCount;
  let suffix = blockCount;
  let count = blockCount;
  for (let i = operations.length - 1; i >= 0; i--) {
    const { ot } = operations[i];
    const rank = ot.p[0];
    if (typeof rank !== 'number' || !Number.isInteger(rank) || rank < 0) return null;
    const structural = isTopLevelStructureOperation(ot);
    if (structural && RichDocOTActionName.NodeMove in ot) return null;
    const inserted = structural && RichDocOTActionName.NodeInsert in ot;
    const deleted = structural && RichDocOTActionName.NodeDelete in ot;
    const remaining = count - rank - (deleted && !inserted ? 0 : 1);
    if (remaining < 0) return null;
    start = Math.min(start, rank);
    suffix = Math.min(suffix, remaining);
    count += Number(deleted) - Number(inserted);
  }
  return { start, oldEnd: count - suffix, newEnd: blockCount - suffix, previousCount: count };
}

function createDocRenderOperation(operation: unknown, type: DocRenderOperationType): DocRenderOperation | null {
  if (!isRichDocOperation(operation)) return null;
  return { type, ot: operation };
}

function resolveOperationBlockId(operation: RichDocOTOperation, document: readonly RichDocNode[]): DocNodeId | null {
  const blockIndex = operation.p[0];
  if (!Number.isInteger(blockIndex)) return null;
  const block = document[blockIndex as number];
  return block ? resolveDocNodeId(block, [blockIndex as number]) : null;
}

function isRichDocOperation(operation: unknown): operation is RichDocOTOperation {
  if (!isNonArrayObject(operation) || !Array.isArray(operation['p'])) return false;
  return Object.values(RichDocOTActionName).some((action) => action in operation);
}

function isTopLevelStructureOperation(operation: RichDocOTOperation): boolean {
  if (operation.p.length !== 1) return false;
  return (
    RichDocOTActionName.NodeInsert in operation ||
    RichDocOTActionName.NodeDelete in operation ||
    RichDocOTActionName.NodeMove in operation
  );
}

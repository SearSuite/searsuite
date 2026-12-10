import { cloneRichDocument, type DocSelection, type RichDocNode } from '@searsuite/sear-domain-doc';
import { RichDocOT, type NodeSchema } from '@searsuite/sear-domain-ot';
import { type DocTransaction } from '../DocTransaction';

/** Continues planning after selection deletion without cloning untouched document blocks. */
export function previewDocSelectionDeletion(
  document: RichDocNode[],
  selection: DocSelection,
  transaction: DocTransaction,
): { document: RichDocNode[]; selection: DocSelection } {
  const working = [...document];
  const operations = transaction.steps.flatMap((step) => step.ops);
  const touched = new Set(operations.filter((operation) => operation.p.length > 1).map((operation) => operation.p[0]));
  for (const index of touched) {
    if (typeof index === 'number' && working[index]) working[index] = cloneRichDocument([working[index]])[0];
  }
  const root = RichDocOT.apply({ type: 'doc', content: working } as NodeSchema, operations);
  const result = root.content as RichDocNode[];
  let nextSelection = selection;
  for (const step of transaction.steps) nextSelection = step.mapSelection(nextSelection, result);
  return { document: result, selection: nextSelection };
}

import { docPathsEqual, resolveNode, type DocCursorPos } from './DocSelection';
import { type RichDocNode } from './RichDocNode';
import { DocNodeRegistry } from './DocNodeRegistry';

/** One text leaf's interval in its containing logical text flow. */
export interface DocTextFlowRun {
  readonly path: readonly number[];
  readonly start: number;
  readonly end: number;
  readonly atomic?: boolean;
}

/** Logical text across styled leaves; formatting boundaries consume no characters. */
export interface DocTextFlow {
  readonly text: string;
  readonly runs: readonly DocTextFlowRun[];
}

/** Reads sibling text leaves without changing their schema, attributes or identities. */
export function readDocTextFlow(
  document: RichDocNode[],
  position: DocCursorPos,
  nodes: Pick<DocNodeRegistry, 'isInlineBreakType'> = DocNodeRegistry,
): DocTextFlow | null {
  const parentPath = position.path.slice(0, -1);
  const parent = resolveNode(document, parentPath);
  if (!parent?.content) return null;
  let text = '';
  const runs: DocTextFlowRun[] = [];
  for (const [index, node] of parent.content.entries()) {
    const value: unknown = Reflect.get(node, 'text');
    if (typeof value !== 'string') continue;
    runs.push({
      path: [...parentPath, index],
      start: text.length,
      end: text.length + value.length,
      ...(nodes.isInlineBreakType(node.type) ? { atomic: true } : {}),
    });
    text += value;
  }
  return { text, runs };
}

/** Converts a leaf position to a logical offset within its text container. */
export function docTextFlowOffset(flow: DocTextFlow, position: DocCursorPos): number | null {
  const run = flow.runs.find((candidate) => docPathsEqual(candidate.path, position.path));
  return run ? run.start + Math.min(Math.max(0, position.offset), run.end - run.start) : null;
}

/** Maps a logical boundary back to a leaf, choosing either side of a styled boundary. */
export function docTextFlowPosition(
  flow: DocTextFlow,
  offset: number,
  side: 'backward' | 'forward' = 'backward',
): DocCursorPos | null {
  const bounded = Math.min(Math.max(0, offset), flow.text.length);
  const candidates = flow.runs.filter((run) => !run.atomic && run.start <= bounded && bounded <= run.end);
  const run = side === 'forward' ? candidates.at(-1) : candidates[0];
  return run ? { path: [...run.path], offset: bounded - run.start } : null;
}

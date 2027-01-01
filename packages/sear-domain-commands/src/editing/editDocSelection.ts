import {
  DocNodeRegistry,
  compareCursor,
  docPathsEqual,
  DocSelectionTargetType,
  DocSelectionType,
  createDocTextSelectionState,
  docTextPoint,
  findSelectionTextPoint,
  getPrimaryDocSelection,
  getPrimaryDocTextRange,
  isDocTextSelection,
  isDocTableSelection,
  isCollapsed,
  normalizeSelection,
  isDocBlockSelection,
  normalizeDocSelectionTargets,
  resolveNode,
  type BaseDocSelection,
  type DocCursorPos,
  type DocSelectionState,
  type DocSelectionTarget,
  type DocTextRange,
  type RichDocNode,
} from '@searsuite/sear-domain-doc';
import { RichDocOT } from '@searsuite/sear-domain-ot';
import { resolveDocBoundary } from '../navigation/resolveDocBoundary';
import { type DocDeleteIntent } from '../DocEditingIntent';
import { DocTransaction } from '../DocTransaction';
import { type DocCommand, type DocCommandContext } from '../DocCommand';
import { mapDocSelectionSteps } from '../DocSelectionChangeMap';
import { type DocStep } from '../DocStep';

/** Executes a text editing intent across the normalized document selection in one transaction. */
export function editDocSelection(textCommand: DocCommand, deleteCommand: DocCommand, replacement?: string, deletion?: DocDeleteIntent): DocCommand {
  return (transaction, context) => {
    const selection = context.selectionState,
      registry = context.selectionRegistry;
    if (selection?.selections.some((item) => isDocTextSelection(item) && item.draft)) return transaction;
    if (!selection || !registry || (selection.selections.length === 1 && isDocTextSelection(selection.selections[0])))
      return textCommand(transaction, context);
    if (!selection.selections.length) return transaction;
    const nodes = context.nodes ?? new DocNodeRegistry();
    const targetContext = { document: context.pendingDoc, nodes };
    const groups = new Map<string, BaseDocSelection[]>();
    for (const item of selection.selections) {
      const group = groups.get(item.groupId) ?? [];
      group.push(item);
      groups.set(item.groupId, group);
    }
    const targets = normalizeDocSelectionTargets(
      [...groups.values()].flatMap((items): readonly DocSelectionTarget[] => {
        const texts = items.filter(isDocTextSelection);
        // A separately selected paragraph is an independent replacement, unlike the structural
        // middle of a continuous selection crossing multiple blocks.
        const item = items[0];
        if (replacement && groups.size > 1 && items.length === 1 && isDocBlockSelection(item) &&
            item.to === item.from + 1 && selection.selections.some(isDocTextSelection)) {
          const path = [...item.parentPath, item.from];
          const block = resolveNode(context.pendingDoc, path);
          if (block && nodes.textBlock(block.type)) {
            const anchor = findSelectionTextPoint(block, path, 'start', targetContext);
            const head = findSelectionTextPoint(block, path, 'end', targetContext);
            if (anchor && head) return [{ type: DocSelectionTargetType.Text, range: { anchor, head } }];
          }
        }
        if (
          texts.length >= 2 &&
          items.some(isDocBlockSelection) &&
          items.every((item) => isDocTextSelection(item) || isDocBlockSelection(item))
        ) {
          const ordered = texts.map(normalizeSelection).sort((a, b) => compareCursor(a.start, b.start));
          const start = ordered[0].start,
            end = ordered[ordered.length - 1].end;
          if (start.path.length === 2 && end.path.length === 2) {
            // The joined text range consumes only blocks between the two text endpoints.
            const outside = registry.targets({ selections: items.filter(isDocBlockSelection), primary: null }, targetContext)
              .filter(target => target.type === DocSelectionTargetType.Block &&
                (target.path[0] < start.path[0] || target.path[0] > end.path[0]));
            return [...outside, { type: DocSelectionTargetType.Text, range: { anchor: start, head: end } }];
          }
        }
        const targets = registry.targets({ selections: items, primary: selection.primary }, targetContext);
        // Expand line and word deletions before normalization so overlapping prefixes are removed once.
        const granularity = deletion?.granularity;
        if (!granularity || granularity === 'grapheme') return targets;
        return targets.flatMap((target): DocSelectionTarget[] => {
          if (target.type !== DocSelectionTargetType.Text || !isCollapsed(target.range)) return [target];
          const anchor = target.range.head;
          const head = resolveDocBoundary({ ...context, textRange: target.range }, {
            direction: deletion.direction === 'backward' ? 'left' : 'right', granularity,
          });
          if (!head) return [target];
          return compareCursor(anchor, head) === 0 ? [] : [{ ...target, range: { anchor, head } }];
        });
      }),
    );
    if (!targets.length) return transaction;
    const onlyText = targets.every((target) => target.type === DocSelectionTargetType.Text);
    const primary = getPrimaryDocSelection(selection);
    let document = context.pendingDoc;
    let mapped = selection;
    let cursors: DocSelectionState = { selections: [], primary: null };
    let primaryCaret: DocCursorPos | undefined;
    const primaryText = primary && isDocTextSelection(primary) ? normalizeSelection(primary).start : undefined;
    const primaryTargets = primary
      ? registry.targets({ selections: [primary], primary: selection.primary }, targetContext)
      : [];
    const primaryPosition = primary && registry.caret(primary, targetContext);
    const primaryTarget =
      primaryTargets.find(
        (target) =>
          target.type !== DocSelectionTargetType.Text &&
          primaryPosition &&
          target.path.every((part, depth) => part === primaryPosition.path[depth]),
      ) ?? primaryTargets[0];
    const append = (local: DocTransaction, selected: DocSelectionTarget) => {
      const steps = local.steps.filter((step) => step.ops.length);
      const operations = steps.flatMap((step) => step.ops);
      if (operations.length) {
        const before = document;
        document = RichDocOT.applyCopyOnWrite({ type: 'doc', content: document }, operations, (schema) =>
          nodes.createShallow(schema),
        ).content as RichDocNode[];
        mapped = mapDocSelectionSteps(registry, mapped, steps, document, before, nodes);
        cursors = mapDocSelectionSteps(registry, cursors, steps, document, before, nodes);
        if (primaryCaret) {
          primaryCaret = getPrimaryDocTextRange(
            mapDocSelectionSteps(
              registry,
              createDocTextSelectionState({
                anchor: primaryCaret,
                head: primaryCaret,
              }),
              steps,
              document,
              before,
              nodes,
            ),
          )?.head;
        }
        for (const step of steps) transaction.addStep(step);
      }
      const result = [...local.steps].reverse().find((step) => step.selection)?.selection;
      const caret = result && getPrimaryDocTextRange(result)?.head;
      if (caret) {
        const item = {
          id: `caret:${cursors.selections.length}`,
          type: DocSelectionType.Text as const,
          groupId: `caret:${cursors.selections.length}`,
          anchor: caret,
          head: caret,
        };
        cursors = registry.withPrimary([...cursors.selections, item]);
        if (
          (selected.type === DocSelectionTargetType.Text &&
            primaryText &&
            docPathsEqual(selected.range.anchor.path, primaryText.path) &&
            selected.range.anchor.offset === primaryText.offset) ||
          (selected.type === DocSelectionTargetType.Cell &&
            primaryTarget?.type === DocSelectionTargetType.Cell &&
            docPathsEqual(selected.path, primaryTarget.path))
        )
          primaryCaret = caret;
      }
    };
    for (const target of [...targets].reverse()) {
      const local = new DocTransaction();
      if (target.type === DocSelectionTargetType.Text) {
        const range = target.range;
        const command = onlyText ? textCommand : deleteCommand;
        // A collapsed caret in a mixed selection contributes its insertion position without deleting a neighboring character.
        if (!onlyText && isCollapsed(range)) {
          local.setTextSelection(range);
        } else {
          command(local, { ...context, pendingDoc: document, textRange: range });
        }
      } else {
        const path = [...target.path],
          node = resolveNode(document, path);
        if (!node) continue;
        if (target.type === DocSelectionTargetType.Block) local.deleteNode(path, node);
        else {
          const paragraph = nodes.create({
            type: nodes.requireDefaultBlockType(),
            content: [{ type: nodes.requireDefaultTextType(), text: '' }],
          });
          for (let index = node.content.length - 1; index >= 0; index--)
            local.deleteNode([...path, index], node.content[index]);
          local.insertNode([...path, 0], paragraph);
          const caret = { path: [...path, 0, 0], offset: 0 };
          if (
            replacement !== undefined &&
            primaryTarget?.type === DocSelectionTargetType.Cell &&
            docPathsEqual(primaryTarget.path, path)
          )
            local.setTextSelection({ anchor: caret, head: caret });
        }
      }
      append(local, target);
    }
    const replaceRootBlocks = replacement !== undefined && primary && isDocBlockSelection(primary) &&
      !primary.parentPath.length && targets.every((target) => target.type === DocSelectionTargetType.Block);
    if (!document.length || replaceRootBlocks) {
      const slot = replaceRootBlocks ? Math.min(primary.from, document.length) : 0;
      const paragraph = nodes.create({
        type: nodes.requireDefaultBlockType(),
        content: [{ type: nodes.requireDefaultTextType(), text: '' }],
      });
      transaction.insertNode([slot], paragraph);
      document = [...document.slice(0, slot), paragraph, ...document.slice(slot)];
      primaryCaret = { path: [slot, 0], offset: 0 };
    }
    const preferred =
      primaryCaret ??
      getPrimaryDocTextRange(cursors)?.head ??
      findSelectionTextPoint(
        document[
          Math.min(
            document.length - 1,
            primaryTarget && primaryTarget.type !== DocSelectionTargetType.Text ? primaryTarget.path[0] : 0,
          )
        ],
        [
          Math.min(
            document.length - 1,
            primaryTarget && primaryTarget.type !== DocSelectionTargetType.Text ? primaryTarget.path[0] : 0,
          ),
        ],
        'start',
        { document, nodes },
      );
    if (!onlyText && replacement !== undefined && preferred) {
      const insertion = new DocTransaction();
      textCommand(insertion, { ...context, pendingDoc: document, textRange: { anchor: preferred, head: preferred } });
      for (const step of insertion.steps) transaction.addStep(step);
      return transaction;
    }
    const retained = mapped.selections.filter(isDocTableSelection);
    const items: BaseDocSelection[] = [...retained, ...cursors.selections];
    if (!items.length && preferred) return transaction.setTextSelection({ anchor: preferred, head: preferred });
    const chosen =
      primaryCaret &&
      items.find(
        (item) =>
          isDocTextSelection(item) &&
          item.head.path.length === primaryCaret!.path.length &&
          item.head.path.every((part, depth) => part === primaryCaret!.path[depth]) &&
          item.head.offset === primaryCaret!.offset,
      );
    const gridPrimary = primary && isDocTableSelection(primary) && retained.find((item) => item.id === primary.id);
    const active = gridPrimary
      ? mapped.primary
      : chosen && isDocTextSelection(chosen)
      ? { selectionId: chosen.id, anchor: docTextPoint(chosen.anchor), head: docTextPoint(chosen.head) }
      : null;
    transaction.setSelection(registry.withPrimary(items, active));
    return transaction;
  };
}

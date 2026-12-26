import { type DocChildBlockLayout } from '@searsuite/sear-domain-editor';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { EditDocListCommand, ListAction, ReadDocListQuery } from '@searsuite/sear-assembly-doc';
import { resolveDocNodeId, DocListAttribute, DocListKind, ListNode, type LayoutLine } from '@searsuite/sear-domain-doc';
import { Injectable } from '@searsuite/sear-foundation-di';
import { DocBlockLayoutRegistry, type DocBlockContentLayout, type DocBlockLayoutInput } from '../../DocBlockLayoutRegistry';
import { DocView, type DocViewSetupContext, type DocViewRuntime, type DocKeyboardHandlerRegistrationContext } from '../../DocViewContracts';

function layoutList(input: DocBlockLayoutInput): DocBlockContentLayout {
  const lines: LayoutLine[] = [];
  const handles: DocChildBlockLayout[] = [];
  const ordered = input.node.attrs[DocListAttribute.Kind] === DocListKind.Ordered;
  const start = Number(input.node.attrs[DocListAttribute.Start] ?? 1);
  const gutter = ordered ? Math.max(32, String(start + input.node.content.length - 1).length * 11 + 19) : 28;
  let top = 0;
  for (const [rank, item] of input.node.content.entries()) {
    const itemPath = [...input.path, rank];
    const itemTop = top;
    const firstLine = lines.length;
    const width = Math.max(1, input.width - gutter);
    for (const [index, child] of item.content.entries()) {
      const measured = input.layoutChild(child, [rank, index], width);
      for (const nested of measured.handles ?? [])
        handles.push({ ...nested, level: (nested.level ?? 1) + 1, x: nested.x + gutter, y: nested.y + top, centerY: nested.centerY + top });
      for (const [lineIndex, line] of measured.lines.entries()) {
        const first = !index && !lineIndex;
        lines.push({
          ...line, x: line.x + gutter, y: line.y + top,
          ...(first ? {
            marker: { label: ordered ? String(start + rank) + '.' : '•', offset: 5 - gutter, font: '16px sans-serif' },
          } : {}),
        });
      }
      top += measured.height;
      if (index + 1 < item.content.length && child.type !== ListNode.nodeType)
        top += input.blockPresentation?.(child)?.after ?? input.paragraphDefaults.spacingAfter;
    }
    const line = lines[firstLine];
    if (line) handles.push({
      path: itemPath, level: 1, id: resolveDocNodeId(item, itemPath), indent: gutter, spacing: input.paragraphDefaults.spacingAfter, x: 0, y: itemTop, width: input.width, height: top - itemTop,
      centerY: line.y + ((line.fontDescent ?? 0) - line.fontAscent) / 2,
    });
    if (rank + 1 < input.node.content.length) top += input.paragraphDefaults.spacingAfter;
  }
  return { lines, height: top, handles: handles.sort((a, b) => a.y - b.y) };
}

/** Registers recursive layout and semantic Tab gestures only for editors owning list commands. */
@Injectable()
export class DocListView extends DocView {
  /** Editor-local view identifier. */
  public static readonly symbol = Symbol.for('DocListView');
  #runtime: DocViewRuntime | undefined;
  #dispose?: () => void;
  /** Creates a list view independent of the host renderer. */
  public constructor() { super(new PluginKey('DocListView')); }
  public configure({ container, runtime }: DocViewSetupContext): void {
    this.#runtime = runtime;
    this.#dispose = container.resolve<DocBlockLayoutRegistry>(DocBlockLayoutRegistry.symbol)
      .register({ nodeType: ListNode.nodeType, layout: layoutList });
  }
  public registerKeyboardHandlers({ bindings, commands }: DocKeyboardHandlerRegistrationContext): void {
    bindings.registerKeyboardHandlers({
      onTab: (reverse) => {
        if (!commands.has(EditDocListCommand) || !this.#runtime?.queries.has(ReadDocListQuery) ||
            !this.#runtime.queries.run(ReadDocListQuery, undefined)) return false;
        commands.run(EditDocListCommand, reverse ? ListAction.Outdent : ListAction.Indent);
        return true;
      },
    });
  }
  public destroyView(): void { this.#dispose?.(); this.#runtime = undefined; }
}

import {
  docPathsEqual,
  isDocBlockSelection,
  isDocTextSelection,
  isCollapsed,
  type DocSelectionState,
  type LayoutSnapshot,
} from '@searsuite/sear-domain-doc';
import { type DocLayoutEngine, type DocBlockLayout } from '@searsuite/sear-domain-editor';
import { type RichTextSelectionRect } from '@searsuite/sear-render-node';

/** Projects selected text and complete block intervals onto the materialized layout window. */
export function measureDocSelectionRects(
  selection: DocSelectionState,
  engine: DocLayoutEngine,
  snapshot: LayoutSnapshot,
  blocks: readonly DocBlockLayout[],
  originX: number,
  originY: number,
): RichTextSelectionRect[] {
  return selection.selections.flatMap((item) => {
    if (isDocTextSelection(item)) {
      if (item.draft) return [];
      if (!isCollapsed(item)) return engine.getSelectionRects(item, snapshot, originX, originY);
      if (item.id === selection.primary?.selectionId) return [];
      if (!snapshot.lines.some((line) => docPathsEqual(line.textNodePath, item.head.path))) return [];
      const caret = engine.cursorToPoint(item.head, snapshot);
      return [
        {
          x: originX + caret.x,
          y: originY + caret.y - (caret.ascent ?? caret.height),
          width: 2,
          height: caret.height,
          fillColor: '#000000',
        },
      ];
    }
    if (!isDocBlockSelection(item)) return [];
    return blocks.flatMap((block) => {
      if (!item.parentPath.length && block.index >= item.from && block.index < item.to)
        return [
          {
            x: originX + block.rect.x,
            y: originY + block.rect.y,
            width: block.rect.width,
            height: block.rect.height,
            fillColor: 'rgba(56, 110, 246, 0.22)',
            preserveGridLines: true,
          },
        ];
      return (block.boxes ?? []).flatMap((box) => {
        const path = box.contentPath;
        const index = path?.[item.parentPath.length];
        return path &&
          path.length === item.parentPath.length + 1 &&
          index !== undefined &&
          index >= item.from &&
          index < item.to &&
          item.parentPath.every((part, depth) => path[depth] === part)
          ? [
              {
                x: originX + block.rect.x + box.x,
                y: originY + block.rect.y + box.y,
                width: box.width,
                height: box.height,
                fillColor: 'rgba(56, 110, 246, 0.22)',
                preserveGridLines: true,
              },
            ]
          : [];
      });
    });
  });
}

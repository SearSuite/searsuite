import { PositionRect } from '@searsuite/sear-foundation-rect';
import { type HexColor } from '@searsuite/sear-foundation-utils';
import { type Node } from '@searsuite/sear-render-node';
import { type CellProperties } from '@searsuite/sear-render-registry';

/** Viewport geometry and paint identity of one flat rectangular decoration. */
interface OverlayBox {
  x: number;
  y: number;
  width: number;
  height: number;
  padding: number;
  paint: string;
}

/** Captures the projected geometry of rectangular decorations before their nodes are released. */
export function readOverlayBoxes(
  nodes: readonly Node<CellProperties>[],
  scroll: { x: number; y: number },
): OverlayBox[] {
  return nodes.map((node) => ({
    x: node.x - (node.sticky && node.left !== undefined ? 0 : scroll.x),
    y: node.y - (node.sticky && node.top !== undefined ? 0 : scroll.y),
    width: node.width,
    height: node.height,
    padding: Math.ceil(node.strokeWidth / 2) + 2,
    paint: JSON.stringify([
      node.constructor.name,
      node.depth,
      node.fill,
      node.stroke,
      node.strokeWidth,
      node.properties.overlayClipRect,
    ]),
  }));
}

/** Computes damage relative to the last painted frame, preserving separate header and body regions. */
export function overlayDamage(
  previous: OverlayBox[],
  next: OverlayBox[],
  viewport: readonly number[],
): PositionRect<HexColor>[] {
  const regions: PositionRect<HexColor>[] = [];
  const add = (box: OverlayBox) => {
    const left = Math.max(0, Math.floor(box.x - box.padding));
    const top = Math.max(0, Math.floor(box.y - box.padding));
    const right = Math.min(viewport[0], Math.ceil(box.x + box.width + box.padding));
    const bottom = Math.min(viewport[1], Math.ceil(box.y + box.height + box.padding));
    if (right > left && bottom > top) regions.push(new PositionRect(left, top, right - left, bottom - top));
  };
  // Preserve multiplicity for overlapping translucent decorations.
  const remaining = next.slice();
  const removed = previous.filter((old) => {
    const index = remaining.findIndex(
      (box) =>
        box.paint === old.paint &&
        box.x === old.x &&
        box.y === old.y &&
        box.width === old.width &&
        box.height === old.height,
    );
    if (index < 0) return true;
    remaining.splice(index, 1);
    return false;
  });
  for (const old of removed) {
    const index = remaining.findIndex(
      (box) =>
        box.paint === old.paint &&
        box.x === old.x &&
        box.y === old.y &&
        (box.width === old.width || box.height === old.height),
    );
    if (index < 0) {
      add(old);
      continue;
    }
    const [box] = remaining.splice(index, 1);
    if (box.width === old.width) {
      add({ ...box, y: box.y + Math.min(old.height, box.height), height: Math.abs(old.height - box.height) });
    } else {
      add({ ...box, x: box.x + Math.min(old.width, box.width), width: Math.abs(old.width - box.width) });
    }
  }
  remaining.forEach(add);
  return regions;
}

import { type BoardNode } from '@searsuite/sear-domain-board';
import { type CoordinatePoint } from '@searsuite/sear-render-context';
import { PositionRect, type PositionRectProps } from '@searsuite/sear-foundation-rect';

/** Corners use a fixed opposite anchor throughout a resize gesture. */
export enum BoardResizeCorner {
  TopLeft = 'top-left',
  TopRight = 'top-right',
  BottomLeft = 'bottom-left',
  BottomRight = 'bottom-right',
}

export const boardResizeCorners = [
  { corner: BoardResizeCorner.TopLeft, x: 0, y: 0 },
  { corner: BoardResizeCorner.TopRight, x: 1, y: 0 },
  { corner: BoardResizeCorner.BottomLeft, x: 0, y: 1 },
  { corner: BoardResizeCorner.BottomRight, x: 1, y: 1 },
] as const;

/** Returns the enclosing rectangle of the selected spatial placements. */
export function boardSelectionBounds(nodes: readonly PositionRectProps[]): PositionRect | undefined {
  const first = nodes[0];
  if (!first) return undefined;
  return nodes
    .slice(1)
    .reduce<PositionRect>(
      (bounds, node) => PositionRect.merge(bounds, new PositionRect(node.x, node.y, node.width, node.height)),
      new PositionRect(first.x, first.y, first.width, first.height),
    );
}

/** Returns a normalized rectangle for a marquee dragged in any direction. */
export function boardMarqueeBounds(start: CoordinatePoint, end: CoordinatePoint): PositionRect {
  return new PositionRect(
    Math.min(start.x, end.x),
    Math.min(start.y, end.y),
    Math.abs(end.x - start.x),
    Math.abs(end.y - start.y),
  );
}

/** Detects a corner using the same positions and view-sized hit tolerance as painting. */
export function hitBoardResizeCorner(
  bounds: PositionRectProps,
  point: CoordinatePoint,
  tolerance: number,
): BoardResizeCorner | undefined {
  let closest: BoardResizeCorner | undefined;
  let distance = Number.POSITIVE_INFINITY;
  for (const { x, y, corner } of boardResizeCorners) {
    const current = Math.hypot(point.x - bounds.x - x * bounds.width, point.y - bounds.y - y * bounds.height);
    if (current <= tolerance && current < distance) {
      closest = corner;
      distance = current;
    }
  }
  return closest;
}

/** Projects a selection's resize onto its original bounds, clamping before corners can cross. */
export function resizeBoardSelection(
  nodes: readonly BoardNode[],
  bounds: PositionRectProps,
  corner: BoardResizeCorner,
  delta: CoordinatePoint,
  proportional: boolean,
): Map<string, PositionRectProps> {
  const handle = boardResizeCorners.find((candidate) => candidate.corner === corner)!;
  const directionX = handle.x === 0 ? -1 : 1;
  const directionY = handle.y === 0 ? -1 : 1;
  const minimum = 24;
  // Preserve small pre-existing placements and guarantee a usable positive size for each member.
  const minX = nodes.reduce((value, node) => Math.max(value, Math.min(1, minimum / node.width)), 0);
  const minY = nodes.reduce((value, node) => Math.max(value, Math.min(1, minimum / node.height)), 0);
  let scaleX = Math.max(minX, 1 + (directionX * delta.x) / bounds.width);
  let scaleY = Math.max(minY, 1 + (directionY * delta.y) / bounds.height);
  if (proportional) {
    const width = bounds.width;
    const height = bounds.height;
    const scale =
      1 + (directionX * delta.x * width + directionY * delta.y * height) / (width * width + height * height);
    scaleX = scaleY = Math.max(minX, minY, scale);
  }
  const anchorX = bounds.x + (1 - handle.x) * bounds.width;
  const anchorY = bounds.y + (1 - handle.y) * bounds.height;
  return new Map(
    nodes.map((node) => [
      node.id,
      {
        x: anchorX + (node.x - anchorX) * scaleX,
        y: anchorY + (node.y - anchorY) * scaleY,
        width: node.width * scaleX,
        height: node.height * scaleY,
      },
    ]),
  );
}

/** Translates every member by the same world-space displacement. */
export function moveBoardSelection(
  nodes: readonly BoardNode[],
  delta: CoordinatePoint,
): Map<string, PositionRectProps> {
  return new Map(
    nodes.map((node) => [
      node.id,
      { x: node.x + delta.x, y: node.y + delta.y, width: node.width, height: node.height },
    ]),
  );
}

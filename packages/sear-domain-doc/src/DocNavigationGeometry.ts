import { type LayoutLine, type LayoutSnapshot } from './DocNavigationSnapshot';
import { docPathsEqual, type DocCursorPos } from './DocTextRange';

/** Resolves navigation against host-supplied measured data. */
export function docCursorToPoint(
  pos: DocCursorPos,
  snapshot: LayoutSnapshot,
): { x: number; y: number; height: number; ascent?: number; descent?: number } {
  const { path, offset } = pos;

  // Find the line that contains `offset` for the given textNodePath.
  let targetLine: LayoutLine | null = null;
  for (const line of snapshot.lines) {
    if (!docPathsEqual(line.textNodePath, path)) continue;
    const lineEnd = getCharTextOffset(line, line.chars.length);
    if (offset >= line.charStartOffset && offset <= lineEnd) {
      targetLine = line;
      // Keep first matching line (cursor at end-of-line stays on current line)
      if (pos.affinity !== 'downstream' || offset < lineEnd) break;
    }
  }

  // Fallback: last line with matching path
  if (!targetLine) {
    for (let i = snapshot.lines.length - 1; i >= 0; i--) {
      if (docPathsEqual(snapshot.lines[i].textNodePath, path)) {
        targetLine = snapshot.lines[i];
        break;
      }
    }
  }

  // Absolute fallback: first line
  if (!targetLine) targetLine = snapshot.lines[0];
  if (!targetLine) return { x: 0, y: 0, height: 14 };

  // Sum widths of chars from the line start up to offset
  const boundaryIndex = targetLine.chars.findIndex((_char, index) => getCharTextOffset(targetLine!, index) >= offset);
  const charsBeforeCursor = boundaryIndex < 0 ? targetLine.chars.length : boundaryIndex;
  const cursorX = targetLine.x + getCursorXOffset(targetLine, charsBeforeCursor);

  return {
    x: cursorX,
    y: targetLine.y,
    height: targetLine.height,
    ...(targetLine.fontDescent !== undefined ? { ascent: targetLine.fontAscent, descent: targetLine.fontDescent } : {}),
  };
}

/** Resolves navigation against host-supplied measured data. */
export function docPointToCursor(px: number, py: number, snapshot: LayoutSnapshot): DocCursorPos {
  if (snapshot.lines.some((line) => line.editable === false)) {
    return docPointToCursor(px, py, { ...snapshot, lines: snapshot.lines.filter((line) => line.editable !== false) });
  }
  if (snapshot.lines.length === 0) {
    return { path: [0, 0], offset: 0 };
  }

  // Rendering and navigation share container boxes; paths associate their text
  // without copying container geometry into each measured fragment.
  let contentPath: readonly number[] | undefined;
  for (const block of snapshot.blocks ?? []) {
    for (const box of block.boxes ?? []) {
      const top = block.rect.y + box.y;
      if (
        box.contentPath &&
        px >= box.x &&
        px < box.x + box.width &&
        py >= top &&
        py < top + box.height &&
        (!contentPath || box.contentPath.length > contentPath.length)
      ) {
        contentPath = box.contentPath;
      }
    }
  }
  if (contentPath) {
    const path = contentPath;
    const lines = snapshot.lines.filter((line) => path.every((index, depth) => line.textNodePath[depth] === index));
    if (lines.length > 0) snapshot = { ...snapshot, lines };
  }

  const lastLine = snapshot.lines[snapshot.lines.length - 1];
  const contentBottom = snapshot.lines.reduce(
    (bottom, line) => Math.max(bottom, line.y - line.fontAscent + line.height),
    Number.NEGATIVE_INFINITY,
  );
  if (py > contentBottom) {
    return { path: [...lastLine.textNodePath], offset: getCharTextOffset(lastLine, lastLine.chars.length) };
  }

  // Prefer the painted font box. With mixed sizes, the nearest baseline can belong to another line.
  let targetLine = snapshot.lines[0];
  let minDist = Number.POSITIVE_INFINITY;
  let inside = false;
  for (const line of snapshot.lines) {
    const top = line.y - line.fontAscent;
    const bottom = line.fontDescent === undefined ? top + line.height : line.y + line.fontDescent;
    const contains = py >= top && py < bottom;
    const dist = Math.abs(line.y - py);
    if ((contains && !inside) || (contains === inside && dist < minDist)) {
      minDist = dist;
      inside = contains;
      targetLine = line;
    }
  }

  // A visual line can contain multiple LayoutLine entries when inline
  // styles split one paragraph into several text nodes. Pick the horizontal
  // segment under the pointer before resolving its character boundary.
  const visualLines = snapshot.lines.filter((line) => line.y === targetLine.y);
  if (visualLines.some((line) => line.chars.some((char) => char.bidiLevel !== undefined))) {
    let nearest = { line: targetLine, index: 0, distance: Number.POSITIVE_INFINITY };
    for (const line of visualLines) {
      for (let index = 0; index <= line.chars.length; index++) {
        const distance = Math.abs(px - line.x - getCursorXOffset(line, index));
        if (distance < nearest.distance) nearest = { line, index, distance };
      }
    }
    return {
      path: [...nearest.line.textNodePath],
      offset: getCharTextOffset(nearest.line, nearest.index),
      ...(nearest.index === 0 &&
      snapshot.lines.some(
        (line) =>
          line !== nearest.line &&
          docPathsEqual(line.textNodePath, nearest.line.textNodePath) &&
          getCharTextOffset(line, line.chars.length) === nearest.line.charStartOffset,
      )
        ? { affinity: 'downstream' as const }
        : {}),
    };
  }
  for (const line of visualLines) {
    const lineEndX = line.x + getCursorXOffset(line, line.chars.length);
    if (px < line.x || px <= lineEndX) {
      targetLine = line;
      break;
    }
    targetLine = line;
  }

  // Find nearest char boundary within the selected visual-line segment.
  for (let i = 0; i < targetLine.chars.length; i++) {
    const start = getCursorXOffset(targetLine, i);
    const end = getCursorXOffset(targetLine, i + 1);
    if (px <= targetLine.x + (start + end) / 2) {
      return {
        path: targetLine.textNodePath,
        offset: getCharTextOffset(targetLine, i),
        ...(i === 0 &&
        snapshot.lines.some(
          (line) =>
            line !== targetLine &&
            docPathsEqual(line.textNodePath, targetLine.textNodePath) &&
            getCharTextOffset(line, line.chars.length) === targetLine.charStartOffset,
        )
          ? { affinity: 'downstream' as const }
          : {}),
      };
    }
  }

  // Clicked past end of line
  return {
    path: targetLine.textNodePath,
    offset: getCharTextOffset(targetLine, targetLine.chars.length),
  };
}

/** Resolves navigation against host-supplied measured data. */
export function findDocNavigationLine(pos: DocCursorPos, snapshot: LayoutSnapshot): number {
  const { path, offset } = pos;
  let best = 0;
  for (let i = 0; i < snapshot.lines.length; i++) {
    const line = snapshot.lines[i];
    if (!docPathsEqual(line.textNodePath, path)) continue;
    const lineEnd = getCharTextOffset(line, line.chars.length);
    if (offset >= line.charStartOffset && offset <= lineEnd) {
      best = i;
      if (pos.affinity !== 'downstream' || offset < lineEnd) break;
    }
  }
  return best;
}

/** Moves one measured visual caret stop in a bidirectional line, when present. */
export function moveDocVisualCursor(
  pos: DocCursorPos,
  snapshot: LayoutSnapshot,
  direction: -1 | 1,
): DocCursorPos | null {
  const current = snapshot.lines[findDocNavigationLine(pos, snapshot)];
  if (!current) return null;
  const fragments = snapshot.lines.filter((line) => line.y === current.y && line.editable !== false);
  if (!fragments.some((line) => line.chars.some((char) => char.bidiLevel !== undefined))) return null;
  const point = docCursorToPoint(pos, snapshot);
  const stops = fragments.flatMap((line) =>
    Array.from({ length: line.chars.length + 1 }, (_, index) => ({
      x: line.x + getCursorXOffset(line, index),
      pos: {
        path: [...line.textNodePath],
        offset: getCharTextOffset(line, index),
        ...(index === 0 && line.charStartOffset > 0 ? { affinity: 'downstream' as const } : {}),
      },
    })),
  );
  const next = stops.filter((stop) => direction * (stop.x - point.x) > 0.01).sort((a, b) => direction * (a.x - b.x))[0];
  if (next) return next.pos;
  const rtlParagraph = (current.chars[0]?.bidiParagraphLevel ?? 0) % 2 === 1;
  const forward = rtlParagraph ? direction === -1 : direction === 1;
  const rows = [...new Set(snapshot.lines.map((line) => line.y))].sort((a, b) => a - b);
  const nextY = rows[rows.indexOf(current.y) + (forward ? 1 : -1)];
  if (nextY === undefined) return pos;
  const target = snapshot.lines.filter((line) => line.y === nextY && line.editable !== false);
  const xs = target.flatMap((line) =>
    Array.from({ length: line.chars.length + 1 }, (_, i) => line.x + getCursorXOffset(line, i)),
  );
  return docPointToCursor(direction === -1 ? Math.max(...xs) : Math.min(...xs), nextY, snapshot);
}

export function getCharTextOffset(line: LayoutLine, index: number): number {
  if (index < line.chars.length) {
    return (
      line.chars[index].textNodeOffset ??
      line.charStartOffset + line.chars.slice(0, index).reduce((sum, char) => sum + char.char.length, 0)
    );
  }
  const last = line.chars[line.chars.length - 1];
  if (last?.textNodeOffset !== void 0) return last.textNodeOffset + last.char.length;
  return line.charStartOffset + line.chars.reduce((sum, char) => sum + char.char.length, 0);
}

export function getCursorXOffset(line: LayoutLine, charCount: number): number {
  const boundedCount = Math.min(Math.max(0, charCount), line.chars.length);
  const boundary = line.cursorXOffsets?.[boundedCount];
  if (boundary !== void 0) return boundary;
  let cursorX = 0;
  for (let i = 0; i < boundedCount; i++) cursorX += line.chars[i].width;
  return cursorX;
}

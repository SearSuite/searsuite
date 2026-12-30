/**
 * Coordinate-based cursor rules and presentation adapters shared by interactive editors.
 *
 * @packageDocumentation
 */
export { CursorToken } from './CursorToken';
export { CursorEngine } from './CursorEngine';
export { ScopedCursorEngine } from './ScopedCursorEngine';
export { HeadlessCursorEngine } from './headless/HeadlessCursorEngine';
export type { CursorClaim, CursorRule } from './CursorRule';
export { CursorPlugin, registerPointerTarget } from './CursorPlugin';
export { PointerPlugin, type PointerHit, type PointerInput, type PointerBinding, type PointerPosition, type PointerTarget } from './PointerPlugin';
export { DragPlugin, dragEdgeDelta, dragThresholdReached, type DragSession } from './DragPlugin';

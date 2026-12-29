/**
 * Portable cursor policies with Web and headless host adapters.
 *
 * @packageDocumentation
 */

export { CursorToken } from './CursorToken';
export { CursorEngine } from './CursorEngine';
export { ScopedCursorEngine } from './ScopedCursorEngine';
export { HeadlessCursorEngine } from './headless/HeadlessCursorEngine';
export {
  CursorRuleKind,
  CursorRulePriority,
  type CursorPosition,
  type CursorRule,
  type RegionCursorRule,
  type TypeCursorRule,
  type PredicateCursorRule,
  type PositionCursorRule,
} from './CursorRule';
export { CursorRegistry } from './CursorRegistry';

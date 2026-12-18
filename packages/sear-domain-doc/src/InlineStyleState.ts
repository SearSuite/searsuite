import { type RichTextInlineStyle, type RichTextInlineStyleRegistry } from './RichTextInlineStyleRegistry';

/** Whether one inline style can be applied, is active, and has a common selected value. */
export interface InlineStyleStatus {
  readonly enabled: boolean;
  readonly active: boolean;
  /** The common selected value, or null when unset or mixed. */
  readonly value: unknown | null;
}

/** Inline style state consumed by document toolbars and other host controls. */
export type InlineStyleState = Readonly<Record<string, InlineStyleStatus>>;

/** Projects selected inline styles for both Doc and embedded editors. */
export function readInlineStyleState(
  styles: readonly (RichTextInlineStyle | undefined)[],
  registry: RichTextInlineStyleRegistry,
): InlineStyleState {
  return Object.fromEntries(
    registry.getMutationKeys().map((key) => [key, readInlineStyleStatus(styles, registry, key)]),
  );
}

export function readInlineStyleStatus(
  styles: readonly (RichTextInlineStyle | undefined)[],
  inlineStyles: RichTextInlineStyleRegistry,
  styleKey: string,
): InlineStyleStatus {
  const enabled = styles.length > 0 && inlineStyles.getMutation(styleKey) !== void 0;
  if (!enabled) return { enabled: false, active: false, value: null };
  const values = styles.map((style) => style?.[styleKey]);
  const first = values[0];
  return {
    enabled,
    active: values.every((value) => value === true),
    value: first !== void 0 && values.every((value) => Object.is(value, first)) ? first : null,
  };
}

export function sameInlineStyleState(left: InlineStyleState, right: InlineStyleState): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((styleKey) => {
    const leftStatus = left[styleKey];
    const rightStatus = right[styleKey];
    return rightStatus !== void 0 && sameInlineStyleStatus(leftStatus, rightStatus);
  });
}

function sameInlineStyleStatus(left: InlineStyleStatus, right: InlineStyleStatus): boolean {
  return left.enabled === right.enabled && left.active === right.active && Object.is(left.value, right.value);
}

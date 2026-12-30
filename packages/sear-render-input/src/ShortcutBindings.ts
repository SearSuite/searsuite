import { type DocNavigationIntent, type DocDeleteIntent } from '@searsuite/sear-domain-commands';
import type { ShortcutEvent } from './KeyboardRouter';

// ---------------------------------------------------------------------------
// Handler interface
// ---------------------------------------------------------------------------

/**
 * Callbacks for all keyboard-shortcut / action-key events that the editor needs
 * to intercept. These are intentionally separate from text composition events
 * (which remain the responsibility of `TextInput`).
 */
export interface ShortcutHandlers {
  /** Semantic block preset from a physical digit key. Only consume installed shortcuts. */
  onTextBlockShortcut?: (digit: number) => boolean;
  /** Optional rich-text Shift+Enter intent, independent of Sheet Enter navigation. */
  onTextLineBreak?: () => void;
  /** Text navigation after host platform key mapping; installed only by text editor views. */
  onTextNavigation?: (intent: DocNavigationIntent) => void;
  /** Semantic text deletion after host platform key mapping. */
  onTextDelete?: (intent: DocDeleteIntent) => void;
  /** Backspace / Delete key, with its deletion direction and word modifier. */
  onDelete?: (direction?: 'backward' | 'forward', byWord?: boolean) => void;
  /** Enter key – commit the current edit. */
  onEnter?: (shiftKey: boolean, primaryModifier?: boolean) => void;
  /** Enters editing while retaining the selected cell's content. */
  onEdit?: () => void;
  /** Escape key – cancel the current edit; return false to leave the key to the host. */
  onEscape?: () => boolean | void;
  /** Escape not handled by a focused host control; return true only when consumed. */
  onUnhandledEscape?: () => boolean;
  /** Cycles the reference at the formula caret through relative and absolute modes. */
  onToggleReference?: () => void;
  /** Move left, forwarding modifiers for selection and extended navigation. */
  onArrowLeft?: (shiftKey: boolean, metaKey: boolean, altKey?: boolean) => void;
  /** Move right, forwarding modifiers for selection and extended navigation. */
  onArrowRight?: (shiftKey: boolean, metaKey: boolean, altKey?: boolean) => void;
  /** Move up, forwarding modifiers for selection and extended navigation. */
  onArrowUp?: (shiftKey: boolean, metaKey: boolean, altKey?: boolean) => void;
  /** Move down, forwarding modifiers for selection and extended navigation. */
  onArrowDown?: (shiftKey: boolean, metaKey: boolean, altKey?: boolean) => void;
  /** Ctrl/Cmd + A – select all content in the editor. */
  onSelectAll?: () => void;
  /** Moves to the start of the active row, or sheet with a primary modifier. */
  onHome?: (primaryModifier: boolean, shiftKey: boolean) => void;
  /** Moves to the last occupied cell of the sheet. */
  onEnd?: (shiftKey: boolean) => void;
  /** Moves the active text caret to the end of its line while editing. */
  onLineEnd?: (shiftKey: boolean) => void;
  /** Moves the active selection by roughly one viewport. */
  onPage?: (direction: -1 | 1, shiftKey: boolean) => void;
  /** Moves the active selection and viewport horizontally by one page. */
  onHorizontalPage?: (direction: -1 | 1, shiftKey: boolean) => void;
  /** Selects the entire active row. */
  onSelectRow?: () => void;
  /** Selects the entire active column. */
  onSelectColumn?: () => void;
  /** Hides the selected rows or columns in a sheet host. */
  onHideRows?: () => void;
  /** Hide the selected columns. */
  onHideColumns?: () => void;
  /** Opens the selected-cell deletion choices. */
  onDeleteCells?: () => void;
  /** Ctrl/Cmd + B - toggle bold text in the active rich-text editor. */
  onToggleBold?: () => void;
  /** Ctrl/Cmd + I - toggle italic text in the active rich-text editor. */
  onToggleItalic?: () => void;
  /** Ctrl/Cmd + U - toggle underlined text in the active rich-text editor. */
  onToggleUnderline?: () => void;
  /** Ctrl/Cmd + Shift + X - toggle strikethrough text in the active rich-text editor. */
  onToggleStrikethrough?: () => void;
  /** Ctrl/Cmd + C - copy the active sheet selection. */
  onCopy?: () => void;
  /** Ctrl/Cmd + X - cut the active sheet selection. */
  onCut?: () => void;
  /** Ctrl/Cmd + V - paste from the host clipboard. */
  onPaste?: (valuesOnly: boolean) => void;
  /** Ctrl/Cmd + D/R - fill the selection from its top row/left column. */
  onFillDown?: () => void;
  /** Fill the selected range from its left edge. */
  onFillRight?: () => void;
  /** Ctrl+' copies the formula above the active cell exactly. */
  onCopyFormulaAbove?: () => void;
  /** Ctrl+; inserts the current date as a static cell value. */
  onInsertCurrentDate?: () => boolean;
  /** Cmd+; inserts the current time as a static cell value. */
  onInsertCurrentTime?: () => boolean;
  /** Tab / Shift+Tab navigation. Return false to leave the key to the host. */
  onTab?: (shiftKey: boolean) => boolean | void;
  /** Alt/Option + Enter – insert a line break (soft enter) inside the cell. */
  onSoftEnter?: () => void;
  /** Increase the active viewport's zoom by one step. */
  onZoomIn?: () => void;
  /** Decrease the active viewport's zoom by one step. */
  onZoomOut?: () => void;
  /** Restore the active viewport's default zoom. */
  onZoomReset?: () => void;
  /** Ctrl/Cmd + Z - undo the latest sheet mutation. */
  onUndo?: () => void;
  /** Ctrl/Cmd + Shift + Z or Ctrl/Cmd + Y - redo the latest undone mutation. */
  onRedo?: () => void;
}

function invoke<Args extends unknown[]>(handler: ((...args: Args) => unknown) | undefined, ...args: Args): boolean {
  return !!handler && handler(...args) !== false;
}

/** Compile the standard bindings requested by one feature. Unbound keys pass through untouched. */
export function createShortcutHandler(handlers: ShortcutHandlers): (event: ShortcutEvent) => boolean {
  const h = Object.freeze({ ...handlers });
  let boundary = false;
  return (event) => {
    const { key, code, text, shiftKey: shift = false, ctrlKey: ctrl = false, metaKey: meta = false, altKey: alt = false } = event;
    const primary = ctrl || meta;
    if (event.fallback) return key === 'Escape' && !!h.onUnhandledEscape?.();
    const navigate = primary || boundary;
    if (!['Shift', 'Meta', 'Control', 'Alt'].includes(key)) boundary = false;
    if (text?.kind === 'navigate' && h.onTextNavigation) return invoke(h.onTextNavigation, text.intent);
    if (text?.kind === 'delete' && h.onTextDelete) return invoke(h.onTextDelete, text.intent);
    if (primary && alt && !shift && code && /^Digit[0-9]$/.test(code)) return !!h.onTextBlockShortcut?.(Number(code[5]));
    if (primary && !alt) {
      const letter = key.toLowerCase();
      if (letter === 'z') return invoke(shift ? h.onRedo : h.onUndo);
      if (letter === 'v') return invoke(h.onPaste, shift);
      if (shift && letter === 'x') return invoke(h.onToggleStrikethrough);
      if (ctrl && !meta && shift && (code === 'Semicolon' || key === ':' || key === ';')) return !!h.onInsertCurrentTime?.();
      if (!shift) {
        if (ctrl && !meta && (code === 'Quote' || key === "'")) return invoke(h.onCopyFormulaAbove);
        if (key === ';' && ctrl !== meta) return !!(ctrl ? h.onInsertCurrentDate : h.onInsertCurrentTime)?.();
        switch (letter) {
          case 'a': return invoke(h.onSelectAll);
          case 'y': return invoke(h.onRedo);
          case 'b': return invoke(h.onToggleBold);
          case 'i': return invoke(h.onToggleItalic);
          case 'u': return invoke(h.onToggleUnderline);
          case 'c': return invoke(h.onCopy);
          case 'x': return invoke(h.onCut);
          case 'd': return invoke(h.onFillDown);
          case 'r': return invoke(h.onFillRight);
          case '+': case '=': return invoke(h.onZoomIn);
          case '-': case '_': return invoke(h.onDeleteCells ?? h.onZoomOut);
          case '0': return invoke(h.onHideColumns ?? h.onZoomReset);
          case '9': return invoke(h.onHideRows);
        }
      }
    }
    if (code === 'Space' && !meta && !alt && ctrl !== shift) return invoke(shift ? h.onSelectRow : h.onSelectColumn);
    switch (key) {
      case 'Home': return !alt && invoke(h.onHome, primary, shift);
      case 'End':
        if (alt) return false;
        if (primary) return invoke(h.onEnd, shift);
        if (h.onLineEnd) return invoke(h.onLineEnd, shift);
        boundary = !!h.onEnd;
        return boundary;
      case 'PageUp': case 'PageDown':
        return !primary && invoke(alt ? h.onHorizontalPage : h.onPage, key === 'PageDown' ? 1 : -1, shift);
      case 'Tab': return !primary && !alt && invoke(h.onTab, shift);
      case 'Backspace': case 'Delete':
        return invoke(h.onDelete, key === 'Delete' ? 'forward' : 'backward', alt);
      case 'Enter':
        if (shift && h.onTextLineBreak) return invoke(h.onTextLineBreak);
        return alt ? invoke(h.onSoftEnter) : invoke(h.onEnter, shift, primary);
      case 'Escape': return invoke(h.onEscape);
      case 'F2': return !primary && !alt && invoke(h.onEdit);
      case 'F4': return !primary && !alt && invoke(h.onToggleReference);
      case 'ArrowLeft': return invoke(h.onArrowLeft, shift, navigate, alt);
      case 'ArrowRight': return invoke(h.onArrowRight, shift, navigate, alt);
      case 'ArrowUp': return invoke(h.onArrowUp, shift, navigate, alt);
      case 'ArrowDown': return invoke(h.onArrowDown, shift, navigate, alt);
      default: return false;
    }
  };
}

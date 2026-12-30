/**
 * Keyboard, pointer, text-input, and composition routing contracts.
 *
 * @packageDocumentation
 */

export { InputManager } from './InputManager';
export { Input } from './Input';

export { TextInput } from './TextInput';
export { type TextInputHandlers } from './TextInputEvent';

export { HeadlessTextInput } from './headless/HeadlessTextInput';

export { KeyboardRouter, type ShortcutEvent, type ShortcutReceiver } from './KeyboardRouter';
export { FocusPlugin, EditorShortcutScope, type FocusContribution, type InputScope } from './FocusPlugin';
export { ShortcutPlugin, type ShortcutContribution } from './ShortcutPlugin';
export { createShortcutHandler, type ShortcutHandlers } from './ShortcutBindings';
export { ClipboardPlugin, type ClipboardContribution } from './ClipboardPlugin';
export { HeadlessKeyboardRouter } from './headless/HeadlessKeyboardRouter';

export { PointerCapture, type PointerCaptureHandlers, type PointerCapturePoint } from './PointerCapture';
export { HeadlessPointerCapture } from './headless/HeadlessPointerCapture';

export { type TextClipboardHandlers, type TextClipboardWritePlan } from './TextClipboardHandlers';

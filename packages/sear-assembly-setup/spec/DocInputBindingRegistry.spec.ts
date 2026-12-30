import { ClipboardPlugin, EditorShortcutScope, FocusPlugin, HeadlessTextInput, ShortcutPlugin } from '@searsuite/sear-render-input';
import { TextInputKind, type TextInputEvent } from '@searsuite/sear-domain-commands';
import { DocInputBindingRegistry } from '../src/doc/DocInputBindingRegistry';

function fixture() {
  const text = new HeadlessTextInput();
  const focus = new FocusPlugin(text);
  const keyboard = new ShortcutPlugin(focus);
  const clipboard = new ClipboardPlugin(focus, keyboard, text);
  focus.initialize();
  keyboard.initialize();
  clipboard.initialize();
  return { registry: new DocInputBindingRegistry(focus, keyboard, clipboard), keyboard, text };
}

describe('DocInputBindingRegistry text stream', () => {
  it('forwards both text phases in order without altering the event', () => {
    const { registry, text } = fixture();
    const first = jest.fn();
    const second = jest.fn();
    const onDelete = jest.fn();
    registry.registerTextHandlers({ onTextInput: first, onDelete });
    registry.registerTextHandlers({ onTextInput: second });
    const events: TextInputEvent[] = [
      { kind: TextInputKind.CompositionUpdate, text: 'zhong', caretOffset: 5 },
      { kind: TextInputKind.CompositionUpdate, text: '', caretOffset: 0 },
      { kind: TextInputKind.Text, text: 'Chinese' },
    ];
    events.forEach((event) => text.dispatchText(event));
    expect(first.mock.calls).toEqual(events.map((event) => [event]));
    expect(second.mock.calls).toEqual(first.mock.calls);
    expect(first.mock.calls[0][0]).toBe(events[0]);
    text.dispatchDelete();
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('releases subscribers independently and clears all remaining bindings', () => {
    const { registry, text } = fixture();
    const first = jest.fn();
    const second = jest.fn();
    const dispose = registry.registerTextHandlers({ onTextInput: first });
    registry.registerTextHandlers({ onTextInput: second });
    dispose();
    dispose();
    text.dispatchText({ kind: TextInputKind.Text, text: 'a' });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    registry.clear();
    text.dispatchText({ kind: TextInputKind.CompositionUpdate, text: 'b', caretOffset: 1 });
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('rejects retained binding writes outside commands after assembly', () => {
    const { registry, text } = fixture();
    const original = jest.fn();
    const replacement = jest.fn();
    const handlers = { onDelete: original };
    const dispose = registry.registerTextHandlers(handlers);
    let executing = false;
    let tearingDown = false;
    registry.enforceCommandBoundary(
      () => executing,
      () => tearingDown,
    );

    handlers.onDelete = replacement;
    text.dispatchDelete();
    expect(original).toHaveBeenCalledTimes(1);
    expect(replacement).not.toHaveBeenCalled();
    expect(() => registry.registerTextHandlers({ onDelete: replacement })).toThrow('editor.commands.run');
    expect(() => dispose()).toThrow('editor.commands.run');
    expect(() => registry.clear()).toThrow('editor.commands.run');
    text.dispatchDelete();
    expect(original).toHaveBeenCalledTimes(2);

    executing = true;
    const disposeCommandBinding = registry.registerTextHandlers({ onDelete: replacement });
    executing = false;
    expect(() => disposeCommandBinding()).toThrow('editor.commands.run');
    tearingDown = true;
    dispose();
    registry.clear();
    disposeCommandBinding();
    expect(() => registry.registerTextHandlers({ onDelete: replacement })).toThrow('destroyed');
  });
});

describe('Doc keyboard extension composition', () => {
  it('forwards semantic intents and all key modifiers without a central handler allowlist', () => {
    const { registry, keyboard } = fixture();
    const onTextNavigation = jest.fn();
    const onTextDelete = jest.fn();
    const onEnter = jest.fn();
    registry.registerKeyboardHandlers({ onTextNavigation, onTextDelete, onEnter });
    const navigation = { direction: 'up', granularity: 'paragraph', shiftKey: true } as const;
    const deletion = { direction: 'forward', granularity: 'word' } as const;
    keyboard.dispatch({ key: 'ArrowUp', text: { kind: 'navigate', intent: navigation } });
    keyboard.dispatch({ key: 'Delete', text: { kind: 'delete', intent: deletion } });
    keyboard.dispatch({ key: 'Enter', ctrlKey: true, shiftKey: true });
    expect(onTextNavigation).toHaveBeenCalledWith(navigation);
    expect(onTextDelete).toHaveBeenCalledWith(deletion);
    expect(onEnter).toHaveBeenCalledWith(true, true);
    expect(keyboard.dispatch({ key: 'Tab' })).toBe(false);
  });
  it('forwards a declined editor-wide action to the active embedded owner', () => {
    const { registry, keyboard } = fixture();
    const editorEscape = jest.fn(() => false);
    const embeddedEscape = jest.fn(() => true);
    registry.registerKeyboardHandlers({ onEscape: editorEscape }, { scope: EditorShortcutScope, priority: 300 });
    registry.registerEmbeddedInputOwner({ isActive: () => true, keyboard: { onEscape: embeddedEscape } });
    expect(keyboard.dispatch({ key: 'Escape' })).toBe(true);
    expect(embeddedEscape).toHaveBeenCalledTimes(1);
    editorEscape.mockReturnValue(true);
    expect(keyboard.dispatch({ key: 'Escape' })).toBe(true);
    expect(embeddedEscape).toHaveBeenCalledTimes(1);
  });

  it('gives an editor-wide gesture first refusal before focused selection handling', () => {
    const { registry, keyboard } = fixture();
    const focusedEscape = jest.fn(() => true);
    const editorEscape = jest.fn(() => true);
    registry.registerKeyboardHandlers({ onEscape: focusedEscape });
    registry.registerKeyboardHandlers({ onEscape: editorEscape }, { scope: EditorShortcutScope, priority: 300 });
    expect(keyboard.dispatch({ key: 'Escape' })).toBe(true);
    expect(focusedEscape).not.toHaveBeenCalled();
    editorEscape.mockReturnValue(false);
    expect(keyboard.dispatch({ key: 'Escape' })).toBe(true);
    expect(focusedEscape).toHaveBeenCalledTimes(1);
  });

  it('routes focused content to the embedded owner while keeping editor-wide shortcuts available', () => {
    const { registry, keyboard, text } = fixture();
    const docText = jest.fn();
    const embeddedText = jest.fn();
    const docEnter = jest.fn();
    const embeddedEnter = jest.fn();
    const editorZoom = jest.fn();
    const embeddedZoom = jest.fn();
    const onEdit = jest.fn();
    let active = false;
    registry.registerTextHandlers({ onTextInput: docText });
    registry.registerKeyboardHandlers({ onEnter: docEnter });
    const disposeZoom = registry.registerKeyboardHandlers({ onZoomIn: editorZoom }, { scope: EditorShortcutScope, priority: 300 });
    const dispose = registry.registerEmbeddedInputOwner({
      isActive: () => active,
      text: { onTextInput: embeddedText },
      keyboard: { onEnter: embeddedEnter, onEdit, onZoomIn: embeddedZoom },
    });
    const event = { kind: TextInputKind.Text, text: 'input' } as const;
    text.dispatchText(event);
    keyboard.dispatch({ key: 'Enter' });
    keyboard.dispatch({ key: '+', ctrlKey: true });
    active = true;
    text.dispatchText(event);
    keyboard.dispatch({ key: 'Enter' });
    keyboard.dispatch({ key: 'F2' });
    keyboard.dispatch({ key: '+', ctrlKey: true });
    expect(docText).toHaveBeenCalledTimes(1);
    expect(embeddedText).toHaveBeenCalledWith(event);
    expect(docEnter).toHaveBeenCalledTimes(1);
    expect(embeddedEnter).toHaveBeenCalledTimes(1);
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(editorZoom).toHaveBeenCalledTimes(2);
    expect(embeddedZoom).not.toHaveBeenCalled();
    disposeZoom();
    keyboard.dispatch({ key: '+', ctrlKey: true });
    expect(embeddedZoom).toHaveBeenCalledTimes(1);
    dispose();
    expect(registry.hasEmbeddedInputOwner()).toBe(false);
    expect(keyboard.dispatch({ key: 'F2' })).toBe(false);
    text.dispatchText(event);
    expect(docText).toHaveBeenCalledTimes(2);
  });

  it('removes independent actions without restoring already released bindings', () => {
    const { registry, keyboard } = fixture();
    const first = jest.fn();
    const second = jest.fn();
    const releaseFirst = registry.registerKeyboardHandlers({ onEnter: first });
    const releaseSecond = registry.registerKeyboardHandlers({ onEnter: second });
    releaseFirst();
    keyboard.dispatch({ key: 'Enter' });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(false, false);
    releaseSecond();
    expect(keyboard.dispatch({ key: 'Enter' })).toBe(false);
    registry.clear();
  });
});

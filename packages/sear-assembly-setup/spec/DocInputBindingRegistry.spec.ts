import { TextInputKind, type TextInputEvent } from '@searsuite/sear-domain-commands';
import { DocInputBindingRegistry } from '../src/doc/DocInputBindingRegistry';
import { DocKeyboardHandlerScope } from '../src/doc/DocViewCapabilities';

describe('DocInputBindingRegistry text stream', () => {
  it('forwards both text phases in order without altering the event', () => {
    const registry = new DocInputBindingRegistry();
    const first = jest.fn();
    const second = jest.fn();
    const onDelete = jest.fn();
    registry.registerTextHandlers({ onTextInput: first, onDelete });
    registry.registerTextHandlers({ onTextInput: second });
    const handlers = registry.createTextHandlers();
    const events: TextInputEvent[] = [
      { kind: TextInputKind.CompositionUpdate, text: 'zhong', caretOffset: 5 },
      { kind: TextInputKind.CompositionUpdate, text: '', caretOffset: 0 },
      { kind: TextInputKind.Text, text: 'Chinese' },
    ];
    events.forEach((event) => handlers.onTextInput?.(event));
    expect(first.mock.calls).toEqual(events.map((event) => [event]));
    expect(second.mock.calls).toEqual(first.mock.calls);
    expect(first.mock.calls[0][0]).toBe(events[0]);
    handlers.onDelete?.();
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('releases subscribers independently and clears all remaining bindings', () => {
    const registry = new DocInputBindingRegistry();
    const first = jest.fn();
    const second = jest.fn();
    const dispose = registry.registerTextHandlers({ onTextInput: first });
    registry.registerTextHandlers({ onTextInput: second });
    const handlers = registry.createTextHandlers();
    dispose();
    dispose();
    handlers.onTextInput?.({ kind: TextInputKind.Text, text: 'a' });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    registry.clear();
    handlers.onTextInput?.({ kind: TextInputKind.CompositionUpdate, text: 'b', caretOffset: 1 });
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('rejects retained binding writes outside commands after assembly', () => {
    const registry = new DocInputBindingRegistry();
    const original = jest.fn();
    const replacement = jest.fn();
    const handlers = { onDelete: original };
    const dispose = registry.registerTextHandlers(handlers);
    const dispatch = registry.createTextHandlers();
    let executing = false;
    let tearingDown = false;
    registry.enforceCommandBoundary(
      () => executing,
      () => tearingDown,
    );

    handlers.onDelete = replacement;
    dispatch.onDelete?.();
    expect(original).toHaveBeenCalledTimes(1);
    expect(replacement).not.toHaveBeenCalled();
    expect(() => registry.registerTextHandlers({ onDelete: replacement })).toThrow('editor.commands.run');
    expect(() => dispose()).toThrow('editor.commands.run');
    expect(() => registry.clear()).toThrow('editor.commands.run');
    dispatch.onDelete?.();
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
    const registry = new DocInputBindingRegistry();
    const onTextNavigation = jest.fn();
    const onTextDelete = jest.fn();
    const onEnter = jest.fn();
    registry.registerKeyboardHandlers({ onTextNavigation, onTextDelete, onEnter });
    const bindings = registry.createKeyboardHandlers();
    const navigation = { direction: 'up', granularity: 'paragraph', shiftKey: true } as const;
    const deletion = { direction: 'forward', granularity: 'word' } as const;
    bindings.onTextNavigation?.(navigation);
    bindings.onTextDelete?.(deletion);
    bindings.onEnter?.(true, true);
    expect(onTextNavigation).toHaveBeenCalledWith(navigation);
    expect(onTextDelete).toHaveBeenCalledWith(deletion);
    expect(onEnter).toHaveBeenCalledWith(true, true);
    expect(bindings.onTab).toBeUndefined();
  });
  it('forwards a declined editor-wide action to the active embedded owner', () => {
    const registry = new DocInputBindingRegistry();
    const editorEscape = jest.fn(() => false);
    const embeddedEscape = jest.fn(() => true);
    registry.registerKeyboardHandlers({ onEscape: editorEscape }, DocKeyboardHandlerScope.Editor);
    registry.registerEmbeddedInputOwner({ isActive: () => true, keyboard: { onEscape: embeddedEscape } });
    const handlers = registry.createKeyboardHandlers();
    expect(handlers.onEscape?.()).toBe(true);
    expect(embeddedEscape).toHaveBeenCalledTimes(1);
    editorEscape.mockReturnValue(true);
    expect(handlers.onEscape?.()).toBe(true);
    expect(embeddedEscape).toHaveBeenCalledTimes(1);
  });

  it('gives an editor-wide gesture first refusal before focused selection handling', () => {
    const registry = new DocInputBindingRegistry();
    const focusedEscape = jest.fn(() => true);
    const editorEscape = jest.fn(() => true);
    registry.registerKeyboardHandlers({ onEscape: focusedEscape });
    registry.registerKeyboardHandlers({ onEscape: editorEscape }, DocKeyboardHandlerScope.Editor);
    const handlers = registry.createKeyboardHandlers();
    expect(handlers.onEscape?.()).toBe(true);
    expect(focusedEscape).not.toHaveBeenCalled();
    editorEscape.mockReturnValue(false);
    expect(handlers.onEscape?.()).toBe(true);
    expect(focusedEscape).toHaveBeenCalledTimes(1);
  });

  it('routes focused content to the embedded owner while keeping editor-wide shortcuts available', () => {
    const registry = new DocInputBindingRegistry();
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
    const disposeZoom = registry.registerKeyboardHandlers({ onZoomIn: editorZoom }, DocKeyboardHandlerScope.Editor);
    const dispose = registry.registerEmbeddedInputOwner({
      isActive: () => active,
      text: { onTextInput: embeddedText },
      keyboard: { onEnter: embeddedEnter, onEdit, onZoomIn: embeddedZoom },
    });
    const text = registry.createTextHandlers();
    const keyboard = registry.createKeyboardHandlers();
    const event = { kind: TextInputKind.Text, text: 'input' } as const;
    text.onTextInput?.(event);
    keyboard.onEnter?.(false);
    keyboard.onZoomIn?.();
    active = true;
    text.onTextInput?.(event);
    keyboard.onEnter?.(false);
    keyboard.onEdit?.();
    keyboard.onZoomIn?.();
    expect(docText).toHaveBeenCalledTimes(1);
    expect(embeddedText).toHaveBeenCalledWith(event);
    expect(docEnter).toHaveBeenCalledTimes(1);
    expect(embeddedEnter).toHaveBeenCalledTimes(1);
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(editorZoom).toHaveBeenCalledTimes(2);
    expect(embeddedZoom).not.toHaveBeenCalled();
    disposeZoom();
    keyboard.onZoomIn?.();
    expect(embeddedZoom).toHaveBeenCalledTimes(1);
    dispose();
    expect(registry.hasEmbeddedInputOwner()).toBe(false);
    expect(registry.createKeyboardHandlers().onEdit).toBeUndefined();
    text.onTextInput?.(event);
    expect(docText).toHaveBeenCalledTimes(2);
  });

  it('publishes capability changes and disposes independent registrations', () => {
    const registry = new DocInputBindingRegistry();
    const changed = jest.fn();
    const unobserve = registry.observeKeyboardBindings(changed);
    const first = jest.fn(),
      second = jest.fn();
    const disposeFirst = registry.registerKeyboardHandlers({ onTextNavigation: first });
    const bindings = registry.createKeyboardHandlers();
    const disposeSecond = registry.registerKeyboardHandlers({ onTextNavigation: second });
    disposeFirst();
    const intent = { direction: 'right' } as const;
    bindings.onTextNavigation?.(intent);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(intent);
    disposeSecond();
    expect(registry.createKeyboardHandlers().onTextNavigation).toBeUndefined();
    expect(changed).toHaveBeenCalledTimes(4);
    unobserve();
    registry.clear();
    expect(changed).toHaveBeenCalledTimes(4);
  });
});

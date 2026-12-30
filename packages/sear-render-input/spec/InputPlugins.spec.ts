import { TextInputKind } from '@searsuite/sear-domain-commands';
import {
  ClipboardPlugin, EditorShortcutScope, FocusPlugin, HeadlessKeyboardRouter, HeadlessTextInput,
  ShortcutPlugin, type TextClipboardHandlers,
} from '../src';

function fixture() {
  const router = new HeadlessKeyboardRouter();
  let native: TextClipboardHandlers | undefined;
  const stopClipboard = jest.fn(() => { native = undefined; });
  class Input extends HeadlessTextInput {
    public override subscribeClipboard(handlers: TextClipboardHandlers) {
      native = handlers;
      return stopClipboard;
    }
  }
  const input = new Input();
  const focus = new FocusPlugin(input);
  const shortcuts = new ShortcutPlugin(focus, router);
  const clipboard = new ClipboardPlugin(focus, shortcuts, input);
  focus.initialize();
  shortcuts.initialize();
  clipboard.initialize();
  return {
    router, input, focus, shortcuts, clipboard, native: () => native, stopClipboard,
    destroy() { clipboard.dispose(); shortcuts.dispose(); focus.dispose(); },
  };
}

test('custom shortcuts honor priority, conditional focus, fallthrough and release order', () => {
  const f = fixture();
  const first = jest.fn(() => true);
  const second = jest.fn(() => true);
  const escape = jest.fn(() => false);
  const modal = jest.fn(() => true);
  let enabled = true;
  const remove = f.shortcuts.register({ key: 'action', priority: 10, handle: first });
  const restore = f.shortcuts.register({ key: 'action', priority: 10, handle: second, when: () => enabled });
  f.shortcuts.register({ key: 'modal', scope: 'modal', priority: 20, handle: modal });
  f.shortcuts.register({ key: 'cancel', scope: EditorShortcutScope, priority: 50, handle: escape });
  const event = { key: 'F8' };
  expect(f.router.dispatch(event)).toBe(true);
  expect(second).toHaveBeenCalledWith(event);
  expect(first).not.toHaveBeenCalled();
  const close = f.focus.register({ key: 'modal', priority: 100 });
  expect(f.router.dispatch(event)).toBe(true);
  expect(modal).toHaveBeenCalledTimes(1);
  expect(escape).toHaveBeenCalledTimes(2);
  close();
  enabled = false;
  expect(f.router.dispatch(event)).toBe(false);
  remove();
  restore();
  expect(f.router.dispatch(event)).toBe(false);
  f.destroy();
  expect(f.router.dispatch(event)).toBe(false);
  expect(escape).toHaveBeenCalledTimes(4);
});

test('active scope exclusively owns composition, native clipboard, shortcut paste and cut completion', () => {
  const f = fixture();
  const data = { formats: { 'text/plain': 'cell' } };
  const commit = jest.fn();
  const cancel = jest.fn();
  const paste = jest.fn();
  const typing = jest.fn();
  const main = jest.fn();
  const child = Symbol('embedded');
  let active = true;
  f.focus.registerText('document', { onTextInput: main });
  f.focus.register({ key: child, priority: 20, when: () => active, text: { onTextInput: typing } });
  f.clipboard.register({
    key: 'document', priority: 0, handlers: { onCopy: () => null },
  });
  f.clipboard.register({
    key: 'table', priority: 10, scope: child,
    handlers: {
      onCopy: () => data,
      onCut: () => ({ data, commit, cancel }),
      capturePasteFormat: () => ({ type: 'application/custom', isCurrent: () => true }),
    },
    shortcuts: { onPaste: paste },
  });
  const event = { kind: TextInputKind.CompositionUpdate, text: 'a', caretOffset: 1 } as const;
  f.input.dispatchText(event);
  expect(typing).toHaveBeenCalledWith(event);
  expect(main).not.toHaveBeenCalled();
  expect(f.native()!.onCopy!()).toBe(data);
  expect(f.router.dispatch({ key: 'v', ctrlKey: true, shiftKey: true })).toBe(true);
  expect(paste).toHaveBeenCalledWith(true, expect.any(Function));
  const isCurrent = paste.mock.calls[0][1];
  expect(isCurrent()).toBe(true);
  const cut = f.native()!.onCut!()!;
  const request = f.native()!.capturePasteFormat!()!;
  active = false;
  expect(isCurrent()).toBe(false);
  f.input.dispatchText(event);
  expect(main).toHaveBeenCalledWith(event);
  expect(request.isCurrent()).toBe(false);
  expect(f.native()!.accepts!('onCut')).toBe(false);
  cut.commit();
  cut.cancel?.();
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(commit).not.toHaveBeenCalled();
  expect(f.native()!.onCopy!()).toBeNull();
  expect(f.router.dispatch({ key: 'v', ctrlKey: true })).toBe(false);
  f.destroy();
  f.destroy();
  expect(f.stopClipboard).toHaveBeenCalledTimes(1);
  expect(f.native()).toBeUndefined();
  f.input.dispatchText(event);
  expect(main).toHaveBeenCalledTimes(1);
});

test('input contribution writes and releases respect the host registration boundary', () => {
  const f = fixture();
  const remove = f.focus.register({ key: 'editor', priority: 1 });
  const release = f.shortcuts.bind('editor', 1, { onEnter: jest.fn() });
  const stop = f.clipboard.register({ key: 'editor', priority: 1, handlers: {} });
  let sealed = true;
  for (const plugin of [f.focus, f.shortcuts, f.clipboard]) {
    plugin.enforceRegistrationBoundary(() => { if (sealed) throw new Error('sealed'); });
  }
  for (const dispose of [remove, release, stop]) expect(dispose).toThrow('sealed');
  expect(f.focus.active).toBe('editor');
  sealed = false;
  remove();
  release();
  stop();
  f.destroy();
});

test('a second presentation cannot replace a live keyboard subscription', () => {
  const f = fixture();
  const receiver = jest.fn(() => true);
  f.shortcuts.register({ key: 'main', priority: 1, handle: receiver });
  expect(() => f.router.subscribe(() => false)).toThrow(/already bound/);
  expect(f.router.dispatch({ key: 'F7' })).toBe(true);
  f.destroy();
  const stale = f.router.subscribe(receiver);
  stale();
  const detach = f.router.subscribe(receiver);
  stale();
  f.router.startListener();
  expect(f.router.dispatch({ key: 'F7' })).toBe(true);
  expect(receiver).toHaveBeenCalledTimes(2);
  detach();
  f.router.stopListener();
});

test('disposed input plugins cannot acquire new contributions or reconnect adapters', () => {
  const f = fixture();
  f.destroy();
  expect(() => f.focus.register({ key: 'field', priority: 1 })).toThrow(/disposed/);
  expect(() => f.focus.registerText('field', {})).toThrow(/disposed/);
  expect(() => f.shortcuts.bind('field', 1, {})).toThrow(/disposed/);
  expect(() => f.clipboard.register({ key: 'field', priority: 1, handlers: {} })).toThrow(/disposed/);
  expect(f.native()).toBeUndefined();
  expect(f.shortcuts.dispatch({ key: 'a' })).toBe(false);
});

test('explicit clipboard actions use the shortcut owner and ignore stale paste errors', () => {
  const f = fixture();
  const copy = jest.fn();
  const cut = jest.fn();
  const paste = jest.fn();
  const onError = jest.fn();
  const remove = f.clipboard.register({
    key: 'grid', priority: 1, handlers: {},
    shortcuts: { onCopy: copy, onCut: cut, onPaste: paste },
  });
  expect(f.clipboard.invoke('copy')).toBe(true);
  expect(f.clipboard.invoke('cut')).toBe(true);
  expect(f.clipboard.invoke('paste', { valuesOnly: true, onError })).toBe(true);
  expect(paste).toHaveBeenCalledWith(true, expect.any(Function), expect.any(Function));
  const [, current, fail] = paste.mock.calls[0];
  expect(current()).toBe(true);
  fail('bounds');
  expect(onError).toHaveBeenCalledWith('bounds');
  const close = f.focus.register({ key: 'dialog', priority: 100 });
  expect(copy.mock.calls[0][0]()).toBe(false);
  expect(cut.mock.calls[0][0]()).toBe(false);
  expect(current()).toBe(false);
  expect(f.clipboard.invoke('paste')).toBe(false);
  fail('stale');
  close();
  remove();
  fail('removed');
  expect(onError).toHaveBeenCalledTimes(1);
  expect(f.clipboard.invoke('paste')).toBe(false);
  f.destroy();
});

# @searsuite/sear-render-input

Sheet, Doc, Board and Base presentations each install one `FocusPlugin`, `ShortcutPlugin` and `ClipboardPlugin` through dependency injection. Feature plugins resolve them by their static `symbol` during assembly. Platform adapters deliver native events to the presentation. A host can also drive a headless input adapter explicitly.

## Focus and shortcuts

`FocusPlugin.register` declares an input scope by key, priority and optional `when` predicate. The highest active scope owns text and composition. Its optional `onBeforeInput` handler returns true to block a cancelable native insertion for a selected non-text feature. Without an active owner, `registerText` subscribers receive the text stream. A shortcut without a scope belongs to that same default content. Use `EditorShortcutScope` for actions that must also work inside embedded content.

`ShortcutPlugin.register` accepts a normalized key event handler. Return `true` only when the action was handled. Otherwise the next eligible rule or the native host can take the event. `ShortcutPlugin.bind` provides standard bindings for features that share keyboard conventions, including platform-specific text navigation and deletion.

```ts
const panel = Symbol('panel');
const releaseFocus = focus.register({ key: panel, priority: 100, when: isPanelOpen });
const releaseKeys = shortcuts.register({
  key: 'close-panel',
  priority: 100,
  scope: panel,
  handle: event => event.key === 'Escape' && closePanel(),
});
```

Held shortcuts can register a `release` callback. The router delivers keyup and host blur to release handlers even after a focus change. Each feature checks whether it owns the held key before ending its gesture. These notifications leave the native event available to the host.

Each registration returns an independent disposer. Higher priorities run first. At equal priority the most recent registration wins. Reusing a key temporarily shadows its previous registration. Release the contributions during teardown. Once assembly is sealed, changes must respect the editor's command boundary.

## Clipboard

`ClipboardPlugin.register` associates native handlers and optional keyboard shortcuts with one scope. Toolbars and menus call `clipboard.invoke("copy")`, `clipboard.invoke("cut")` or `clipboard.invoke("paste", { valuesOnly, onError })` to reach the same scoped handlers as shortcuts. Each feature defines its own formats and invokes its editor commands. The host commits a cut only after all formats have been written and ownership still matches. For asynchronous shortcut reads and writes, check the supplied `isCurrent()` before applying a result. An embedding presentation can forward native clipboard events to the child's `ClipboardPlugin.input`.

[API reference](https://searsuite.com/docs/ref/#sear-render-input) · [Repository](https://github.com/SearSuite/searsuite/tree/main/packages/sear-render-input)

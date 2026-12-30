# @searsuite/sear-render

Composes public rendering contexts, nodes, strategies, and registries.

## Presentation plugins

The interactive Doc, Sheet, Board and BaseBook editors provide one `ActionPlugin`, `ThemePlugin`, `I18nPlugin` and `OverlayPlugin` per presentation. Import these classes from `@searsuite/sear-render`. Inject each service by its static `symbol` into a feature registered through `presentationPlugins`. Register contributions during initialization and return their disposers with the feature's cleanup.

For example, a feature with injected `theme`, `i18n` and `overlays` can register a menu in its `onInitialize` method.

```ts
const key = this.key.key;
const releaseTheme = theme.register({
  key, priority: 0, tokens: { 'report.menu.fill': '#ffffff' },
});
const releaseMessages = i18n.register({
  key, priority: 0,
  messages: { en: { 'report.menu.title': 'Reports' }, zh: { 'report.menu.title': '报表' } },
});
const releaseMenu = overlays.register({
  key, priority: 100,
  onClose: () => this.hidePanel(),
  restoreFocus: () => this.focusButton(),
});
return () => {
  releaseMenu();
  releaseMessages();
  releaseTheme();
};
```

Read `theme.token('report.menu.fill')` and `i18n.text('report.menu.title')` when rendering. A host can contribute a higher-priority palette under its own key and select a language with `i18n.register({ key: 'host', priority: 10, locale: 'zh-CN' })`. Messages fall back from the exact locale to its parent languages and then English. Pass values such as `{ count: 3 }` as the second argument to substitute `{count}` in a message. These settings affect the editor UI and leave document formats and formula locales unchanged.

Inject `PresentationCommandBus` from `@searsuite/sear-assembly-commands`. Run `commands.run(OpenOverlayCommand, key)` when showing the panel and `commands.run(CloseOverlayCommand, { key, restoreFocus: true })` to dismiss it. The active panel has the highest priority, with the latest open winning ties. Escape cancels only that panel. Run `commands.run(CancelOverlayCommand, key)` to cancel only if the expected owner is still active. The view uses `placeOverlay(anchor, panelSize, viewportSize)` for placement and owns the panel's rendering and removal.

Panels own input while open by default. A non-modal feature such as Find can pass an `ownsFocus` predicate to `overlays.register`. While the predicate returns false and no other panel owns input, the grid receives text and shortcuts. Escape still dismisses the top panel.

## Sheet and Doc selection

Sheet selection outlines use interior rectangle strokes in both standalone and embedded views. Header emphasis bars align with these strokes at the grid edge. The row, column, and corner views consume the shared header palette and native document tables use the same default palette, font and triangular select-all marker.

`SheetAxisReorderView` assembles the shared `SheetRangeDrag` controller for a host-owned structural selection. Complete-axis gestures in Sheet and native Doc tables use `AxisReorderDrag` for capture, measured insertion boundaries, edge scrolling, cancellation and release-only mutation. The host projects pointer coordinates and geometry, invalidates its guide and dispatches its own typed move command. Sheet continues to use its cursor rules and `SheetHighlightView`. Both presentations use the shared drag-guide painter.

[API reference](https://searsuite.com/docs/ref/#sear-render)

## Repository

Repository: [searsuite/packages/sear-render](https://github.com/SearSuite/searsuite/tree/main/packages/sear-render).

## Actions

Inject `ActionPlugin` by its static symbol. A contribution supplies a stable key, priority, label and a handler that dispatches the feature's typed command. Optional predicates determine visibility, availability and checked state. Use localized label functions for controls that must follow locale changes.

```ts
const release = actions.register({
  key: 'document.export',
  group: 'file',
  priority: 20,
  label: () => i18n.text('document.export'),
  enabled: () => queries.run(CanExportQuery, undefined),
  run: () => { commands.run(ExportDocumentCommand, undefined); },
});
```

Use `queries.run(ReadPresentationActionsQuery, 'file')` for public menu metadata. Private symbol actions stay local. Call `actions.invoke('document.export')` from an injected feature to check the current predicates and dispatch. Release the registration during teardown. Newer registrations shadow older entries with the same key until released.

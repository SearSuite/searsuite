import { type ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { type SheetCommandBus, type SheetQueryRegistry } from '@searsuite/sear-assembly-commands';
import { type SheetPresentationContext } from '@searsuite/sear-assembly-core';
import { type Container, Scope } from '@searsuite/sear-foundation-di';
import { SheetClipboardContribution, type EmbeddedSheetPluginContribution } from '@searsuite/sear-assembly-sheet-kernel';
import { SheetClipboardCodecSymbol, SheetClipboardPasteModeSymbol, SheetPasteMode } from '@searsuite/sear-plugin-clipboard';
import { type ViewExtension } from '@searsuite/sear-render-event-engine';
import { SheetGridPointerView, SheetHeaderHighlightView, SheetResizeView, SheetHighlightView, SheetAxisReorderView } from '@searsuite/sear-render';
import { type CellProperties } from '@searsuite/sear-render-registry';
import { DocTableClipboardCodec } from '@searsuite/sear-assembly-doc';

/** A Sheet view that can use the shared presentation context in any host. */
export interface EmbeddedSheetView extends ViewExtension<SheetPresentationContext, CellProperties> {
  cancelInteraction?(): boolean;
  registerCommands?(commands: SheetCommandBus): void;
  registerQueries?(queries: SheetQueryRegistry): void;
  registerObservations?(observations: ObservationRegistry): void;
}

/** Editor-local DI implementation for one embedded Sheet view. */
export interface EmbeddedSheetViewImplementation {
  new (...args: never[]): EmbeddedSheetView;
  readonly symbol: symbol;
  registerServices?(context: { readonly container: Container }): void;
}

/** The default optional view contributions installed by the embedded Sheet assembly. */
export const DefaultEmbeddedSheetViews: readonly EmbeddedSheetViewImplementation[] = Object.freeze([
  SheetGridPointerView,
  SheetResizeView,
  SheetHeaderHighlightView,
  SheetHighlightView,
  SheetAxisReorderView,
]);

/** Allows a host to select the view implementations independently of its table renderer. */
export const EmbeddedSheetViewExtensionsSymbol = Symbol('EmbeddedSheetViewExtensions');

/** Optional business owners selected by the default Doc table composition. */
export const DefaultEmbeddedSheetPlugins: readonly EmbeddedSheetPluginContribution[] = Object.freeze([
  {
    ...SheetClipboardContribution,
    registerServices(context) {
      context.container.register(SheetClipboardCodecSymbol, DocTableClipboardCodec, Scope.Singleton);
      context.container.registerInstance(SheetClipboardPasteModeSymbol, SheetPasteMode.ContentAndOwnerFormats);
      SheetClipboardContribution.registerServices?.(context);
    },
  },
]);

/** Host-selected additional Sheet state owners for embedded tables. */
export const EmbeddedSheetPluginsSymbol = Symbol('EmbeddedSheetPlugins');

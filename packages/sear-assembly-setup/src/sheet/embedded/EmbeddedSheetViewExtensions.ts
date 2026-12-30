import type { PluginImplementation } from '@searsuite/sear-assembly-plugin';
import { type ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { type SheetCommandBus, type SheetQueryRegistry } from '@searsuite/sear-assembly-commands';
import { type SheetPresentationContext } from '@searsuite/sear-assembly-core';
import { Scope } from '@searsuite/sear-foundation-di';
import { SheetClipboardContribution, type EmbeddedSheetPluginContribution } from '@searsuite/sear-assembly-sheet-kernel';
import { SheetClipboardCodecSymbol, SheetClipboardPasteModeSymbol, SheetPasteMode } from '@searsuite/sear-plugin-clipboard';
import { type ViewExtension } from '@searsuite/sear-render-event-engine';
import { SheetGridPointerView, SheetHeaderHighlightView, SheetResizeView, SheetHighlightView, SheetAxisReorderView } from '@searsuite/sear-render';
import { type CellProperties } from '@searsuite/sear-render-registry';
import { DocTableClipboardCodec } from '@searsuite/sear-assembly-doc';

/** A Sheet view that can use the shared presentation context in any host. */
export interface EmbeddedSheetView extends ViewExtension<SheetPresentationContext, CellProperties> {
  /** Cancel a pending interaction and report whether it was handled. */
  cancelInteraction?(): boolean;
  /** Register commands scoped to this embedded Sheet. */
  registerCommands?(commands: SheetCommandBus): void;
  /** Expose read-only projections of this embedded Sheet view. */
  registerQueries?(queries: SheetQueryRegistry): void;
  /** Register subscriptions owned by this embedded Sheet view. */
  registerObservations?(observations: ObservationRegistry): void;
}

/** Editor-local DI implementation for one embedded Sheet view. */
export type EmbeddedSheetViewImplementation = PluginImplementation<EmbeddedSheetView>;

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

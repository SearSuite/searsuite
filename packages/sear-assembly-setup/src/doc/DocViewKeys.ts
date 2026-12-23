import { PluginKey } from '@searsuite/sear-assembly-plugin';

/** Independent identities for document presentation contributions. */
export const DocContentViewKey = new PluginKey('DocContentView');
/** Explicit full content-layout invalidation independent of the installed document views. */
export const DocLayoutProjectionKey = new PluginKey('DocLayoutProjection');
/** Redraws the viewport from existing layout geometry for a transient scene projection. */
export const DocSceneProjectionKey = new PluginKey('DocSceneProjection');
export const DocSelectionViewKey = new PluginKey('DocSelectionView');
export const DocCaretViewKey = new PluginKey('DocCaretView');
export const DocCompositionViewKey = new PluginKey('DocCompositionView');

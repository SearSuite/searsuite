import { PluginKey } from '@searsuite/sear-assembly-plugin';

/** Independent identities for document presentation contributions. */
export const DocContentViewKey = new PluginKey('DocContentView');
/** Explicit full content-layout invalidation independent of the installed document views. */
export const DocLayoutProjectionKey = new PluginKey('DocLayoutProjection');
export const DocSelectionViewKey = new PluginKey('DocSelectionView');
export const DocCaretViewKey = new PluginKey('DocCaretView');
export const DocCompositionViewKey = new PluginKey('DocCompositionView');

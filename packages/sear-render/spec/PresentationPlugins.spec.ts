import { PresentationCommandBus } from '@searsuite/sear-assembly-commands';
import { EditorLifecycleStack, installPresentationPlugin } from '@searsuite/sear-assembly-plugin';
import { Container } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { FocusPlugin, ShortcutPlugin } from '@searsuite/sear-render-input';
import {
  CancelOverlayCommand, CloseOverlayCommand, I18nPlugin, OpenOverlayCommand,
  OverlayPlugin, ThemePlugin, placeOverlay,
} from '../src';

function createPresentation() {
  const container = new Container();
  const lifecycle = new EditorLifecycleStack();
  lifecycle.add(() => container.reset());
  const commands = new PresentationCommandBus({ warn: jest.fn() } as unknown as Platform);
  container.registerInstance(PresentationCommandBus.symbol, commands);
  const focus = installPresentationPlugin(container, FocusPlugin, undefined, lifecycle);
  const shortcuts = installPresentationPlugin(container, ShortcutPlugin, undefined, lifecycle);
  const overlays = installPresentationPlugin(container, OverlayPlugin, undefined, lifecycle);
  const theme = installPresentationPlugin(container, ThemePlugin, undefined, lifecycle);
  const i18n = installPresentationPlugin(container, I18nPlugin, undefined, lifecycle);
  return { lifecycle, commands, focus, shortcuts, overlays, theme, i18n };
}

describe('editor-local presentation contributions', () => {
  it('resolves immutable themes and localized UI messages independently between presentations', () => {
    const { lifecycle, theme, i18n } = createPresentation();
    const other = createPresentation();
    try {
      const defaults = { 'selection.fill': 'blue', 'selection.stroke': 'black' };
      theme.register({ key: 'grid', priority: 0, tokens: defaults });
      defaults['selection.fill'] = 'red';
      const release = theme.register({ key: 'brand', priority: 10, tokens: { 'selection.fill': 'green' } });
      expect(theme.token('selection.fill')).toBe('green');
      expect(theme.token('selection.stroke')).toBe('black');
      release();
      expect(theme.token('selection.fill')).toBe('blue');
      expect(() => other.theme.token('selection.fill')).toThrow('Unregistered theme token');
      const translations = { en: { size: '{n} rows', fallback: 'English' }, zh: { size: '{n} 行' } };
      i18n.register({ key: 'table', priority: 0, messages: translations });
      other.i18n.register({ key: 'table', priority: 0, messages: translations });
      translations.zh.size = 'changed';
      const restore = i18n.register({ key: 'app', priority: 10, locale: 'zh-CN' });
      expect(i18n.text('size', { n: 2 })).toBe('2 行');
      expect(i18n.text('fallback')).toBe('English');
      expect(other.i18n.text('size', { n: 2 })).toBe('2 rows');
      restore();
      expect(i18n.locale).toBe('en');
      expect(() => i18n.text('toString')).toThrow('Unregistered UI message');
      const locked = () => { throw new Error('sealed'); };
      theme.enforceRegistrationBoundary(locked);
      i18n.enforceRegistrationBoundary(locked);
      expect(() => theme.register({ key: 'late', priority: 0, tokens: {} })).toThrow('sealed');
      expect(() => i18n.register({ key: 'late', priority: 0, locale: 'fr' })).toThrow('sealed');
    } finally {
      lifecycle.dispose();
      other.lifecycle.dispose();
    }
  });

  it('routes Escape only to the top overlay, restores focus and releases abandoned panels on teardown', () => {
    const { lifecycle, commands, overlays, shortcuts, focus } = createPresentation();
    const calls: string[] = [];
    const owner = (key: string, priority: number) => overlays.register({
      key, priority, onClose: () => calls.push('close-' + key), restoreFocus: () => calls.push('focus-' + key),
    });
    owner('menu', 1);
    owner('modal', 2);
    const removePalette = owner('palette', 1);
    expect(() => commands.run(OpenOverlayCommand, 'missing')).toThrow('unregistered overlay');
    commands.run(OpenOverlayCommand, 'menu');
    commands.run(OpenOverlayCommand, 'modal');
    commands.run(OpenOverlayCommand, 'palette');
    expect(focus.active).toBe(overlays.key.key);
    expect(overlays.active).toBe('modal');
    expect(commands.run(CancelOverlayCommand, 'menu').result).toBe(false);
    expect(shortcuts.dispatch({ key: 'Escape' })).toBe(true);
    expect(calls).toEqual(['close-modal', 'focus-modal']);
    expect(overlays.active).toBe('palette');
    commands.run(CloseOverlayCommand, { key: 'menu', restoreFocus: true });
    expect(calls.at(-1)).toBe('close-menu');
    removePalette();
    expect(calls.at(-1)).toBe('close-palette');
    expect(focus.active).toBeUndefined();
    expect(shortcuts.dispatch({ key: 'Escape' })).toBe(false);
    commands.run(OpenOverlayCommand, 'menu');
    lifecycle.dispose();
    expect(calls.at(-1)).toBe('close-menu');
    expect(overlays.active).toBeUndefined();
  });

  it('lets a non-modal panel yield content input without yielding topmost Escape cancellation', () => {
    const { lifecycle, commands, overlays, focus, shortcuts } = createPresentation();
    let inSearch = true;
    const closed: string[] = [];
    try {
      overlays.register({
        key: 'search', priority: 10, ownsFocus: () => inSearch, onClose: () => closed.push('search'),
      });
      overlays.register({ key: 'details', priority: 20, onClose: () => closed.push('details') });
      shortcuts.register({ key: 'content', priority: 1, handle: ({ key }) => key === 'Enter' });
      commands.run(OpenOverlayCommand, 'search');
      expect(focus.active).toBe(overlays.key.key);
      expect(shortcuts.dispatch({ key: 'Enter' })).toBe(false);
      inSearch = false;
      expect(overlays.active).toBe('search');
      expect(focus.active).toBeUndefined();
      expect(shortcuts.dispatch({ key: 'Enter' })).toBe(true);
      commands.run(OpenOverlayCommand, 'details');
      expect(shortcuts.dispatch({ key: 'Enter' })).toBe(false);
      expect(shortcuts.dispatch({ key: 'Escape' })).toBe(true);
      expect(closed).toEqual(['details']);
      expect(focus.active).toBeUndefined();
      inSearch = true;
      expect(focus.active).toBe(overlays.key.key);
      inSearch = false;
      expect(shortcuts.dispatch({ key: 'Escape' })).toBe(true);
      expect(closed).toEqual(['details', 'search']);
      expect(shortcuts.dispatch({ key: 'Escape' })).toBe(false);
    } finally {
      lifecycle.dispose();
    }
  });

  it('positions panels in logical viewport coordinates and flips or clamps at edges', () => {
    const size = { width: 40, height: 20 };
    const viewport = { width: 160, height: 120 };
    const anchor = { x: 142, y: 98, width: 10, height: 12 };
    expect(placeOverlay(anchor, size, viewport)).toEqual({ x: 112, y: 72 });
    expect(placeOverlay({ ...anchor, x: 8 }, size, viewport, { preferRight: true })).toEqual({ x: 24, y: 92 });
    expect(placeOverlay(anchor, viewport, size)).toEqual({ x: 8, y: 8 });
  });
});

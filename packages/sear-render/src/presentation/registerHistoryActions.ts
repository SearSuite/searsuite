import { EditorLifecycleStack } from '@searsuite/sear-assembly-plugin';
import { type HistoryStatus } from '@searsuite/sear-foundation-common';
import { type ShortcutPlugin } from '@searsuite/sear-render-input';
import { type ActionPlugin } from './ActionPlugin';
import { type I18nPlugin } from './I18nPlugin';

/** Features delegate to their own typed commands, never to another editor's history. */
export function registerHistoryActions(
  actions: ActionPlugin,
  shortcuts: ShortcutPlugin,
  language: I18nPlugin,
  history: { read(): HistoryStatus; undo(): void; redo(): void },
): () => void {
  const lifecycle = new EditorLifecycleStack();
  try {
    lifecycle.add(language.register({
      key: 'history', priority: 0,
      messages: {
        en: { 'history.undo': 'Undo', 'history.redo': 'Redo' },
        zh: { 'history.undo': '撤销', 'history.redo': '重做' },
      },
    }));
    for (const name of ['undo', 'redo'] as const) {
      const key = 'history.' + name;
      lifecycle.add(actions.register({
        key, group: 'history', priority: name === 'undo' ? 20 : 10,
        label: () => language.text(key),
        enabled: () => name === 'undo' ? history.read().canUndo : history.read().canRedo,
        run: () => { history[name](); },
      }));
    }
    lifecycle.add(shortcuts.bind('history', 10, {
      onUndo: () => actions.invoke('history.undo'),
      onRedo: () => actions.invoke('history.redo'),
    }));
    return () => lifecycle.dispose();
  } catch (error) {
    lifecycle.dispose();
    throw error;
  }
}

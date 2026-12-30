import { PresentationCommandBus } from '@searsuite/sear-assembly-commands';
import { type Platform } from '@searsuite/sear-foundation-platform';
import { ActionPlugin, InvokeActionCommand } from '../src';

function mount() {
  const commands = new PresentationCommandBus({ warn: jest.fn() } as unknown as Platform);
  const actions = new ActionPlugin(commands);
  actions.initialize();
  return { actions, commands };
}

test('menus expose detached current metadata and recheck visibility and enablement before execution', () => {
  const { actions, commands } = mount();
  let visible = true, enabled = true;
  const run = jest.fn();
  const entry = {
    key: 'edit', group: 'document', priority: 1, label: () => 'Edit', icon: 'pen',
    enabled: () => enabled, checked: () => true, when: () => visible, run,
  };
  const remove = actions.register(entry);
  const secret = Symbol('private');
  actions.register({ ...entry, key: secret });
  actions.register({ key: 'save', group: 'file', priority: 2, label: 'Save', run: () => false });
  const [snapshot] = actions.list('document');
  expect(snapshot).toEqual({ key: 'edit', group: 'document', priority: 1, label: 'Edit', icon: 'pen', enabled: true, checked: true });
  expect(Object.isFrozen(snapshot)).toBe(true);
  expect(actions.list().map((item) => item.key)).toEqual(['save', 'edit']);
  enabled = false;
  expect(actions.read('edit')?.enabled).toBe(false);
  expect(snapshot.enabled).toBe(true);
  expect(actions.invoke('edit')).toBe(false);
  expect(actions.invoke('save')).toBe(false);
  visible = false;
  enabled = true;
  expect(actions.invoke('edit')).toBe(false);
  expect(actions.list('document')).toEqual([]);
  expect(run).not.toHaveBeenCalled();
  visible = true;
  expect(commands.run(InvokeActionCommand, secret).result).toBe(true);
  remove();
  expect(actions.invoke('edit')).toBe(false);
  expect(run).toHaveBeenCalledTimes(1);
  actions.dispose();
  expect(actions.invoke(secret)).toBe(false);
  expect(actions.list()).toEqual([]);
  expect(() => actions.register(entry)).toThrow();
});

test('overrides restore their predecessor and cannot change a second mount', () => {
  const a = mount().actions, b = mount().actions;
  const first = { key: 'test', priority: 1, label: 'A', run: jest.fn() };
  const next = { ...first, label: 'B', run: jest.fn() };
  a.register(first);
  b.register(first);
  const release = a.register(next);
  expect(a.read('test')?.label).toBe('B');
  expect(b.read('test')?.label).toBe('A');
  a.invoke('test');
  release();
  release();
  expect(a.read('test')?.label).toBe('A');
  expect(next.run).toHaveBeenCalledTimes(1);
  expect(first.run).not.toHaveBeenCalled();
  expect(() => a.register({ ...first, label: '' })).toThrow();
  a.enforceRegistrationBoundary(() => { throw new Error('sealed'); });
  expect(() => a.register(next)).toThrow('sealed');
  a.dispose();
  expect(b.invoke('test')).toBe(true);
  b.dispose();
});

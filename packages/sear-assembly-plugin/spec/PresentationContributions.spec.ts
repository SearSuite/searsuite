import { PresentationContributions, type PresentationContribution } from '../src';

test('publishes immutable priority snapshots and restores shadowed owners in registration order', () => {
  const entries = new PresentationContributions<PresentationContribution>();
  const original = { key: 'a', priority: 30 };
  const dispose = entries.register(original);
  original.priority = 0;
  const other = entries.register({ key: 'b', priority: 20 });
  const initial = entries.ordered;
  expect(entries.ordered).toBe(initial);
  expect(Object.isFrozen(initial)).toBe(true);
  expect(Object.isFrozen(initial[0])).toBe(true);
  expect(initial[0].priority).toBe(30);
  const override = entries.register({ key: 'a', priority: 10 });
  expect(entries.ordered.map(({ key }) => key)).toEqual(['b', 'a']);
  const latest = entries.register({ key: 'a', priority: 20 });
  expect(entries.ordered.map(({ key }) => key)).toEqual(['a', 'b']);
  override();
  latest();
  expect(entries.ordered).toEqual(initial);
  dispose();
  dispose();
  other();
  expect(entries.ordered).toEqual([]);
  expect(initial).toHaveLength(2);
});

test('rejects malformed contributions and rolls back a failed host binding', () => {
  const key = Symbol();
  const change = jest.fn().mockImplementationOnce(() => { throw new Error('binding failed'); });
  const entries = new PresentationContributions<PresentationContribution>(change);
  expect(() => entries.register({ key: ' ', priority: 0 })).toThrow(/key/);
  expect(() => entries.register({ key, priority: NaN })).toThrow(/priority/);
  expect(() => entries.register({ key, priority: 0 })).toThrow('binding failed');
  expect(entries.ordered).toHaveLength(0);
  const release = entries.register({ key, priority: 0 });
  entries.clear();
  release();
  expect(change).toHaveBeenCalledTimes(2);
});

test('applies registration guards to both additions and removals, including hidden owners', () => {
  const entries = new PresentationContributions();
  const release = entries.register({ key: 'owner', priority: 0 });
  entries.register({ key: 'owner', priority: 1 });
  let allowed = false;
  entries.enforceRegistrationBoundary(() => { if (!allowed) throw new Error('command required'); });
  expect(() => entries.enforceRegistrationBoundary(jest.fn())).toThrow(/already/);
  expect(() => entries.register({ key: 'other', priority: 2 })).toThrow('command required');
  expect(release).toThrow('command required');
  allowed = true;
  release();
  allowed = false;
  expect(release).not.toThrow();
  expect(entries.ordered).toHaveLength(1);
});

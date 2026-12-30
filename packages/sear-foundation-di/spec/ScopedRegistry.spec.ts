import { ScopedRegistry } from '../src';

class Fixture extends ScopedRegistry {
  public register(release: () => void) {
    return this.recordRegistration(release);
  }
}

test('collects registrations on the original instance and restores the previous owner after failure', () => {
  const first = new Fixture(), other = new Fixture();
  const outer: Array<() => void> = [], inner: Array<() => void> = [];
  const a = jest.fn(), b = jest.fn(), c = jest.fn(), unowned = jest.fn();
  first.collectRegistrations((release) => outer.push(release), () => {
    expect(first.register(a)).toBe(a);
    expect(() => first.collectRegistrations((release) => inner.push(release), () => {
      other.register(unowned);
      first.register(b);
      throw new Error('rejected');
    })).toThrow('rejected');
    first.register(c);
  });
  first.register(unowned);
  expect(outer).toEqual([a, c]);
  expect(inner).toEqual([b]);
});

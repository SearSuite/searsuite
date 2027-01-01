import { Container, Injectable, Inject, Scope, Singleton } from '../src';

it('inherits an unchanged constructor while keeping tokens and optional flags local to an override', () => {
  @Injectable()
  class Parent {
    constructor(@Inject('default', { optional: true }) readonly service?: object) {}
  }
  @Singleton()
  class Replacement extends Parent {
    constructor(@Inject('required') service: object) { super(service); }
  }
  class Inherited extends Replacement {}
  const owner = new Container();
  owner.register('parent', Parent);
  owner.register('selected', Inherited);
  expect(owner.resolve<Parent>('parent').service).toBeUndefined();
  expect(() => owner.resolve('selected')).toThrow(/required/);
  const service = {};
  owner.registerBorrowedInstance('required', service);
  expect(owner.resolve<Inherited>('selected').service).toBe(service);
  expect(owner.resolve<Parent>('parent').service).toBeUndefined();
  owner.reset();
});

it('rebinds every singleton provider without disturbing teardown ownership', () => {
  const dispose = jest.fn();
  @Injectable()
  class Service {
    dispose() { dispose(this); }
  }
  const owner = new Container();
  const read = owner.createLazy<Service>('adapter');
  owner.register('adapter', Service, Scope.Singleton);
  const first = read();
  owner.registerFactory('adapter', () => new Service());
  expect(owner.hasSingleton('adapter')).toBe(false);
  const second = read();
  expect(second).not.toBe(first);
  expect(read()).toBe(second);
  const borrowed = new Service();
  owner.registerBorrowedInstance('adapter', borrowed);
  expect(read()).toBe(borrowed);
  owner.registerLazyClass('adapter', () => Service);
  const third = read();
  expect(third).not.toBe(borrowed);
  const last = new Service();
  owner.registerInstance('adapter', last);
  expect(read()).toBe(last);
  expect(dispose).not.toHaveBeenCalled();
  owner.reset();
  expect(dispose).toHaveBeenCalledTimes(4);
  [last, third, second, first].forEach((instance, i) => expect(dispose.mock.calls[i]![0]).toBe(instance));
});

it('does not publish a stale singleton when its factory installs a successor', () => {
  const owner = new Container();
  owner.registerFactory('adapter', () => {
    owner.registerFactory('adapter', () => 'new');
    return 'old';
  });
  expect(owner.resolve('adapter')).toBe('old');
  expect(owner.resolve('adapter')).toBe('new');
  owner.reset();
});

it('hands disposal to a local lifecycle once and leaves failed transfers with the container', () => {
  const owner = new Container();
  const instance = { dispose: jest.fn() };
  const borrowed = { dispose: jest.fn() };
  const retained = { dispose: jest.fn() };
  owner.registerInstance('owned', instance);
  owner.registerInstance('retained', retained);
  owner.registerBorrowedInstance('borrowed', borrowed);
  const acquire = jest.fn();
  owner.transferOwnership(instance, acquire);
  owner.transferOwnership(instance, acquire);
  owner.transferOwnership(borrowed, acquire);
  expect(() => owner.transferOwnership(retained, () => { throw new Error('failed'); })).toThrow('failed');
  expect(acquire).toHaveBeenCalledTimes(1);
  expect(acquire).toHaveBeenCalledWith(instance);
  expect(owner.resolve('owned')).toBe(instance);
  owner.reset();
  expect(instance.dispose).not.toHaveBeenCalled();
  expect(borrowed.dispose).not.toHaveBeenCalled();
  expect(retained.dispose).toHaveBeenCalledTimes(1);
});

it('defers class selection, validates it and propagates failed DI before a successful retry', () => {
  const owner = new Container();
  const disabled = jest.fn(() => { throw new Error('disabled'); });
  owner.registerLazyClass('service', disabled);
  owner.registerLazyClass('service', () => class Unmarked {});
  expect(() => owner.resolve('service')).toThrow('not injectable');
  @Injectable()
  class Selected {
    constructor(@Inject('peer') readonly peer: object) {}
  }
  owner.registerLazyClass('service', () => Selected);
  expect(() => owner.resolve('service')).toThrow('peer');
  expect(owner.hasSingleton('service')).toBe(false);
  const instance = {};
  owner.registerInstance('peer', instance);
  expect(owner.resolve<Selected>('service').peer).toBe(instance);
  expect(owner.hasSingleton('service')).toBe(true);
  expect(disabled).not.toHaveBeenCalled();
  owner.reset();
});

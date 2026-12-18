import { type DocCommandBus } from './DocCommandBus';
import { type DocCommandResult } from './DocEditorCommandTypes';

/** Overrides one registration method while delegating remaining operations to the registry. */
export function createDocRegistryRegistrar<Registry extends object, Contribution>(
  registry: Registry,
  register: (contribution: Contribution) => () => void,
): Registry {
  return new Proxy(registry, {
    get(target, property) {
      if (property === 'register') return register;
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

/** Records command disposers and an optional feature-specific result contribution. */
export function recordDocCommandRegistrations(
  commands: DocCommandBus,
  unregisterCommands: Array<() => void>,
  contribute?: (result: DocCommandResult) => void,
): DocCommandBus {
  const register: DocCommandBus['register'] = function registerDocCommandAndRecord(definition, factory) {
    const unregister = commands.register(
      definition,
      contribute
        ? (input) => {
            const command = factory(input);
            return {
              id: command.id,
              execute(context) {
                const result = command.execute(context);
                contribute(result);
                return result;
              },
            };
          }
        : factory,
    );
    unregisterCommands.push(unregister);
    return unregister;
  } as DocCommandBus['register'];
  return new Proxy(commands, {
    get(target, property) {
      if (property === 'register') return register;
      const value = Reflect.get(target, property, target);
      if (Object.getOwnPropertyDescriptor(target, property)?.configurable === false) return value;
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

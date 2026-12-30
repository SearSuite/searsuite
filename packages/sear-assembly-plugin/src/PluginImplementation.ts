import { type Container, Scope } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';

/** The constructor and service registration hook are shared by all editor families. */
export interface PluginImplementation<Owner> {
  /** Constructor resolved by the editor-local dependency container. */
  new (...args: never[]): Owner;
  /** Stable injection token for this implementation. */
  readonly symbol: symbol;
  /** Register dependencies before the editor resolves any plugin in this group. */
  registerServices?(context: { readonly container: Container }): void;
}

/** Install every token before invoking service contributions. Resolution remains editor-local. */
export function registerPluginServices(
  container: Container,
  implementations: readonly PluginImplementation<unknown>[],
  family: string,
): void {
  const tokens = new Set<symbol>();
  for (const implementation of implementations) {
    if (tokens.has(implementation.symbol) || container.hasBinding(implementation.symbol))
      throw new SearError(`Duplicate ${family} plugin implementation.`, { symbol: String(implementation.symbol) });
    tokens.add(implementation.symbol);
  }
  for (const implementation of implementations) container.register(implementation.symbol, implementation, Scope.Singleton);
  for (const implementation of implementations) implementation.registerServices?.({ container });
}

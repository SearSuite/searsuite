import { type Container } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { Platform } from './Platform';

/** The mount owns a newly constructed platform. A shared host instance stays with its caller. */
export interface PlatformBinding {
  readonly platform: new (...args: never[]) => Platform;
  readonly platformInstance?: Platform;
}

/** Install the selected platform before the first runtime service can resolve it. */
export function registerPlatform(container: Container, host: Partial<PlatformBinding>): void {
  if (container.hasBinding(Platform.symbol)) return;
  const instance = host.platformInstance;
  if (instance) return container.registerBorrowedInstance(Platform.symbol, instance);
  container.registerLazyClass(Platform.symbol, () => {
    const implementation = host.platform;
    if (!implementation) throw new SearError('Missing platform adapter.', { token: String(Platform.symbol) });
    return implementation;
  });
}

import { type Platform } from '@searsuite/sear-foundation-platform';
import { ScopedCommandBus } from './ScopedCommandBus';

export class BaseCommandBus extends ScopedCommandBus<'base'> {
  public static readonly symbol = Symbol.for('BaseCommandBus');
  public constructor(platform: Platform) {
    super(platform, 'BaseCommandBus');
  }
}

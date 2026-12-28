import { type Platform } from '@searsuite/sear-foundation-platform';
import { ScopedCommandBus } from './ScopedCommandBus';

export class BoardCommandBus extends ScopedCommandBus<'board'> {
  public static readonly symbol = Symbol.for('BoardCommandBus');
  public constructor(platform: Platform) {
    super(platform, 'BoardCommandBus');
  }
}

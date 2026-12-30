import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { ScopedCommandBus } from './ScopedCommandBus';

/** Local commands for visual services shared by all editors. No authority over document transactions. */
@Injectable()
export class PresentationCommandBus extends ScopedCommandBus<'presentation'> {
  public static readonly symbol = Symbol.for('PresentationCommandBus');

  public constructor(@Inject(Platform.symbol) platform: Platform) {
    super(platform, 'PresentationCommandBus');
  }
}

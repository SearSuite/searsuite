import { ScopedCommandBus } from '@searsuite/sear-assembly-commands';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';

/** Each presentation owns its input and viewport commands, even when sharing a BaseBook. */
@Injectable()
export class BaseBookViewCommandBus extends ScopedCommandBus<'baseBookView'> {
  public static readonly symbol = Symbol.for('BaseBookViewCommandBus');
  public constructor(@Inject(Platform.symbol) platform: Platform) {
    super(platform, 'BaseBookViewCommandBus');
  }
}

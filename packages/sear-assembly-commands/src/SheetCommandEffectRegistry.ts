import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { type SheetCommandEffect } from './SheetCommand';
import { CommandEffectRegistry } from './CommandEffectRegistry';

/** Optional consumers of command effects; a state-only host need not install a view. */
@Injectable()
export class SheetCommandEffectRegistry extends CommandEffectRegistry<SheetCommandEffect, 'kind'> {
  public static readonly symbol = Symbol.for('SheetCommandEffectRegistry');
  public constructor(@Inject(Platform.symbol) platform: Platform) {
    super(platform, 'kind', 'Sheet command effect consumer failed.');
  }
}

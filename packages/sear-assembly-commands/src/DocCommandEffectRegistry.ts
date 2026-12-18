import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { type DocCommandEffect } from './DocEditorCommandTypes';
import { CommandEffectRegistry } from './CommandEffectRegistry';

/** Optional consumers of command effects; a state-only host need not install a view. */
@Injectable()
export class DocCommandEffectRegistry extends CommandEffectRegistry<DocCommandEffect, 'type'> {
  public static readonly symbol = Symbol.for('DocCommandEffectRegistry');
  public constructor(@Inject(Platform.symbol) platform: Platform) {
    super(platform, 'type', 'Doc command effect consumer failed.');
  }
}

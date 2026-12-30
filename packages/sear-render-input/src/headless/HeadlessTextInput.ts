import { Injectable } from '@searsuite/sear-foundation-di';
import { TextInput } from '../TextInput';
import { type TextInputHandlers } from '../TextInputEvent';

/** Text-input adapter that intentionally owns no platform input element. */
@Injectable()
export class HeadlessTextInput extends TextInput {
  /** DI token for resolving HeadlessTextInput. */
  public static readonly symbol: symbol = Symbol.for('HeadlessTextInput');

  /** @inheritdoc */
  public override startListener(): void {}
  /** @inheritdoc */
  public override stopListener(): void {}

  /** Supply text or composition through the same portable input stream as native hosts. */
  public dispatchText(event: Parameters<NonNullable<TextInputHandlers['onTextInput']>>[0]): void {
    this.textHandlers?.onTextInput?.(event);
  }

  /** Deliver a deletion request to the registered text input receiver. */
  public dispatchDelete(): void {
    this.textHandlers?.onDelete?.();
  }
}

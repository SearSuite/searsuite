import { type TextInputEvent } from '@searsuite/sear-domain-commands';
/** Portable text and selection-deletion subscriptions. */
export interface TextInputHandlers {
  /** A selected non-text control may prevent native input before any text is inserted. */
  onBeforeInput?: () => boolean;
  /** Receives committed text and composition updates through one ordered stream. */
  onTextInput?: (event: TextInputEvent) => void;
  /** Receives a clipboard cut as deletion of the current selection. */
  onDelete?: () => void;
}

import { defineDocCommand } from '@searsuite/sear-assembly-commands';

/** Requests presentation work without changing document state. */
export const RenderDocCommand = defineDocCommand<void>('doc.render');

/** Requests focus for the native document input. */
export const FocusDocCommand = defineDocCommand<void>('doc.focus');

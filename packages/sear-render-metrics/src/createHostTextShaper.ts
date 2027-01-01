import { SearError } from '@searsuite/sear-foundation-error';
import type { RenderContext } from '@searsuite/sear-render-context';
import { PortableTextShaper } from './portable/PortableTextShaper';
import type { TextShaper } from './TextShaper';

/** Use portable measurements only when no host factory was selected. */
export function createHostTextShaper(
  host: { createTextShaper?(context: RenderContext): TextShaper },
  context: RenderContext,
): TextShaper {
  const create = host.createTextShaper;
  if (create === undefined) return new PortableTextShaper(context);
  const shaper = create.call(host, context);
  if (typeof shaper?.shape !== 'function')
    throw new SearError('Invalid createTextShaper result.', { adapter: 'createTextShaper' });
  return shaper;
}

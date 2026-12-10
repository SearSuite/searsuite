import { type RuntimeCapabilityReader } from '@searsuite/sear-assembly-plugin';
import { type ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { type DocCommandBus } from './DocCommandBus';
import { type DocQueryRegistry } from './DocQueryRegistry';

/** Host-facing document business client, shared by visual and Headless hosts. */
export interface DocEditor {
  readonly commands: DocCommandBus;
  readonly queries: DocQueryRegistry;
  readonly observations: ObservationRegistry;
  readonly services: RuntimeCapabilityReader;
  destroy(): void;
}

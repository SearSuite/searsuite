/**
 * Hit testing and render-node event propagation.
 *
 * @packageDocumentation
 */

export { EventEngine, type EventWithOffset, type EventWithOffsetAndTarget } from './EventEngine';

export { EventRegistrar } from './EventRegistrar';
export { HeadlessEventRegistrar } from './headless/HeadlessEventRegistrar';
export { normalizeEventKey, getViewHandlerName } from './EventNameUtils';
export { ViewExtensionRole, type ViewExtension } from './ViewExtension';
export { ViewExtensionRegistry } from './ViewExtensionRegistry';
export { ViewExtensionBase, sealViewExtensionLifecycle } from './ViewExtensionBase';

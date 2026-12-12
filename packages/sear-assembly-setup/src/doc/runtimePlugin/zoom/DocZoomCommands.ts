import { defineDocCommand, defineDocQuery } from '@searsuite/sear-assembly-commands';
import { defineSessionState } from '@searsuite/sear-assembly-plugin';
import { defineStateObservation } from '@searsuite/sear-foundation-subscription';

/** Sets local document display zoom without changing document content. */
export const SetDocZoomCommand = defineDocCommand<number>('doc.view.setZoom');
/** Reads the current document display scale. */
export const ReadDocZoomQuery = defineDocQuery<void, number>('doc.view.readZoom');
/** Publishes local document display scale changes. */
export const DocZoomObservation = defineStateObservation<number>('doc.zoom');
/** Local display zoom restored before the document viewport position. */
export const DocZoomSessionStateDefinition = defineSessionState<number>('doc.zoom');

/** Default document display zoom bounds and keyboard increment. */
export const docZoomConfig = Object.freeze({ minScale: 0.5, maxScale: 2, step: 0.1 });

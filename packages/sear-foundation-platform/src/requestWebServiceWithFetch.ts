import { WebServiceError } from './WebServiceError';
import { type WebServiceRequestOptions, type WebServiceResponse } from './WebServiceTypes';

/** Converts a host-provided fetch request with cancellation and error handling. */
export async function requestWebServiceWithFetch(
  fetcher: typeof fetch,
  url: string,
  options: WebServiceRequestOptions,
): Promise<WebServiceResponse> {
  const controller = new AbortController();
  const disposeCancellation = options.cancellation?.subscribe(() => controller.abort());
  if (options.cancellation?.cancelled) controller.abort();
  try {
    const response = await fetcher(url, {
      ...(options.headers === undefined ? {} : { headers: options.headers }),
      signal: controller.signal,
    });
    return { status: response.status, ok: response.ok, text: await response.text() };
  } catch (error) {
    throw new WebServiceError('Web-service request failed.', {
      url,
      cancelled: controller.signal.aborted,
      cause: error,
    });
  } finally {
    disposeCancellation?.();
  }
}

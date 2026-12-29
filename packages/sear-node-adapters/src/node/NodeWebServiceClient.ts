import { Injectable } from '@searsuite/sear-foundation-di';
import {
  WebServiceClient,
  requestWebServiceWithFetch,
  type WebServiceRequestOptions,
  type WebServiceResponse,
} from '@searsuite/sear-foundation-platform';

/** Node/headless fetch adapter. Hosts remain responsible for SSRF and network policy. */
@Injectable()
export class NodeWebServiceClient extends WebServiceClient {
  public static readonly symbol: symbol = Symbol.for('NodeWebServiceClient');

  public async request(url: string, options: WebServiceRequestOptions = {}): Promise<WebServiceResponse> {
    return requestWebServiceWithFetch(fetch, url, options);
  }
}

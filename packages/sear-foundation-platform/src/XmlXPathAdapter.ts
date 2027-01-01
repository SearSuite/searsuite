import type { XmlXPathEvaluation, XmlXPathOptions } from './XmlXPathTypes';

/** Evaluates a query without exposing the parser, engine or a host document. */
export abstract class XmlXPathAdapter {
  /** Keep the established service identity for existing registrations. */
  public static readonly symbol: symbol = Symbol.for('XmlXPathEvaluator');

  /** Return a detached scalar or sequence for the requested expression. */
  public abstract evaluate(xml: string, xpath: string, options?: XmlXPathOptions): XmlXPathEvaluation;
}

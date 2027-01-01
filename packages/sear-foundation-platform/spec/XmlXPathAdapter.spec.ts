import { XmlXPathAdapter, XmlXPathEvaluator } from '../src';

describe('XML query adapter', () => {
  it('retains the shared service token and accepts providers without parser internals', () => {
    const evaluate = jest.fn();
    const adapter: XmlXPathAdapter = { evaluate };
    adapter.evaluate('<a/>', '/a');
    expect(evaluate).toHaveBeenCalledWith('<a/>', '/a');
    expect(XmlXPathAdapter.symbol).toBe(XmlXPathEvaluator.symbol);
    expect(XmlXPathEvaluator.prototype).toBeInstanceOf(XmlXPathAdapter);
  });
});

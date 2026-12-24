import { NodeXmlDocumentParser, NodeXmlXPathEngine } from '@searsuite/sear-assembly-headless';

const parsed = new NodeXmlDocumentParser().parse('<root/>');
new NodeXmlXPathEngine().evaluate(parsed, 'count(/root)', {});

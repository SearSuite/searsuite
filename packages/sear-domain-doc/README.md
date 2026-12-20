# @searsuite/sear-domain-doc

`RichTextBlockBox` describes block-local geometry with optional background and border styles. Its optional `borderEdges` flags let a layout assign shared edges to one box; omitted flags enable the corresponding edges. `borderWidthInViewUnits` lets a layout request a fixed on-screen border thickness regardless of document zoom. It is plain layout data shared by visual layout and rendering; it does not allocate services or alter persisted document schemas.

The built-in table schema includes `table`, `tableHeader`, `tableRow` and `tableCell`. Header rows have their own node type; visual hosts supply their layout policy. Headless document composition keeps these nodes as ordinary data without allocating presentation services.

Defines rich-document nodes, selections, styles, schema helpers, and layout contracts.

`LayoutSnapshot` and `LayoutLine` describe host-supplied measured navigation data. Pure cursor/point mapping and snapshot locking live here so document editing can navigate supplied geometry without depending on a layout engine. Measuring paragraphs and constructing render geometry belong to presentation. Optional `LayoutSnapshot.blocks` references the same block layout records used by rendering. `RichTextBlockBox.contentPath` associates a container box with its document content; navigation resolves that box before choosing text fragments. Container geometry is stored once rather than repeated on text lines.

[API reference](https://searsuite.com/docs/ref/#sear-domain-doc)

## Repository

Repository: [searsuite/packages/sear-domain-doc](https://github.com/SearSuite/searsuite/tree/main/packages/sear-domain-doc).

# @searsuite/sear-render-input

Defines keyboard, pointer, text-input, and composition routing.

Text editor views may contribute onTextNavigation and onTextDelete semantic handlers. Grid navigation retains its separate callbacks. Hosts consume only registered actions, allowing native text and focus traversal when no action is installed.

`TextInput.subscribeClipboard()` is an independent optional native clipboard stream. A cut contribution returns data and a deferred commit; the adapter calls that commit only after every format was written successfully.

[API reference](https://searsuite.com/docs/ref/#sear-render-input)

## Repository

Repository: [searsuite/packages/sear-render-input](https://github.com/SearSuite/searsuite/tree/main/packages/sear-render-input).

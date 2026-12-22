# sear-assembly-board-kernel

`createBoardKernelEditor` composes Board business services in an editor-local container. The visual and Headless entries share `prepareBoardKernel`, the typed command dispatcher, `StateKernel` publication authority, queries, observations and lifecycle. The optional `resourceReader` accepts resource references and returns serializable data. No rendering packages are part of the business dependency graph.

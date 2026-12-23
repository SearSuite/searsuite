# @searsuite/sear-assembly-sheet-kernel

Composes Sheet state owners, transactional commands, queries, subscriptions and host services. Rendering and native input attach through independent consumers.

`prepareSheetKernel` is the shared business assembly for `createSheetKernelEditor` and the visual `createSheetEditor` host. Business plugins initialize through this single lifecycle. The view consumes the same kernel's committed publications through an assembly-owned port; it does not create another command executor or state store. Toolbar and collaboration are selected capabilities, not prerequisites for business runtime creation.

The mounted and embedded Sheet kernels use the shared lifecycle for command/query contribution registration, dispatch binding, write authority, activation and destruction. Each composition selects its own features and host services.

Public commit observers receive detached event data outside command authority. The detailed observer projects owner identities and transactions only on subscription. Renderers and other composition-owned consumers use the original committed batch through the setup-owned publication port.

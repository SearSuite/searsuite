# @searsuite/sear-plugin-selection

Manages Sheet selection, navigation, observations, highlights, and commands.

[API reference](https://searsuite.com/docs/ref/#sear-plugin-selection)

## Repository

Repository: [searsuite/packages/sear-plugin-selection](https://github.com/SearSuite/searsuite/tree/main/packages/sear-plugin-selection).


Keyboard navigation enters `NavigateSheetSelectionCommand`, which uses the existing selection movement and range command. Tab and Enter can request an extension at the current sheet boundary; the existing insertion and selection commands own the resulting changes.

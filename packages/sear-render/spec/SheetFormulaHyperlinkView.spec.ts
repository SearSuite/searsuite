import { ActivateFormulaHyperlinkCommand } from '@searsuite/sear-plugin-formula';
import { CellRegion } from '@searsuite/sear-render-registry';
import { SheetFormulaHyperlinkView } from '../src/sheet/formulaHighlight/SheetFormulaHyperlinkView';

function fixture(canOpenWithModifier?: (target: string) => boolean) {
  const run = jest.fn();
  let target = 'external';
  const view = new SheetFormulaHyperlinkView(
    { run } as never,
    { getFormulaRichResult: () => ({ kind: 'hyperlink', label: 'Open', target }) },
    { get: () => ({ openTarget: jest.fn(), canOpenWithModifier }) } as never,
  );
  const event = (keys: Record<string, boolean>, column = 0, clickCount = 1) => ({
    origin: { ...keys, preventDefault: jest.fn() },
    target: { properties: { region: CellRegion.Grid, startRowIndex: 0, startColIndex: column } },
    clickCount,
  } as never);
  function click(keys: Record<string, boolean>, endColumn = 0, count = 1) {
    view.onMouseDown(null, event(keys));
    view.onMouseUp(null, event(keys, endColumn, count));
  }
  return { run, view, event, click, setTarget: (value: string) => { target = value; } };
}

it('BUG-666 delegates modified clicks to the hyperlink policy and dispatches one command', () => {
  const { run, click } = fixture(target => target === 'external');
  click({ metaKey: true });
  expect(run).toHaveBeenCalledWith(ActivateFormulaHyperlinkCommand, { row: 0, column: 0 });
  click({ ctrlKey: true });
  expect(run).toHaveBeenCalledTimes(2);
});

it('BUG-1330 preserves selection gestures, suppresses stale links and honours hosts without a policy', () => {
  const { run, click, setTarget, view, event } = fixture(target => target === 'external');
  click({ metaKey: true }, 1);
  click({ metaKey: true }, 0, 2);
  click({ shiftKey: true });
  click({ altKey: true });
  view.onMouseDown(null, event({ metaKey: true }));
  setTarget('internal');
  view.onMouseUp(null, event({ metaKey: true }));
  click({ metaKey: true });
  click({ ctrlKey: true });
  expect(run).not.toHaveBeenCalled();
  click({});
  expect(run).toHaveBeenCalledTimes(1);
  const previousHost = fixture();
  previousHost.click({ metaKey: true });
  expect(previousHost.run).not.toHaveBeenCalled();
  previousHost.click({});
  expect(previousHost.run).toHaveBeenCalledTimes(1);
});

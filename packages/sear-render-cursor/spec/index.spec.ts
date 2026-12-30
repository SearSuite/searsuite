import { PresentationPlugin } from '@searsuite/sear-assembly-plugin';
import { CursorEngine, PointerPlugin, DragPlugin, CursorPlugin, CursorToken, HeadlessCursorEngine, ScopedCursorEngine } from '../src';

it('exposes interaction plugins and portable output adapters', () => {
  expect(DragPlugin.prototype).toBeInstanceOf(PresentationPlugin);
  expect(PointerPlugin.prototype).toBeInstanceOf(PresentationPlugin);
  expect(CursorPlugin.prototype).toBeInstanceOf(PresentationPlugin);
  expect(HeadlessCursorEngine.prototype).toBeInstanceOf(CursorEngine);
  expect(ScopedCursorEngine.prototype).toBeInstanceOf(CursorEngine);
  expect(CursorToken.Pointer).toBe('pointer');
});

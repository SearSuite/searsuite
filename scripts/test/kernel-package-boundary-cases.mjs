import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { findKernelPresentationPaths } from '../lib/kernel-package-boundaries.mjs';
const kernel = '@searsuite/sear-assembly-sheet-kernel';
test('accepts business-only dependencies', () => {
  assert.deepEqual(findKernelPresentationPaths(new Map([[kernel, ['@searsuite/sear-domain-sheet']]])), []);
});
test('rejects presentation hidden behind a neutral intermediate package', () => {
  const render = '@searsuite/sear-render-node';
  assert.deepEqual(
    findKernelPresentationPaths(
      new Map([
        [kernel, ['bridge']],
        ['bridge', [render]],
      ]),
    ),
    [[kernel, 'bridge', render]],
  );
});
test('rejects visual Sheet composition from Headless', () => {
  const headless = '@searsuite/sear-assembly-headless',
    setup = '@searsuite/sear-assembly-setup';
  assert.deepEqual(findKernelPresentationPaths(new Map([[headless, [setup]]])), [[headless, setup]]);
});
test('terminates traversal when a malformed dependency graph contains a cycle', () => {
  assert.deepEqual(
    findKernelPresentationPaths(
      new Map([
        [kernel, ['bridge']],
        ['bridge', [kernel]],
      ]),
    ),
    [],
  );
});
test('rejects rendering reached through the independent document kernel', () => {
  const doc = '@searsuite/sear-assembly-doc-kernel';
  const render = '@searsuite/sear-render-metrics';
  assert.deepEqual(
    findKernelPresentationPaths(
      new Map([
        [doc, ['document-feature']],
        ['document-feature', [render]],
      ]),
    ),
    [[doc, 'document-feature', render]],
  );
});

test('rejects measured layout services in business-only runtimes', () => {
  const doc = '@searsuite/sear-assembly-doc-kernel';
  const layout = '@searsuite/sear-domain-editor';
  assert.deepEqual(findKernelPresentationPaths(new Map([[doc, [layout]]])), [[doc, layout]]);
});

test('rejects a visual dependency reached through the Board kernel', () => {
  const board = '@searsuite/sear-assembly-board-kernel';
  const render = '@searsuite/sear-render-context';
  assert.deepEqual(findKernelPresentationPaths(new Map([
    [board, ['board-feature']],
    ['board-feature', [render]],
  ])), [[board, 'board-feature', render]]);
});

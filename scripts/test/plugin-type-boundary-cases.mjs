import { strict as assert } from 'node:assert';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const pluginCheck = fileURLToPath(new URL('../check-plugin-type-boundaries.mjs', import.meta.url));
const commandCheck = fileURLToPath(new URL('../check-command-boundaries.mjs', import.meta.url));
const diCheck = fileURLToPath(new URL('../check-di-boundaries.mjs', import.meta.url));
function audit(files, script = pluginCheck) {
  const root = mkdtempSync(join(tmpdir(), 'searsuite-plugin-boundary-'));
  try {
    const sources = {
      'package.json': JSON.stringify({ name: 'extension-contract-fixture' }),
      'tsconfig.json': JSON.stringify({
        compilerOptions: {
          target: 'ES2022', module: 'commonjs', strict: true, noEmit: true, experimentalDecorators: true,
          paths: { '@searsuite/*': ['./contracts/*/index.ts'] },
        },
        include: ['**/*.ts'],
      }),
      'base.ts': "export {StatePlugin as Plugin} from '@searsuite/sear-domain-state';",
      'contracts/sear-domain-state/index.ts': 'export abstract class StatePlugin<T> { abstract read(): T; }',
      'contracts/sear-render-event-engine/index.ts': `
        export interface ViewExtension { readonly role: 'view'; }
        export abstract class ViewExtensionBase implements ViewExtension { readonly role = 'view' as const; }
      `,
      ...files,
    };
    for (const [file, contents] of Object.entries(sources)) {
      const target = resolve(root, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, contents);
    }
    const checkArguments = script === pluginCheck ? ['--project', 'tsconfig.json', '--json', 'audit.json'] : [];
    const result = spawnSync(process.execPath, [script, ...checkArguments], { encoding: 'utf8', cwd: root });
    const report =
      script === pluginCheck && (result.status === 0 || result.stderr.includes('Plugin type boundary check failed'))
        ? JSON.parse(readFileSync(join(root, 'audit.json'), 'utf8'))
        : null;
    return { ...result, report };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('accepts neutral state and inherited plugin contracts even when the implementation has another name', () => {
  const result = audit({
    'main.ts':
      "import {Plugin as Base} from './base'; export class Feature extends Base<readonly string[]> { read(){return ['value'];} }",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.report.declarations.some((name) => name.endsWith('Feature')));
});

test('rejects render types hidden behind an imported alias and a neutral wrapper', () => {
  const result = audit({
    'render/package.json': '{"name":"@searsuite/sear-render-context"}',
    'render/types.ts': 'export interface PaintContext { paint(): void; }',
    'wrapper.ts':
      "import type {PaintContext as Drawing} from './render/types'; export interface Options { adapter: Drawing; }",
    'main.ts':
      "import {Plugin} from './base'; import type {Options} from './wrapper'; export class Feature extends Plugin<null>{ constructor(options:Options){super();} read(){return null;} }",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /wrapper\.ts.*Options[\s\S]*render\/types\.ts/);
});

test('rejects Core references reached through plugin state', () => {
  const result = audit({
    'core/package.json': '{"name":"@searsuite/sear-assembly-core"}',
    'core/types.ts': 'export interface Runtime { execute(): void; }',
    'main.ts':
      "import {Plugin} from './base'; import type {Runtime} from './core/types'; type State={runtime:Runtime}; export class Feature extends Plugin<State> { constructor(readonly state:State){super();} read(){return this.state;} }",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /core\/types\.ts/);
});

test('rejects old rendering hooks inherited from a helper class', () => {
  const result = audit({
    'main.ts':
      "import {Plugin} from './base'; abstract class Presentation extends Plugin<null>{render(){return null;}} export class Feature extends Presentation {read(){return null;}}",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /obsolete view hook render/);
});

test('checks anonymous plugin implementations', () => {
  const result = audit({
    'main.ts':
      "import {Plugin} from './base'; export const Feature = class extends Plugin<null>{read(){return null;} onRender(){} };",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /obsolete view hook onRender/);
});

test('fails unresolved types instead of treating them as proof of neutrality', () => {
  const result = audit({
    'main.ts':
      "import {Plugin} from './base'; import type {Context} from './missing'; export class Feature extends Plugin<Context>{read():Context{throw 0;}}",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Cannot find module/);
});

test('rejects compatibility exports through a composition package', () => {
  const result = audit({
    'assembly/package.json': '{"name":"@searsuite/sear-assembly-setup"}',
    'assembly/index.ts': "export {Plugin} from '../base';",
    'main.ts': "import {Plugin} from './assembly'; export class Feature extends Plugin<null>{read(){return null;}}",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /composition entry point re-exports plugin Plugin/);
});

for (const path of ['spec/fixture.ts', 'scripts/fixture.ts', 'spec/fixture.js', 'scripts/fixture.mjs']) {
  test(`checks old hooks in ${path}`, () => {
    const result = audit({
      [path]:
        "import {Plugin} from '../base'; export class Feature extends Plugin { read(){return null;} render(){return [];} }",
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /obsolete view hook render/);
  });
}
test('does not mistake a neutral test fixture for its surrounding visual package', () => {
  const result = audit({
    'package.json': '{"name":"@searsuite/sear-assembly-core"}',
    'contracts/sear-domain-state/package.json': '{"name":"@searsuite/sear-domain-state"}',
    'base.ts': '',
    'spec/fixture.ts': "import {StatePlugin} from '@searsuite/sear-domain-state'; export class Feature extends StatePlugin<null>{read(){return null;}}",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.report.declarations.some((name) => name.endsWith('Feature')));
});

test('rejects state reduction hooks left on presentation extensions', () => {
  const result = audit({
    'main.ts': `
      import type {ViewExtension as Role} from '@searsuite/sear-render-event-engine';
      type Presentation = Role;
      export class Feature implements Presentation {
        readonly role = 'view' as const;
        apply(){return null;}
        registerState(){return null;}
      }
    `,
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /business state hook on view apply/);
  assert.match(result.stderr, /business state hook on view registerState/);
});

test('classifies a view named Plugin through its aliased presentation base', () => {
  const result = audit({
    'contracts/sear-render-event-engine/package.json': '{"name":"@searsuite/sear-render-event-engine"}',
    'assembly/package.json': '{"name":"@searsuite/sear-assembly-setup"}',
    'assembly/index.ts': `
      import {ViewExtensionBase} from '@searsuite/sear-render-event-engine';
      export abstract class EditorView extends ViewExtensionBase { registerKeyboardHandlers?(): void; }
    `,
    'main.ts': `
      import * as assembly from './assembly';
      const Base = assembly.EditorView;
      export class HandlePlugin extends Base { destroyView() {} }
    `,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.report.viewDeclarations.some((name) => name.endsWith('HandlePlugin')));
  assert.ok(!result.report.declarations.some((name) => name.endsWith('HandlePlugin')));
});

test('ignores unrelated declarations with the same names as editor contracts', () => {
  const result = audit({
    'main.ts': `
      class StatePlugin { render(){} }
      class ViewExtensionBase { apply(){} }
      class ForeignPlugin extends StatePlugin {}
      class ForeignView extends ViewExtensionBase {}
      type OptionsPlugin = { render(): void };
    `,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.report.declarations.every((name) => !name.startsWith('main.ts')));
  assert.ok(result.report.viewDeclarations.every((name) => !name.startsWith('main.ts')));
});

test('audits workbook and embedded editing contributions through their own contracts', () => {
  const result = audit({
    'contracts/sear-assembly-workbook-kernel/index.ts': 'export abstract class WorkbookPlugin {}',
    'contracts/sear-assembly-doc/index.ts': 'export interface SheetEmbeddedEditorPlugin { readonly key: string; }',
    'main.ts': `
      import * as workbook from '@searsuite/sear-assembly-workbook-kernel';
      import type {SheetEmbeddedEditorPlugin as Policy} from '@searsuite/sear-assembly-doc';
      export class WorkbookFeature extends workbook.WorkbookPlugin { render(){} }
      export class EmbeddedPolicy implements Policy { readonly key = 'edit'; destroyView(){} }
    `,
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /WorkbookFeature: obsolete view hook render/);
  assert.match(result.stderr, /EmbeddedPolicy: obsolete view hook destroyView/);
});

test('checks JavaScript assembly options against the actual editor factory signature', () => {
  const result = audit({
    'contracts/sear-assembly-commands/index.ts': 'export interface SheetEditor { readonly sheet: true; }',
    'editor.ts': `
      import type {SheetEditor} from '@searsuite/sear-assembly-commands';
      export function mount(options: { sheetState: unknown }): SheetEditor { return { sheet: true }; }
      export function mountView(options: { viewport: object }): SheetEditor { return { sheet: true }; }
    `,
    'scripts/fixture.mjs':
      `import { mount as connect, mountView } from '../editor';
       function createHeadlessEditor(options) {}
       createHeadlessEditor({viewport:{width:1,height:1}});
       mountView({viewport:{width:1,height:1}});
       connect({sheetState:{},viewport:{width:1,height:1}});`,
  });
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.report.violations.length, 1);
  assert.match(result.stderr, /obsolete option viewport on connect/);
});

test('command boundary resolves the actual committed-state parent through aliases', () => {
  const result = audit({
    'contracts/sear-domain-matrix/index.ts': 'export class CSRMatrix {}',
    'packages/sear-assembly-commands/src/index.ts': '',
    'packages/feature/src/state.ts': `
      import * as domain from '@searsuite/sear-domain-matrix';
      class CSRMatrix {}
      class Local extends CSRMatrix { #allowed = 0; }
      const Base = domain.CSRMatrix;
      class Intermediate extends Base {}
      class Committed extends Intermediate { #opaque = 0; }
    `,
  }, commandCheck);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /CSRMatrix state classes cannot store opaque private fields \(#opaque\)/);
  assert.doesNotMatch(result.stderr, /#allowed/);
});

test('DI boundary recognizes real decorators through aliases and ignores unrelated decorators', () => {
  const result = audit({
    'contracts/sear-foundation-di/index.ts': `
      export function Injectable(): ClassDecorator { return () => {}; }
      export function Inject(id: unknown): ParameterDecorator { return () => {}; }
    `,
    'packages/feature/src/service.ts': `
      import { Injectable as Service, Inject as Supply } from '@searsuite/sear-foundation-di';
      class Dependency {}
      @Service()
      class Feature { constructor(@Supply(Dependency) broken = new Dependency()) {} }
      function Injectable(): ClassDecorator { return () => {}; }
      function Inject(id: unknown): ParameterDecorator { return () => {}; }
      @Injectable()
      class Other { constructor(@Inject(Dependency) allowed = new Dependency()) {} }
    `,
  }, diCheck);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /injected dependency broken must be supplied/);
  assert.doesNotMatch(result.stderr, /injected dependency allowed/);
});

test('shared presentation plugins have the same business boundary as editor views', () => {
  const result = audit({
    'contracts/sear-assembly-plugin/index.ts': 'export abstract class PresentationPlugin {}',
    'main.ts': `
      import { PresentationPlugin as Extension } from '@searsuite/sear-assembly-plugin';
      export class CursorFeature extends Extension { apply() {} }
    `,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /business state hook on view apply/);
});

test('rejects business hooks in injected BaseBook navigation implementations', () => {
  const result = audit({
    'contracts/sear-assembly-setup/index.ts': 'export abstract class BaseBookNavigationView { abstract render(): readonly unknown[]; }',
    'main.ts': `
      import { BaseBookNavigationView as Navigation } from '@searsuite/sear-assembly-setup';
      export class Alternate extends Navigation { render() { return []; } apply(){} }
    `,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /business state hook on view apply/);
});

test('platform implementations require both a host prefix and the matching source directory', () => {
  const result = audit({
    'contracts/sear-assembly-setup/index.ts': 'export abstract class BaseBookNavigationView { abstract render(): readonly unknown[]; }',
    'src/flat.ts': `
      import { BaseBookNavigationView as Navigation } from '@searsuite/sear-assembly-setup';
      export class GenericPane extends Navigation { render() { return []; } }
      export class WebPane extends Navigation { render() { return []; } }
      export class HeadlessInput {}
    `,
    'src/web/toolbar.ts': 'export class Toolbar {}',
    'src/node/web.ts': 'export class WebInput {}',
    'src/native/navigation.ts': `
      import { BaseBookNavigationView } from '@searsuite/sear-assembly-setup';
      export class NativeNavigation extends BaseBookNavigationView { render() { return []; } }
    `,
    'src/node/platform.ts': 'export class NodePlatform {}',
    'src/web/navigation.ts': 'export class WebNavigation {}',
    'src/headless/input.ts': 'export class HeadlessKeyboard {}',
    'src/contract.ts': 'export abstract class Navigation {}',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /GenericPane: navigation implementation/);
  assert.match(result.stderr, /WebPane: platform implementation requires Web prefix and web/);
  assert.match(result.stderr, /HeadlessInput: platform implementation requires Headless prefix and headless/);
  assert.match(result.stderr, /Toolbar: platform implementation requires Web/);
  assert.match(result.stderr, /WebInput: platform implementation requires Node/);
  assert.equal(result.report.violations.length, 5);
});

test('navigation implementations cannot draw through aliased or inferred rendering contexts', () => {
  const result = audit({
    'contracts/sear-assembly-setup/index.ts': 'export abstract class BaseBookNavigationView { abstract render(): readonly unknown[]; }',
    'contracts/sear-render-context/index.ts': `
      export abstract class RenderContext { abstract fillText(text: string): void; }
      export declare function surface(): RenderContext;
    `,
    'src/web/navigation.ts': `
      import { BaseBookNavigationView as Navigation } from '@searsuite/sear-assembly-setup';
      import { RenderContext as Surface, surface } from '@searsuite/sear-render-context';
      export class WebDirect extends Navigation {
        constructor(readonly context: Surface) { super(); }
        render() { this.context.fillText('title'); return []; }
      }
      export class WebCallback extends Navigation {
        render() { return [() => surface().fillText('title')]; }
      }
      export class WebNodes extends Navigation {
        render() { return [{ text: 'title' }]; }
      }
    `,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /WebDirect: navigation views must return render nodes/);
  assert.match(result.stderr, /navigation views cannot call drawing APIs/);
  assert.doesNotMatch(result.stderr, /WebNodes:/);
});

test('editor views project nodes and can read scale, but neither draw directly nor defer drawing to a callback', () => {
  const result = audit({
    'contracts/sear-render-context/index.ts': `
      export abstract class RenderContext { abstract getViewScale(): number; abstract rect(): void; }
      export declare function paintBox(context: RenderContext): void;
      export declare function surface(): RenderContext;
    `,
    'contracts/sear-render-node/index.ts': 'export abstract class Node { abstract drawScene(): void; }',
    'src/views.ts': `
      import { ViewExtensionBase as View } from '@searsuite/sear-render-event-engine';
      import { surface, paintBox as box } from '@searsuite/sear-render-context';
      import { Node } from '@searsuite/sear-render-node';
      export class Wrapped extends View { render() { box(surface()); } }
      export class Deferred extends View { render() { return () => surface().rect(); } }
      export class Eager extends View { render(node: Node) { node.drawScene(); } }
      export class Native extends View { render(canvas: HTMLCanvasElement) { canvas.getContext('2d')!.fillRect(1,2,3,4); } }
      export class Projection extends View { render(node: Node) { return { node, scale: surface().getViewScale() }; } }
    `,
  });
  assert.equal(result.status, 1);
  for (const name of ['rect', 'drawScene', 'fillRect', 'paintBox']) assert.ok(result.stderr.includes('drawing APIs (' + name + ')'), result.stderr);
  assert.equal(result.stderr.match(/views cannot call drawing APIs/g)?.length, 4);
});

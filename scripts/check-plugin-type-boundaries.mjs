import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { dirname, resolve, relative, sep } from 'node:path';
import ts from 'typescript';
import { createProjectProgram, createTypeHierarchy } from './lib/type-hierarchy.mjs';
import { extensionRoles } from './lib/extension-roles.mjs';

const args = process.argv.slice(2);
const argument = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const project = resolve(argument('--project') ?? 'tsconfig.json');
const root = dirname(project);
const production = (file) => {
  const path = relative(root, file).split(sep).join('/');
  return (
    !path.startsWith('../') &&
    !/(^|\/)(?:dist|node_modules|vendor|\.generated)(\/|$)/.test(path) &&
    /\.[cm]?[jt]sx?$/.test(path) &&
    !path.endsWith('.d.ts')
  );
};
const authoredFiles = ts.sys.readDirectory(
  root,
  ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'],
  ['**/node_modules/**', '**/dist/**', '**/vendor/**', '**/.generated/**', '**/coverage/**', '**/.git/**'],
);
const program = createProjectProgram(
  project,
  (files) => [...new Set([...files, ...authoredFiles])].filter(production),
  { allowJs: true },
);
const hierarchy = createTypeHierarchy(program, project);
const { checker } = hierarchy;
const isNavigationView = hierarchy.derivesFrom([
  hierarchy.contract('@searsuite/sear-assembly-setup', 'BaseBookNavigationView'),
]);
const { isBusinessPlugin, isViewExtension } = extensionRoles(hierarchy);
const options = program.getCompilerOptions();
const packageNames = new Map();
const packageName = (file) => {
  let path = dirname(file);
  const visited = [];
  while (!packageNames.has(path)) {
    visited.push(path);
    const manifest = resolve(path, 'package.json');
    if (existsSync(manifest)) {
      packageNames.set(path, JSON.parse(readFileSync(manifest, 'utf8')).name ?? '');
      break;
    }
    const parent = dirname(path);
    if (parent === path) {
      packageNames.set(path, '');
      break;
    }
    path = parent;
  }
  const name = packageNames.get(path);
  for (const entry of visited) packageNames.set(entry, name);
  return name;
};
const forbidden = (file) => {
  if (/(?:^|\/)(?:spec|test|tests|scripts)(?:\/|$)/.test(relative(root, file).split(sep).join('/'))) return false;
  const name = packageName(file);
  return (
    /^@searsuite\/sear-render(?:-|$)/.test(name) ||
    /^@searsuite\/sear-assembly-(?:core|setup|workbook)$/.test(name) ||
    name === '@searsuite/sear-sheet-editor-contract'
  );
};
const resolutionErrors = [
  ...program.getSyntacticDiagnostics(),
  ...program
    .getSemanticDiagnostics()
    .filter((diagnostic) => [2304, 2305, 2307, 2552, 2694, 7016].includes(diagnostic.code)),
].filter((diagnostic) => diagnostic.file && !diagnostic.file.fileName.includes('/node_modules/'));
if (resolutionErrors.length) {
  console.error(
    ts.formatDiagnosticsWithColorAndContext(resolutionErrors, {
      getCanonicalFileName: (file) => file,
      getCurrentDirectory: () => root,
      getNewLine: () => '\n',
    }),
  );
  process.exit(1);
}
const declarations = [];
const candidate = (node) =>
  ts.isClassDeclaration(node) ||
  ts.isClassExpression(node) ||
  ts.isInterfaceDeclaration(node) ||
  ts.isTypeAliasDeclaration(node);
const viewDeclarations = [];
for (const file of program.getSourceFiles()) {
  if (!production(file.fileName)) continue;
  const visit = (node) => {
    if (candidate(node) && isBusinessPlugin(node)) declarations.push(node);
    if (candidate(node) && isViewExtension(node)) viewDeclarations.push(node);
    ts.forEachChild(node, visit);
  };
  visit(file);
}
const dependencyCache = new Map();
const dependencies = (declaration) => {
  if (dependencyCache.has(declaration)) return dependencyCache.get(declaration);
  const result = new Set();
  const visit = (node) => {
    if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) {
      let symbol = checker.getSymbolAtLocation(node);
      if (symbol?.flags & ts.SymbolFlags.Alias) {
        for (const imported of symbol.declarations ?? []) {
          let statement = imported;
          while (statement && !ts.isImportDeclaration(statement)) statement = statement.parent;
          if (!statement || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
          const resolved = ts.resolveModuleName(
            statement.moduleSpecifier.text,
            imported.getSourceFile().fileName,
            options,
            ts.sys,
          ).resolvedModule;
          if (resolved && forbidden(resolved.resolvedFileName)) {
            const source =
              program.getSourceFile(resolved.resolvedFileName) ??
              ts.createSourceFile(
                resolved.resolvedFileName,
                readFileSync(resolved.resolvedFileName, 'utf8'),
                ts.ScriptTarget.Latest,
                true,
              );
            result.add(source);
          }
        }
        symbol = checker.getAliasedSymbol(symbol);
      }
      for (const dependency of symbol?.declarations ?? []) {
        if (dependency !== declaration && !dependency.getSourceFile().fileName.includes('/node_modules/typescript/'))
          result.add(dependency);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(declaration);
  dependencyCache.set(declaration, result);
  return result;
};
const viewHooks = new Set([
  'render',
  'dirtyRect',
  'onRender',
  'onMouseDown',
  'onMouseMove',
  'onMouseUp',
  'onDblClick',
  'initializeView',
  'destroyView',
  'onCoreInitialized',
  'registerCellVisualReaders',
  'onResize',
  'onScroll',
  'onClick',
  'registerKeyboardHandlers',
  'getPluginConfig',
  'getConfig',
]);
const describe = (node) => {
  const source = node.getSourceFile();
  const location = source.getLineAndCharacterOfPosition(node.getStart(source));
  return `${relative(root, source.fileName)}:${location.line + 1} ${
    node.name?.getText(source) ?? ts.SyntaxKind[node.kind]
  }`;
};
const violations = [];

const platformDirectories = new Map([
  ['web', 'Web'],
  ['node', 'Node'],
  ['headless', 'Headless'],
]);

function platformPrefix(owner, folders, name) {
  if (/^@searsuite\/sear-(?:browser-adapters|plugin-web-.+)$/.test(owner)) return 'Web';
  if (owner === '@searsuite/sear-node-adapters') return 'Node';
  for (const folder of folders) {
    if (platformDirectories.has(folder)) return platformDirectories.get(folder);
  }
  // The shared Web service protocol is available on every platform.
  if (owner === '@searsuite/sear-foundation-platform' && name === 'WebServiceError') return;
  if (/^(?:Browser|DOM|SearWeb)[A-Z]/.test(name)) return 'Web';
  return /^(Web|Headless|Node)(?=[A-Z])/.exec(name)?.[1];
}

/** Check concrete adapter declarations independently of their exported aliases. */
function checkPlatformImplementation(node) {
  if (!ts.isClassLike(node) || !node.name || ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Abstract) return;
  const file = node.getSourceFile().fileName;
  const path = relative(root, file).split(sep).join('/');
  if (/(^|\/)(?:spec|fixtures|__tests__|scripts)\/|\.(?:test|spec)\./.test(path)) return;
  const parts = path.split('/');
  const sourceIndex = parts.lastIndexOf('src');
  if (sourceIndex === -1) return;
  const folders = parts.slice(sourceIndex + 1, -1);
  const name = node.name.text;
  const prefix = platformPrefix(packageName(file), folders, name);
  if (prefix) {
    const directory = prefix.toLowerCase();
    if (!name.startsWith(prefix) || !folders.includes(directory)) {
      violations.push(`${describe(node)}: platform implementation requires ${prefix} prefix and ${directory}/ directory`);
    }
  } else if (isNavigationView(node)) {
    const host = /^[A-Z][a-z]+(?=[A-Z])/.exec(name)?.[0].toLowerCase();
    if (!host || folders.at(-1) !== host) {
      violations.push(`${describe(node)}: navigation implementation requires a matching platform prefix and directory`);
    }
  }
}

for (const file of program.getSourceFiles()) {
  if (!production(file.fileName) || !forbidden(file.fileName) || !file.fileName.endsWith('/index.ts')) continue;
  const module = checker.getSymbolAtLocation(file);
  if (!module) continue;
  for (let symbol of checker.getExportsOfModule(module)) {
    const exportedName = symbol.name;
    if (symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    if (symbol.declarations?.some((node) => candidate(node) && isBusinessPlugin(node)))
      violations.push(`${relative(root, file.fileName)}: composition entry point re-exports plugin ${exportedName}`);
  }
}
for (const plugin of declarations) {
  const pluginType = checker.getTypeAtLocation(plugin);
  const instanceType = pluginType.getConstructSignatures()[0]?.getReturnType() ?? pluginType;
  for (const member of instanceType.getProperties())
    if (viewHooks.has(member.name)) violations.push(`${describe(plugin)}: obsolete view hook ${member.name}`);
  const queue = [[plugin]],
    visited = new Set();
  while (queue.length) {
    const chain = queue.shift(),
      node = chain.at(-1);
    if (visited.has(node)) continue;
    visited.add(node);
    if (forbidden(node.getSourceFile().fileName)) {
      violations.push(chain.map(describe).join(' -> '));
      break;
    }
    if (
      /\/node_modules\//.test(node.getSourceFile().fileName) &&
      !packageName(node.getSourceFile().fileName).startsWith('@searsuite/')
    )
      continue;
    for (const dependency of dependencies(node)) if (!visited.has(dependency)) queue.push([...chain, dependency]);
  }
}
// Inspect resolved signatures, including aliases, nested callbacks and inferred drawing surfaces.
const drawingMethods = new Set([
  'beginFrame', 'beginPath', 'closePath', 'fill', 'stroke', 'rect', 'clearRect', 'strokeRect', 'fillRect',
  'setLineWidth', 'setLineDash', 'setStrokeStyle', 'setFillStyle', 'clip', 'moveTo', 'lineTo', 'setFont',
  'fillText', 'strokeText', 'putImageData', 'drawImage', 'translate', 'resetTransform', 'setTransform', 'save', 'restore',
  'setViewScale', 'drawArrays', 'drawElements', 'arc', 'arcTo', 'rotate', 'scale', 'transform',
]);
const nativeSurfaces = new Set([
  'CanvasRenderingContext2D', 'OffscreenCanvasRenderingContext2D', 'WebGLRenderingContext', 'WebGL2RenderingContext',
]);
const renderNodes = hierarchy.derivesFrom([hierarchy.contract('@searsuite/sear-render-node', 'Node')]);
const drawingContexts = hierarchy.derivesFrom([
  hierarchy.contract('@searsuite/sear-render-context', 'RenderContext'),
]);
function checkViewProjection(view) {
  const navigation = isNavigationView(view);
  const inspect = (node) => {
    if (navigation && ts.isIdentifier(node)) {
      let symbol = checker.getSymbolAtLocation(node);
      if (symbol?.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
      if (symbol?.declarations?.some(drawingContexts) || nativeSurfaces.has(symbol?.name)) {
        violations.push(`${describe(view)}: navigation views must return render nodes without a drawing context`);
        return;
      }
    }
    if (ts.isCallExpression(node)) {
      const method = checker.getResolvedSignature(node)?.declaration;
      const name = method?.name?.getText();
      const owner = method?.parent;
      const native = owner && /^(?:Canvas|OffscreenCanvas|WebGL)/.test(owner.name?.getText() ?? '') &&
        owner.getSourceFile().isDeclarationFile;
      const helper = name && /^(?:draw|paint|append[A-Z].*Path|applyClip)/.test(name) &&
        method.parameters?.some((parameter) => {
          const type = checker.getTypeAtLocation(parameter);
          return type.symbol?.declarations?.some(drawingContexts);
        });
      if (owner && (helper ||
        (drawingContexts(owner) && (navigation || drawingMethods.has(name))) ||
        (native && drawingMethods.has(name)) ||
        (['drawScene', 'drawHit', 'draw', 'clear'].includes(name) && renderNodes(owner))
      )) {
        violations.push(`${describe(node)}: ${navigation ? 'navigation ' : ''}views cannot call drawing APIs (${name})`);
      }
    }
    ts.forEachChild(node, inspect);
  };
  inspect(view);
}

for (const view of viewDeclarations) {
  checkViewProjection(view);
  const type = checker.getTypeAtLocation(view);
  const instance = type.getConstructSignatures()[0]?.getReturnType() ?? type;
  for (const member of instance.getProperties())
    if (
      ['registerState', 'apply', 'registerCellStyles', 'projectTransaction', 'transactionOT', 'documentState'].includes(
        member.name,
      )
    )
      violations.push(`${describe(view)}: business state hook on view ${member.name}`);
}

const editorTypes = [
  hierarchy.contract('@searsuite/sear-assembly-commands', 'SheetEditor'),
  hierarchy.contract('@searsuite/sear-assembly-commands', 'DocEditor'),
  hierarchy.contract('@searsuite/sear-assembly-base-kernel', 'BaseBook'),
  hierarchy.contract('@searsuite/sear-assembly-board-kernel', 'BoardEditor'),
  hierarchy.contract('@searsuite/sear-assembly-workbook-kernel', 'WorkbookEditor'),
].filter(Boolean).map((symbol) => checker.getDeclaredTypeOfSymbol(symbol));
const legacyAssemblyOptions = new Set([
  'viewport', 'viewExtensions', 'sheetViews', 'embeddedEditor', 'presentation', 'documentState',
]);

function checkAssemblyOptions(call) {
  const input = call.arguments[0];
  if (!input || !ts.isObjectLiteralExpression(input)) return;
  const keys = input.properties.flatMap((property) => {
    const name = property.name;
    return name && (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) && legacyAssemblyOptions.has(name.text)
      ? [name.text] : [];
  });
  if (!keys.length) return;
  const signature = checker.getResolvedSignature(call);
  const parameter = signature?.getParameters()[0];
  if (!parameter) return;
  const result = signature.getReturnType();
  if (result.flags & (ts.TypeFlags.Any | ts.TypeFlags.Never) ||
      !editorTypes.some((editor) => checker.isTypeAssignableTo(result, editor))) return;
  const inputType = checker.getTypeOfSymbolAtLocation(parameter, input);
  if (inputType.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return;
  const members = inputType.isUnion() ? inputType.types : [inputType];
  for (const key of keys) {
    if (!members.some((member) => member.getProperty(key) || member.getStringIndexType()))
      violations.push(`${describe(call)}: obsolete option ${key} on ${call.expression.getText()}`);
  }
}

for (const file of program.getSourceFiles()) {
  if (!production(file.fileName)) continue;
  const visit = (node) => {
    if (ts.isCallExpression(node)) checkAssemblyOptions(node);
    checkPlatformImplementation(node);
    ts.forEachChild(node, visit);
  };
  visit(file);
}
const result = {
  project,
  declarations: declarations.map(describe),
  viewDeclarations: viewDeclarations.map(describe),
  violations,
};
if (argument('--json')) writeFileSync(resolve(argument('--json')), JSON.stringify(result, null, 2) + '\n');
if (violations.length) {
  console.error('Plugin type boundary check failed:\n' + violations.join('\n'));
  process.exitCode = 1;
} else console.log(`Plugin type boundary check passed for ${declarations.length} business and ${viewDeclarations.length} view declarations.`);

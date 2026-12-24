import { join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { createProjectProgram, createTypeHierarchy } from './lib/type-hierarchy.mjs';

const root = join(process.cwd(), 'packages') + sep;
const isProduction = (file) => file.startsWith(root) && !/(^|\/)(?:dist|node_modules|spec)\//.test(file) &&
  file.endsWith('.ts') && !file.endsWith('.d.ts');
const project = resolve('tsconfig.json');
const program = createProjectProgram(project, (files) => files.filter(isProduction));
const { checker, contract } = createTypeHierarchy(program, project);
const diContract = (name) => contract('@searsuite/sear-foundation-di', name);
const injectableDecorators = [diContract('Injectable'), diContract('Singleton')].filter(Boolean);
const injectDecorators = [diContract('Inject')].filter(Boolean);
const violations = [];

function decoratorsOf(node) {
  return ts.canHaveDecorators(node) ? ts.getDecorators(node) ?? [] : [];
}

function hasDecorator(node, symbols) {
  return decoratorsOf(node).some((decorator) => {
    const expression = decorator.expression;
    if (!ts.isCallExpression(expression)) return false;
    const declaration = checker.getResolvedSignature(expression)?.getDeclaration();
    return declaration?.name && symbols.includes(checker.getSymbolAtLocation(declaration.name));
  });
}

function inspectSource(sourceFile) {
  function visit(node) {
    if (ts.isClassLike(node) && hasDecorator(node, injectableDecorators)) {
      for (const member of node.members) {
        if (!ts.isConstructorDeclaration(member)) continue;
        for (const parameter of member.parameters) {
          if (!hasDecorator(parameter, injectDecorators) || !parameter.initializer) continue;
          if (!ts.isNewExpression(parameter.initializer)) continue;
          const line = sourceFile.getLineAndCharacterOfPosition(parameter.getStart(sourceFile)).line + 1;
          violations.push(
            `${relative(process.cwd(), sourceFile.fileName)}:${line}: injected dependency ${parameter.name.getText(sourceFile)} ` +
              `must be supplied by the owning container, not constructed as a default value`,
          );
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
}

for (const source of program.getSourceFiles()) {
  if (isProduction(source.fileName)) inspectSource(source);
}

if (violations.length > 0) {
  console.error('DI boundary check failed:\n' + violations.join('\n'));
  process.exit(1);
}

console.log('DI boundary check passed.');

import ts from 'typescript';

/** Creates the compiler program used by the architecture checks. */
export function createProjectProgram(project, selectFiles = (files) => files, options = {}) {
  const config = ts.getParsedCommandLineOfConfigFile(project, { noEmit: true, ...options }, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic(diagnostic) {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
    },
  });
  if (!config) throw new Error(`Cannot load ${project}.`);
  return ts.createProgram(selectFiles(config.fileNames), config.options);
}

/** Resolves role contracts to their actual exported symbols and follows explicit type relationships. */
export function createTypeHierarchy(program, project) {
  const checker = program.getTypeChecker();
  const exportsByModule = new Map();

  function unalias(symbol) {
    return symbol?.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  }

  function moduleExports(packageName) {
    if (!exportsByModule.has(packageName)) {
      const resolved = ts.resolveModuleName(packageName, project, program.getCompilerOptions(), ts.sys).resolvedModule;
      const source = resolved && program.getSourceFile(resolved.resolvedFileName);
      const module = source && checker.getSymbolAtLocation(source);
      const exports = module ? checker.getExportsOfModule(module) : [];
      exportsByModule.set(packageName, new Map(exports.map((symbol) => [symbol.name, unalias(symbol)])));
    }
    return exportsByModule.get(packageName);
  }

  function contract(packageName, exportName) {
    return moduleExports(packageName).get(exportName);
  }

  function derivesFrom(roots) {
    const targets = new Set(roots.filter(Boolean));
    const results = new WeakMap();

    return (declaration) => {
      if (results.has(declaration)) return results.get(declaration);
      const visited = new Set();

      function visitSymbol(symbol) {
        const resolved = unalias(symbol);
        return targets.has(resolved) || resolved?.declarations?.some(visitDeclaration) === true;
      }

      function visitType(type) {
        if (type.isIntersection()) return type.types.some(visitType);
        return visitSymbol(type.aliasSymbol) || visitSymbol(type.getSymbol());
      }

      function visitReference(reference) {
        return visitSymbol(checker.getSymbolAtLocation(reference.expression ?? reference.typeName ?? reference)) ||
          visitType(checker.getTypeAtLocation(reference));
      }

      function visitDeclaration(node) {
        if (visited.has(node)) return false;
        visited.add(node);
        if (targets.has(unalias(node.name && checker.getSymbolAtLocation(node.name)))) return true;
        if (ts.isTypeAliasDeclaration(node)) return visitReference(node.type);
        return (node.heritageClauses ?? []).some((clause) => clause.types.some(visitReference));
      }

      const matches = targets.size > 0 && visitDeclaration(declaration);
      results.set(declaration, matches);
      return matches;
    };
  }

  return { contract, derivesFrom, checker };
}

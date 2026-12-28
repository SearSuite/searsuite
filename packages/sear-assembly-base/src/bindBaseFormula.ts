import {
  FormulaErrorCode,
  FormulaNodeKind as Kind,
  type FormulaAST,
  type IFunctionRegistry,
} from '@searsuite/sear-domain-formula-engine';

/** Bind structured names to a virtual row, keeping field IDs independent of display order. */
export function bindBaseFormula(
  node: FormulaAST,
  columns: ReadonlyMap<string, number>,
  functions: IFunctionRegistry,
): FormulaAST {
  const bind = (child: FormulaAST) => bindBaseFormula(child, columns, functions);
  function reference(id: string): FormulaAST {
    const col = columns.get(id);
    return col === undefined
      ? { kind: Kind.Error, code: FormulaErrorCode.Reference }
      : { kind: Kind.Cell, row: 0, col, absCol: true, absRow: true };
  }
  switch (node.kind) {
    case Kind.Name: {
      const field = /^FIELD\[([\s\S]+)\]$/i.exec(node.name);
      return field ? reference(field[1]) : { kind: Kind.Error, code: FormulaErrorCode.Name };
    }
    case Kind.Call: {
      // A quoted ID also supports literal brackets inside the field ID.
      if (node.name === 'FIELD' && node.args.length === 1 && node.args[0].kind === Kind.String)
        return reference(node.args[0].value);
      const name = node.name.toUpperCase();

      // Admission is based on evaluation capabilities, independent of the plugin or function name.
      const fn = functions.get(name);
      if (
        !fn ||
        fn.volatile ||
        fn.volatileOnViewport ||
        fn.allowReferencesOutsideHostShape ||
        fn.descriptor?.returnKind === 'array' ||
        fn.descriptor?.externalServices?.length
      )
        return { kind: Kind.Error, code: FormulaErrorCode.Name };
      return { ...node, args: node.args.map(bind) };
    }
    case Kind.Binary:
      return { ...node, left: bind(node.left), right: bind(node.right) };
    case Kind.Unary:
      return { ...node, operand: bind(node.operand) };
    case Kind.Number:
    case Kind.Boolean:
    case Kind.String:
    case Kind.Missing:
    case Kind.Error:
      return node;
    // A1, ranges, workbook references, arrays and invocations have no Base record binding.
    default:
      return { kind: Kind.Error, code: FormulaErrorCode.Reference };
  }
}

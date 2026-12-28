import {
  FormulaErrorCode,
  FormulaNodeKind as Kind,
  type FormulaAST,
  type IFunctionRegistry,
} from '@searsuite/sear-domain-formula-engine';

// Base accepts deterministic scalar functions. Keep implementations and arity rules in the shared registry.
const scalarFunctions = new Set([
  'IF',
  'IFERROR',
  'IFNA',
  'IFS',
  'SWITCH',
  'AND',
  'OR',
  'NOT',
  'XOR',
  'TRUE',
  'FALSE',
  'ABS',
  'ROUND',
  'ROUNDUP',
  'ROUNDDOWN',
  'INT',
  'MOD',
  'POWER',
  'SQRT',
  'SIGN',
  'TRUNC',
  'CEILING',
  'FLOOR',
  'SUM',
  'PRODUCT',
  'MIN',
  'MAX',
  'AVERAGE',
  'COUNT',
  'COUNTA',
  'CONCAT',
  'CONCATENATE',
  'TEXTJOIN',
  'LEN',
  'LEFT',
  'RIGHT',
  'MID',
  'LOWER',
  'UPPER',
  'TRIM',
  'SUBSTITUTE',
  'FIND',
  'SEARCH',
  'EXACT',
  'REPLACE',
  'VALUE',
  'TEXT',
  'ISBLANK',
  'ISNUMBER',
  'ISTEXT',
  'ISERROR',
  'ISNA',
  'ISLOGICAL',
  'DATE',
  'YEAR',
  'MONTH',
  'DAY',
  'WEEKDAY',
  'DAYS',
  'EDATE',
  'EOMONTH',
  'HOUR',
  'MINUTE',
  'SECOND',
  'TIME',
]);

/** Bind structured names to a virtual row, keeping field IDs independent of display order. */
export function bindBaseFormula(
  node: FormulaAST,
  columns: ReadonlyMap<string, number>,
  functions: IFunctionRegistry,
  calls: Set<string>,
): FormulaAST {
  const bind = (child: FormulaAST) => bindBaseFormula(child, columns, functions, calls);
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
      calls.add(name);
      const fn = functions.get(name);
      if (!scalarFunctions.has(name) || !fn || fn.volatile) return { kind: Kind.Error, code: FormulaErrorCode.Name };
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

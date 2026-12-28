import type { CellValue, ColumnType, DataRow, LoadedDataset, SortDirection } from '../types/dataset';
import {
  compareValues,
  isNullishCell,
  parseBooleanValue,
  parseDateTimestamp,
  parseNumericValue,
} from './formatters';
import { getEffectiveColumnType } from './schemaInference';

export type QueryResult =
  | {
      ok: true;
      columns: string[];
      rows: DataRow[];
      totalMatched: number;
      executionMs: number;
      normalizedSql: string;
      isAggregated: boolean;
    }
  | {
      ok: false;
      error: string;
      hint?: string;
    };

type TokenKind =
  | 'ident'
  | 'string'
  | 'number'
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'comma'
  | 'star'
  | 'eof';

interface Token {
  kind: TokenKind;
  value: string;
  upper: string;
  pos: number;
}

class QuerySyntaxError extends Error {
  readonly hint?: string;

  constructor(message: string, hint?: string) {
    super(message);
    this.name = 'QuerySyntaxError';
    this.hint = hint;
  }
}

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = input.length;

  while (i < n) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === ';') {
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen', value: '(', upper: '(', pos: i++ });
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen', value: ')', upper: ')', pos: i++ });
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma', value: ',', upper: ',', pos: i++ });
      continue;
    }
    if (ch === '*') {
      tokens.push({ kind: 'star', value: '*', upper: '*', pos: i++ });
      continue;
    }
    // Single-quoted string literal
    if (ch === "'") {
      const start = i++;
      let str = '';
      let closed = false;
      while (i < n) {
        if (input[i] === "'") {
          if (input[i + 1] === "'") {
            str += "'";
            i += 2;
          } else {
            i++;
            closed = true;
            break;
          }
        } else {
          str += input[i++];
        }
      }
      if (!closed) {
        throw new QuerySyntaxError(
          `Unterminated string literal at position ${start + 1}.`,
          "Wrap string values in matching single quotes, e.g. 'EMEA'.",
        );
      }
      tokens.push({ kind: 'string', value: str, upper: str.toUpperCase(), pos: start });
      continue;
    }
    // Quoted identifier ("col name" or `col name`)
    if (ch === '"' || ch === '`') {
      const quote = ch;
      const start = i++;
      let ident = '';
      let closed = false;
      while (i < n) {
        if (input[i] === quote) {
          if (input[i + 1] === quote) {
            ident += quote;
            i += 2;
          } else {
            i++;
            closed = true;
            break;
          }
        } else {
          ident += input[i++];
        }
      }
      if (!closed) {
        throw new QuerySyntaxError(`Unterminated quoted identifier at position ${start + 1}.`);
      }
      tokens.push({ kind: 'ident', value: ident, upper: ident.toUpperCase(), pos: start });
      continue;
    }
    // Two-character comparison operators
    const two = input.slice(i, i + 2);
    if (two === '!=' || two === '<>' || two === '<=' || two === '>=') {
      tokens.push({ kind: 'op', value: two, upper: two, pos: i });
      i += 2;
      continue;
    }
    if (ch === '=' || ch === '<' || ch === '>') {
      tokens.push({ kind: 'op', value: ch, upper: ch, pos: i++ });
      continue;
    }
    // Number literal (including optional leading minus when not immediately following ident/number/rparen)
    const prevKind = tokens[tokens.length - 1]?.kind;
    const isNegativeNum =
      ch === '-' &&
      /\d/.test(input[i + 1] ?? '') &&
      prevKind !== 'ident' &&
      prevKind !== 'number' &&
      prevKind !== 'rparen';
    if (/\d/.test(ch) || isNegativeNum) {
      const start = i;
      if (ch === '-') i++;
      while (i < n && /\d/.test(input[i])) i++;
      if (input[i] === '.' && /\d/.test(input[i + 1] ?? '')) {
        i++;
        while (i < n && /\d/.test(input[i])) i++;
      }
      const numStr = input.slice(start, i);
      tokens.push({ kind: 'number', value: numStr, upper: numStr, pos: start });
      continue;
    }
    // Identifier / keyword
    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      while (i < n && /[A-Za-z0-9_.-]/.test(input[i])) i++;
      const word = input.slice(start, i);
      tokens.push({ kind: 'ident', value: word, upper: word.toUpperCase(), pos: start });
      continue;
    }

    throw new QuerySyntaxError(
      `Unexpected character "${ch}" at position ${i + 1}.`,
      "Use single quotes for strings ('value') and double quotes for column names with spaces.",
    );
  }

  tokens.push({ kind: 'eof', value: '', upper: '', pos: n });
  return tokens;
}

function levenshtein(a: string, b: string): number {
  const la = a.length;
  const lb = b.length;
  if (la === 0) return lb;
  if (lb === 0) return la;
  const dp: number[] = Array.from({ length: lb + 1 }, (_, i) => i);
  for (let i = 1; i <= la; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= lb; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[lb];
}

function resolveColumnName(
  rawName: string,
  columnNames: string[],
  lowerMap: Map<string, string>,
): string {
  const exact = lowerMap.get(rawName.toLowerCase());
  if (exact) return exact;

  let best: string | null = null;
  let bestDist = Infinity;
  const target = rawName.toLowerCase();
  for (const col of columnNames) {
    const d = levenshtein(target, col.toLowerCase());
    if (d < bestDist) {
      bestDist = d;
      best = col;
    }
  }
  const threshold = Math.max(2, Math.floor(rawName.length / 2));
  throw new QuerySyntaxError(
    `Unknown column "${rawName}".`,
    best && bestDist <= threshold
      ? `Did you mean "${best}"?`
      : `Available columns: ${columnNames.slice(0, 8).join(', ')}${columnNames.length > 8 ? ', ...' : ''}`,
  );
}

type AggregateFn = 'COUNT' | 'SUM' | 'AVG' | 'MIN' | 'MAX';

interface SelectItem {
  kind: 'star' | 'column' | 'aggregate';
  column?: string;
  fn?: AggregateFn;
  alias: string;
}

interface OrderByItem {
  column: string;
  direction: SortDirection;
}

type RowPredicate = (row: DataRow) => boolean;

function likeToRegex(pattern: string, caseInsensitive: boolean): RegExp {
  let regexStr = '^';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '%') {
      regexStr += '.*';
    } else if (ch === '_') {
      regexStr += '.';
    } else {
      regexStr += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  regexStr += '$';
  return new RegExp(regexStr, caseInsensitive ? 'is' : 's');
}

function compareCells(
  cellValue: CellValue,
  literal: CellValue,
  colType: ColumnType,
  op: string,
): boolean {
  if (isNullishCell(cellValue) || literal === null) {
    return false;
  }

  let cmp: number | null = null;

  if (colType === 'numeric' || typeof literal === 'number') {
    const a = parseNumericValue(cellValue);
    const b = parseNumericValue(literal);
    if (a !== null && b !== null) {
      cmp = a - b;
    }
  }

  if (cmp === null && (colType === 'boolean' || typeof literal === 'boolean')) {
    const a = parseBooleanValue(cellValue);
    const b = parseBooleanValue(literal);
    if (a !== null && b !== null) {
      cmp = Number(a) - Number(b);
    }
  }

  if (cmp === null && colType === 'date') {
    const a = parseDateTimestamp(cellValue);
    const b = parseDateTimestamp(literal);
    if (a !== null && b !== null) {
      cmp = a - b;
    }
  }

  if (cmp === null) {
    const sa = String(cellValue).toLowerCase();
    const sb = String(literal).toLowerCase();
    cmp = sa === sb ? 0 : sa < sb ? -1 : 1;
  }

  switch (op) {
    case '=':
      return cmp === 0;
    case '!=':
    case '<>':
      return cmp !== 0;
    case '<':
      return cmp < 0;
    case '<=':
      return cmp <= 0;
    case '>':
      return cmp > 0;
    case '>=':
      return cmp >= 0;
    default:
      return false;
  }
}

class Parser {
  private tokens: Token[];
  private pos = 0;
  private columnNames: string[];
  private lowerMap: Map<string, string>;
  private typeMap: Record<string, ColumnType>;

  constructor(
    tokens: Token[],
    columnNames: string[],
    lowerMap: Map<string, string>,
    typeMap: Record<string, ColumnType>,
  ) {
    this.tokens = tokens;
    this.columnNames = columnNames;
    this.lowerMap = lowerMap;
    this.typeMap = typeMap;
  }

  private peek(offset = 0): Token {
    return this.tokens[this.pos + offset] ?? this.tokens[this.tokens.length - 1];
  }

  private consume(): Token {
    const tok = this.peek();
    this.pos++;
    return tok;
  }

  private matchKeyword(keyword: string): boolean {
    const tok = this.peek();
    if (tok.kind === 'ident' && tok.upper === keyword) {
      this.pos++;
      return true;
    }
    return false;
  }

  private isKeyword(keyword: string, offset = 0): boolean {
    const tok = this.peek(offset);
    return tok.kind === 'ident' && tok.upper === keyword;
  }

  private parseLiteral(): CellValue {
    const tok = this.peek();
    if (tok.kind === 'string') {
      this.consume();
      return tok.value;
    }
    if (tok.kind === 'number') {
      this.consume();
      return Number(tok.value);
    }
    if (tok.kind === 'ident' && tok.upper === 'TRUE') {
      this.consume();
      return true;
    }
    if (tok.kind === 'ident' && tok.upper === 'FALSE') {
      this.consume();
      return false;
    }
    if (tok.kind === 'ident' && tok.upper === 'NULL') {
      this.consume();
      return null;
    }
    throw new QuerySyntaxError(
      `Expected a literal value (string, number, boolean) near "${tok.value || 'end of query'}".`,
    );
  }

  private parseWhereOr(): RowPredicate {
    let left = this.parseWhereAnd();
    while (this.matchKeyword('OR')) {
      const right = this.parseWhereAnd();
      const prevLeft = left;
      left = (row) => prevLeft(row) || right(row);
    }
    return left;
  }

  private parseWhereAnd(): RowPredicate {
    let left = this.parseWhereNot();
    while (this.matchKeyword('AND')) {
      const right = this.parseWhereNot();
      const prevLeft = left;
      left = (row) => prevLeft(row) && right(row);
    }
    return left;
  }

  private parseWhereNot(): RowPredicate {
    if (this.matchKeyword('NOT')) {
      const inner = this.parseWhereNot();
      return (row) => !inner(row);
    }
    return this.parseWherePrimary();
  }

  private parseWherePrimary(): RowPredicate {
    if (this.peek().kind === 'lparen') {
      this.consume();
      const expr = this.parseWhereOr();
      if (this.peek().kind !== 'rparen') {
        throw new QuerySyntaxError('Missing closing parenthesis ")" in WHERE clause.');
      }
      this.consume();
      return expr;
    }

    const colTok = this.consume();
    if (colTok.kind !== 'ident') {
      throw new QuerySyntaxError(
        `Expected a column name near "${colTok.value || 'end of query'}".`,
      );
    }
    const column = resolveColumnName(colTok.value, this.columnNames, this.lowerMap);
    const colType = this.typeMap[column] ?? 'categorical';

    // IS [NOT] NULL
    if (this.matchKeyword('IS')) {
      const negated = this.matchKeyword('NOT');
      if (!this.matchKeyword('NULL')) {
        throw new QuerySyntaxError(`Expected NULL after IS${negated ? ' NOT' : ''}.`);
      }
      return (row) => {
        const isNull = isNullishCell(row[column] ?? null);
        return negated ? !isNull : isNull;
      };
    }

    // [NOT] IN / LIKE / ILIKE / BETWEEN
    const negated = this.matchKeyword('NOT');

    if (this.matchKeyword('IN')) {
      if (this.peek().kind !== 'lparen') {
        throw new QuerySyntaxError('Expected "(" after IN.');
      }
      this.consume();
      const values: CellValue[] = [];
      while (true) {
        values.push(this.parseLiteral());
        if (this.peek().kind === 'comma') {
          this.consume();
          continue;
        }
        break;
      }
      if (this.peek().kind !== 'rparen') {
        throw new QuerySyntaxError('Expected ")" after IN list.');
      }
      this.consume();
      return (row) => {
        const val = row[column] ?? null;
        const matched = values.some((lit) => compareCells(val, lit, colType, '='));
        return negated ? !matched : matched;
      };
    }

    if (this.matchKeyword('LIKE') || this.matchKeyword('ILIKE')) {
      const patternTok = this.consume();
      if (patternTok.kind !== 'string') {
        throw new QuerySyntaxError('Expected a single-quoted pattern string after LIKE/ILIKE.');
      }
      const regex = likeToRegex(patternTok.value, true);
      return (row) => {
        const val = row[column] ?? null;
        if (isNullishCell(val)) return false;
        const matched = regex.test(String(val));
        return negated ? !matched : matched;
      };
    }

    if (this.matchKeyword('BETWEEN')) {
      const low = this.parseLiteral();
      if (!this.matchKeyword('AND')) {
        throw new QuerySyntaxError('Expected AND inside BETWEEN expression.');
      }
      const high = this.parseLiteral();
      return (row) => {
        const val = row[column] ?? null;
        const matched =
          compareCells(val, low, colType, '>=') && compareCells(val, high, colType, '<=');
        return negated ? !matched : matched;
      };
    }

    if (negated) {
      throw new QuerySyntaxError(
        `Unexpected NOT after column "${column}".`,
        'Use NOT IN, NOT LIKE, NOT BETWEEN, or != instead.',
      );
    }

    const opTok = this.consume();
    if (opTok.kind !== 'op') {
      throw new QuerySyntaxError(
        `Expected a comparison operator (=, !=, <, <=, >, >=, LIKE, IN, BETWEEN, IS NULL) after "${column}".`,
      );
    }
    const literal = this.parseLiteral();
    return (row) => compareCells(row[column] ?? null, literal, colType, opTok.value);
  }

  private parseSelectList(): SelectItem[] {
    const items: SelectItem[] = [];
    const AGG_FNS = new Set<string>(['COUNT', 'SUM', 'AVG', 'MIN', 'MAX']);

    while (true) {
      if (this.peek().kind === 'star') {
        this.consume();
        items.push({ kind: 'star', alias: '*' });
      } else if (
        this.peek().kind === 'ident' &&
        AGG_FNS.has(this.peek().upper) &&
        this.peek(1).kind === 'lparen'
      ) {
        const fn = this.consume().upper as AggregateFn;
        this.consume(); // '('
        let colName = '*';
        if (this.peek().kind === 'star') {
          this.consume();
          if (fn !== 'COUNT') {
            throw new QuerySyntaxError(`${fn}(*) is not supported; pass a column name instead.`);
          }
        } else {
          const innerTok = this.consume();
          if (innerTok.kind !== 'ident') {
            throw new QuerySyntaxError(`Expected column name inside ${fn}(...).`);
          }
          colName = resolveColumnName(innerTok.value, this.columnNames, this.lowerMap);
        }
        if (this.peek().kind !== 'rparen') {
          throw new QuerySyntaxError(`Missing ")" after ${fn}(${colName}).`);
        }
        this.consume();
        let alias = colName === '*' ? `${fn.toLowerCase()}_all` : `${fn.toLowerCase()}_${colName}`;
        if (this.matchKeyword('AS')) {
          const aliasTok = this.consume();
          if (aliasTok.kind !== 'ident' && aliasTok.kind !== 'string') {
            throw new QuerySyntaxError('Expected alias name after AS.');
          }
          alias = aliasTok.value;
        }
        items.push({ kind: 'aggregate', fn, column: colName, alias });
      } else if (this.peek().kind === 'ident') {
        const colTok = this.consume();
        const column = resolveColumnName(colTok.value, this.columnNames, this.lowerMap);
        let alias = column;
        if (this.matchKeyword('AS')) {
          const aliasTok = this.consume();
          if (aliasTok.kind !== 'ident' && aliasTok.kind !== 'string') {
            throw new QuerySyntaxError('Expected alias name after AS.');
          }
          alias = aliasTok.value;
        }
        items.push({ kind: 'column', column, alias });
      } else {
        throw new QuerySyntaxError(
          `Invalid SELECT item near "${this.peek().value || 'end of query'}".`,
        );
      }

      if (this.peek().kind === 'comma') {
        this.consume();
        continue;
      }
      break;
    }

    return items;
  }

  public parse(): {
    distinct: boolean;
    selectItems: SelectItem[];
    predicate: RowPredicate | null;
    groupBy: string[];
    orderBy: OrderByItem[];
    limit: number | null;
    offset: number;
    isShorthandFilter: boolean;
  } {
    let distinct = false;
    let selectItems: SelectItem[] = [{ kind: 'star', alias: '*' }];
    let predicate: RowPredicate | null = null;
    const groupBy: string[] = [];
    const orderBy: OrderByItem[] = [];
    let limit: number | null = null;
    let offset = 0;
    let isShorthandFilter = false;

    if (this.matchKeyword('SELECT')) {
      distinct = this.matchKeyword('DISTINCT');
      selectItems = this.parseSelectList();

      if (this.matchKeyword('FROM')) {
        // Accept any table name (e.g., data, dataset, active table)
        const tableTok = this.consume();
        if (tableTok.kind !== 'ident' && tableTok.kind !== 'string') {
          throw new QuerySyntaxError('Expected table name after FROM (e.g., FROM data).');
        }
      }

      if (this.matchKeyword('WHERE')) {
        predicate = this.parseWhereOr();
      }
    } else {
      // Treat as shorthand WHERE filter expression (e.g., revenue > 5000 AND region = 'EMEA')
      isShorthandFilter = true;
      predicate = this.parseWhereOr();
    }

    if (this.matchKeyword('GROUP')) {
      if (!this.matchKeyword('BY')) {
        throw new QuerySyntaxError('Expected BY after GROUP.');
      }
      while (true) {
        const tok = this.consume();
        if (tok.kind !== 'ident') {
          throw new QuerySyntaxError('Expected column name in GROUP BY clause.');
        }
        groupBy.push(resolveColumnName(tok.value, this.columnNames, this.lowerMap));
        if (this.peek().kind === 'comma') {
          this.consume();
          continue;
        }
        break;
      }
    }

    if (this.matchKeyword('ORDER')) {
      if (!this.matchKeyword('BY')) {
        throw new QuerySyntaxError('Expected BY after ORDER.');
      }
      while (true) {
        const tok = this.consume();
        if (tok.kind !== 'ident') {
          throw new QuerySyntaxError('Expected column name in ORDER BY clause.');
        }
        // Allow ordering by SELECT alias too
        const aliasMatch = selectItems.find(
          (item) => item.alias.toLowerCase() === tok.value.toLowerCase(),
        );
        const colName = aliasMatch
          ? aliasMatch.alias
          : resolveColumnName(tok.value, this.columnNames, this.lowerMap);
        let direction: SortDirection = 'asc';
        if (this.matchKeyword('DESC')) {
          direction = 'desc';
        } else {
          this.matchKeyword('ASC');
        }
        orderBy.push({ column: colName, direction });
        if (this.peek().kind === 'comma') {
          this.consume();
          continue;
        }
        break;
      }
    }

    if (this.matchKeyword('LIMIT')) {
      const tok = this.consume();
      if (tok.kind !== 'number' || !Number.isInteger(Number(tok.value)) || Number(tok.value) < 0) {
        throw new QuerySyntaxError('LIMIT must be a non-negative integer.');
      }
      limit = Number(tok.value);
    }

    if (this.matchKeyword('OFFSET')) {
      const tok = this.consume();
      if (tok.kind !== 'number' || !Number.isInteger(Number(tok.value)) || Number(tok.value) < 0) {
        throw new QuerySyntaxError('OFFSET must be a non-negative integer.');
      }
      offset = Number(tok.value);
    }

    if (this.peek().kind !== 'eof' && !this.isKeyword('END')) {
      throw new QuerySyntaxError(
        `Unexpected token "${this.peek().value}" at position ${this.peek().pos + 1}.`,
        'Supported clauses: SELECT ... FROM data WHERE ... GROUP BY ... ORDER BY ... LIMIT ...',
      );
    }

    return {
      distinct,
      selectItems,
      predicate,
      groupBy,
      orderBy,
      limit,
      offset,
      isShorthandFilter,
    };
  }
}

function evaluateAggregate(rows: DataRow[], fn: AggregateFn, column: string): CellValue {
  if (fn === 'COUNT') {
    if (column === '*') return rows.length;
    let count = 0;
    for (let i = 0; i < rows.length; i++) {
      if (!isNullishCell(rows[i][column] ?? null)) count++;
    }
    return count;
  }

  const nums: number[] = [];
  for (let i = 0; i < rows.length; i++) {
    const val = parseNumericValue(rows[i][column] ?? null);
    if (val !== null) nums.push(val);
  }
  if (nums.length === 0) return null;

  if (fn === 'SUM') {
    return Math.round(nums.reduce((a, b) => a + b, 0) * 10000) / 10000;
  }
  if (fn === 'AVG') {
    return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10000) / 10000;
  }
  if (fn === 'MIN') {
    let min = nums[0];
    for (let i = 1; i < nums.length; i++) if (nums[i] < min) min = nums[i];
    return min;
  }
  let max = nums[0];
  for (let i = 1; i < nums.length; i++) if (nums[i] > max) max = nums[i];
  return max;
}

export function executeQuery(dataset: LoadedDataset, rawQuery: string): QueryResult {
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const trimmed = rawQuery.trim();
  const columnNames = dataset.metadata.schema.map((c) => c.name);
  const typeMap: Record<string, ColumnType> = {};
  const lowerMap = new Map<string, string>();
  for (const col of dataset.metadata.schema) {
    typeMap[col.name] = getEffectiveColumnType(col, dataset.metadata.columnOverrides);
    lowerMap.set(col.name.toLowerCase(), col.name);
  }

  if (!trimmed) {
    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - start;
    return {
      ok: true,
      columns: columnNames,
      rows: dataset.rows,
      totalMatched: dataset.rows.length,
      executionMs: Math.round(elapsed * 100) / 100,
      normalizedSql: 'SELECT * FROM data',
      isAggregated: false,
    };
  }

  try {
    const tokens = tokenize(trimmed);
    const parser = new Parser(tokens, columnNames, lowerMap, typeMap);
    const ast = parser.parse();

    const filteredRows = ast.predicate
      ? dataset.rows.filter(ast.predicate)
      : [...dataset.rows];

    const hasAgg = ast.selectItems.some((item) => item.kind === 'aggregate');
    const isAggregated = hasAgg || ast.groupBy.length > 0;

    let resultColumns: string[] = [];
    let resultRows: DataRow[] = [];

    if (isAggregated) {
      const effectiveItems = ast.selectItems.filter((item) => item.kind !== 'star');
      if (effectiveItems.length === 0) {
        throw new QuerySyntaxError('GROUP BY requires explicit columns or aggregate functions.');
      }

      const groups = new Map<string, DataRow[]>();
      if (ast.groupBy.length === 0) {
        groups.set('__all__', filteredRows);
      } else {
        for (let i = 0; i < filteredRows.length; i++) {
          const row = filteredRows[i];
          const key = ast.groupBy
            .map((g) => (isNullishCell(row[g] ?? null) ? '\u0000NULL' : String(row[g])))
            .join('\u001f');
          const list = groups.get(key);
          if (list) {
            list.push(row);
          } else {
            groups.set(key, [row]);
          }
        }
      }

      resultColumns = effectiveItems.map((item) => item.alias);
      for (const groupRows of groups.values()) {
        const outRow: DataRow = {};
        for (const item of effectiveItems) {
          if (item.kind === 'aggregate' && item.fn && item.column) {
            outRow[item.alias] = evaluateAggregate(groupRows, item.fn, item.column);
          } else if (item.kind === 'column' && item.column) {
            outRow[item.alias] = groupRows[0]?.[item.column] ?? null;
          }
        }
        resultRows.push(outRow);
      }
    } else {
      const expanded: Array<{ source: string; alias: string }> = [];
      for (const item of ast.selectItems) {
        if (item.kind === 'star') {
          for (const col of columnNames) {
            expanded.push({ source: col, alias: col });
          }
        } else if (item.column) {
          expanded.push({ source: item.column, alias: item.alias });
        }
      }

      resultColumns = expanded.map((e) => e.alias);
      resultRows = filteredRows.map((row) => {
        const outRow: DataRow = {};
        for (let i = 0; i < expanded.length; i++) {
          outRow[expanded[i].alias] = row[expanded[i].source] ?? null;
        }
        return outRow;
      });
    }

    if (ast.distinct) {
      const seen = new Set<string>();
      resultRows = resultRows.filter((row) => {
        const sig = resultColumns.map((c) => String(row[c] ?? '\u0000NULL')).join('\u001f');
        if (seen.has(sig)) return false;
        seen.add(sig);
        return true;
      });
    }

    const totalMatched = resultRows.length;

    if (ast.orderBy.length > 0) {
      const outputTypeMap: Record<string, ColumnType> = { ...typeMap };
      for (const item of ast.selectItems) {
        if (item.kind === 'aggregate') {
          outputTypeMap[item.alias] = 'numeric';
        } else if (item.column) {
          outputTypeMap[item.alias] = typeMap[item.column] ?? 'categorical';
        }
      }

      resultRows = [...resultRows].sort((a, b) => {
        for (const ord of ast.orderBy) {
          const colType = outputTypeMap[ord.column] ?? 'categorical';
          const cmp = compareValues(
            a[ord.column] ?? null,
            b[ord.column] ?? null,
            colType,
            ord.direction,
          );
          if (cmp !== 0) return cmp;
        }
        return 0;
      });
    }

    if (ast.offset > 0 || ast.limit !== null) {
      const end = ast.limit !== null ? ast.offset + ast.limit : undefined;
      resultRows = resultRows.slice(ast.offset, end);
    }

    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - start;
    return {
      ok: true,
      columns: resultColumns,
      rows: resultRows,
      totalMatched,
      executionMs: Math.round(elapsed * 100) / 100,
      normalizedSql: ast.isShorthandFilter ? `SELECT * FROM data WHERE ${trimmed}` : trimmed,
      isAggregated,
    };
  } catch (err) {
    if (err instanceof QuerySyntaxError) {
      return { ok: false, error: err.message, hint: err.hint };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to execute query.',
    };
  }
}

export function buildSampleQueries(dataset: LoadedDataset): Array<{ label: string; query: string }> {
  const cols = dataset.metadata.schema.map((col) => ({
    name: col.name,
    type: getEffectiveColumnType(col, dataset.metadata.columnOverrides),
  }));
  const quote = (name: string) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : `"${name}"`);

  const numCol = cols.find((c) => c.type === 'numeric')?.name;
  const catCol = cols.find((c) => c.type === 'categorical')?.name;
  const boolCol = cols.find((c) => c.type === 'boolean')?.name;
  const firstNullCol = dataset.metadata.schema.find((c) => c.nullCount > 0)?.name;

  const samples: Array<{ label: string; query: string }> = [];

  if (numCol) {
    samples.push({
      label: `Top 15 by ${numCol}`,
      query: `SELECT * FROM data ORDER BY ${quote(numCol)} DESC LIMIT 15`,
    });
  }

  if (catCol && numCol) {
    samples.push({
      label: `Avg ${numCol} by ${catCol}`,
      query: `SELECT ${quote(catCol)}, COUNT(*) AS rows, AVG(${quote(numCol)}) AS avg_${numCol.replace(/\W+/g, '_')} FROM data GROUP BY ${quote(catCol)} ORDER BY avg_${numCol.replace(/\W+/g, '_')} DESC`,
    });
  }

  if (boolCol) {
    samples.push({
      label: `Filter ${boolCol} = true`,
      query: `SELECT * FROM data WHERE ${quote(boolCol)} = true`,
    });
  }

  if (firstNullCol) {
    samples.push({
      label: `Missing ${firstNullCol}`,
      query: `SELECT * FROM data WHERE ${quote(firstNullCol)} IS NULL`,
    });
  } else if (catCol) {
    const sampleVal = dataset.rows.find((r) => r[catCol] !== null)?.[catCol];
    if (sampleVal !== undefined && sampleVal !== null) {
      samples.push({
        label: `Filter ${catCol}`,
        query: `${quote(catCol)} = '${String(sampleVal).replace(/'/g, "''")}'`,
      });
    }
  }

  if (samples.length === 0) {
    samples.push({
      label: 'Preview 25 rows',
      query: 'SELECT * FROM data LIMIT 25',
    });
  }

  return samples.slice(0, 4);
}

import { CannotRead, type Expr, type Pred, type Statement } from './ast.ts';

type Token = { k: 'word' | 'int' | 'str' | 'sym' | 'end'; v: string; at: number };
const MAX_LENGTH = 8_000;
const MAX_DEPTH = 60;

function tokens(sql: string): Token[] {
  if (sql.length > MAX_LENGTH) throw new CannotRead(`That is longer than ${MAX_LENGTH} characters.`, MAX_LENGTH);
  const out: Token[] = [];
  const rule = /(\s+|--[^\n]*|\/\*[^]*?\*\/)|([A-Za-z_][A-Za-z0-9_]*)|(\d+)(?![\w.])|'((?:[^'\0\\]|'')*)'|(<=|>=|<>|!=|[-+*(),;=<>.])/y;
  while (rule.lastIndex < sql.length) {
    const at = rule.lastIndex;
    const m = rule.exec(sql);
    if (!m) throw new CannotRead(`The gate does not read ${JSON.stringify([...sql.slice(at, at + 12)].join(''))}.`, at);
    if (m[2] !== undefined) out.push({ k: 'word', v: m[2].toLowerCase(), at });
    else if (m[3] !== undefined) out.push({ k: 'int', v: m[3], at });
    else if (m[4] !== undefined) out.push({ k: 'str', v: m[4].replaceAll("''", "'"), at });
    else if (m[5] !== undefined) out.push({ k: 'sym', v: m[5] === '!=' ? '<>' : m[5], at });
  }
  out.push({ k: 'end', v: '', at: sql.length });
  return out;
}

const COMPARE = new Set(['=', '<>', '<', '<=', '>', '>=']);

/** Reads a small, exactly defined part of SQL. Everything else throws CannotRead. */
export function parse(sql: string): Statement[] {
  const ts = tokens(sql);
  let i = 0;
  let depth = 0;
  const peek = () => ts[i]!;
  const is = (v: string) => peek().v === v && (peek().k === 'word' || peek().k === 'sym');
  const take = (v: string) => (is(v) ? (i++, true) : false);
  const fail = (what: string): never => {
    const t = peek();
    throw new CannotRead(t.k === 'end' ? `${what}, but the text ends.` : `${what}, not ${JSON.stringify(t.v)}.`, t.at);
  };
  const need = (v: string) => { if (!take(v)) fail(`Expected ${v.toUpperCase()}`); };
  const word = (what: string): string => (peek().k === 'word' ? ts[i++]!.v : fail(`Expected ${what}`));
  const nested = <T>(f: () => T): T => {
    if (++depth > MAX_DEPTH) throw new CannotRead('That is nested too deeply.', peek().at);
    const r = f();
    depth--;
    return r;
  };
  const list = <T>(f: () => T): T[] => {
    const xs = [f()];
    while (take(',')) xs.push(f());
    return xs;
  };

  const where = (): Pred => (take('where') ? pred() : { k: 'bool', v: true });

  function statement(): Statement {
    const start = peek();
    if (take('update')) {
      const table = word('a table');
      need('set');
      const set = list(() => {
        const col = word('a column');
        need('=');
        return { col, to: expr() };
      });
      return { k: 'update', table, set, where: where() };
    }
    if (take('insert')) {
      need('into');
      const table = word('a table');
      need('(');
      const cols = list(() => word('a column'));
      need(')');
      need('values');
      const rows = list(() => {
        need('(');
        const row = list(expr);
        need(')');
        if (row.length !== cols.length) throw new CannotRead('A row has a different number of values than columns.', peek().at);
        return row;
      });
      return { k: 'insert', table, cols, rows };
    }
    if (take('delete')) {
      need('from');
      return { k: 'delete', table: word('a table'), where: where() };
    }
    if (take('select')) {
      const items = take('*') ? 'all' : list(expr);
      need('from');
      const table = word('a table');
      const w = where();
      if (take('order')) { need('by'); need('id'); } // rows come in that order anyway
      return { k: 'select', table, items, where: w };
    }
    throw new CannotRead(
      start.k === 'word' ? `The gate does not know ${start.v.toUpperCase()}. It reads SELECT, INSERT, UPDATE and DELETE.` : 'Expected a statement.',
      start.at,
    );
  }

  function pred(): Pred {
    let l = conj();
    while (take('or')) l = { k: 'or', l, r: conj() };
    return l;
  }
  function conj(): Pred {
    let l = lit();
    while (take('and')) l = { k: 'and', l, r: lit() };
    return l;
  }
  function lit(): Pred {
    return nested(() => {
      if (take('not')) return { k: 'not', x: lit() };
      if (take('true')) return { k: 'bool', v: true };
      if (take('false')) return { k: 'bool', v: false };
      if (is('(')) {
        // "(" may open a condition or an expression: try the condition, fall back to a comparison.
        const back = i;
        const d = depth;
        try {
          i++;
          const p = pred();
          need(')');
          if (!COMPARE.has(peek().v) && !['+', '-', '*', 'in', 'between'].includes(peek().v)) return p;
        } catch (e) {
          if (!(e instanceof CannotRead)) throw e;
        }
        i = back;
        depth = d;
      }
      const l = expr();
      const flip = take('not');
      const wrap = (p: Pred): Pred => (flip ? { k: 'not', x: p } : p);
      if (take('between')) {
        const a = expr();
        need('and');
        const b = expr();
        return wrap({ k: 'and', l: { k: 'cmp', op: '>=', l, r: a }, r: { k: 'cmp', op: '<=', l, r: b } });
      }
      if (take('in')) {
        need('(');
        const xs = list(expr).map((r): Pred => ({ k: 'cmp', op: '=', l, r }));
        need(')');
        return wrap(xs.reduce((a, b) => ({ k: 'or', l: a, r: b })));
      }
      const op = peek();
      if (flip || op.k !== 'sym' || !COMPARE.has(op.v)) return fail('Expected a comparison');
      i++;
      return { k: 'cmp', op: op.v as '=', l, r: expr() };
    });
  }

  function expr(): Expr {
    let l = term();
    for (;;) {
      if (take('+')) l = { k: 'arith', op: '+', l, r: term() };
      else if (take('-')) l = { k: 'arith', op: '-', l, r: term() };
      else return l;
    }
  }
  function term(): Expr {
    let l = atom();
    while (take('*')) l = { k: 'arith', op: '*', l, r: atom() };
    return l;
  }
  function atom(): Expr {
    return nested((): Expr => {
      const t = peek();
      if (take('-')) return { k: 'arith', op: '-', l: { k: 'int', v: 0n }, r: atom() };
      if (t.k === 'int') { i++; return { k: 'int', v: BigInt(t.v) }; }
      if (t.k === 'str') { i++; return { k: 'str', v: t.v }; }
      if (take('(')) {
        if (take('select')) return lookup();
        const e = expr();
        need(')');
        return e;
      }
      if (take('case')) {
        const arms: { when: Pred; then: Expr }[] = [];
        while (take('when')) {
          const when = pred();
          need('then');
          arms.push({ when, then: expr() });
        }
        if (arms.length === 0) fail('Expected WHEN');
        need('else');
        const other = expr();
        need('end');
        return { k: 'case', arms, other };
      }
      if (take('greatest') || take('least')) {
        need('(');
        const xs = list(expr);
        need(')');
        return { k: 'pick', fn: t.v as 'least', xs };
      }
      if (t.k === 'word' && !RESERVED.has(t.v)) {
        i++;
        if (is('(')) throw new CannotRead(`The gate does not know the function ${t.v}().`, t.at);
        if (take('.')) return { k: 'col', name: `${t.v}.${word('a column')}` };
        return { k: 'col', name: t.v };
      }
      return fail('Expected a value');
    });
  }
  function lookup(): Expr {
    let agg: 'one' | 'sum' | 'count' = 'one';
    let of: Expr = { k: 'int', v: 1n };
    if (take('sum')) { agg = 'sum'; need('('); of = expr(); need(')'); }
    else if (take('count')) { agg = 'count'; need('('); need('*'); need(')'); }
    else of = expr();
    need('from');
    need('accounts');
    const w = where();
    need(')');
    return { k: 'lookup', agg, of, where: w };
  }

  const out: Statement[] = [];
  while (peek().k !== 'end') {
    if (take(';')) continue;
    out.push(statement());
    if (peek().k !== 'end') need(';');
  }
  if (out.length === 0) throw new CannotRead('There is no statement here.', 0);
  if (out.length > 40) throw new CannotRead('That is more than 40 statements.', 0);
  return out;
}

const RESERVED = new Set(['select', 'from', 'where', 'and', 'or', 'not', 'set', 'values', 'into', 'null', 'when', 'then', 'else', 'end', 'in', 'between', 'is', 'order', 'by', 'union', 'join', 'as', 'on', 'returning', 'current_user', 'user', 'session_user']);

export type Expr =
  | { k: 'int'; v: bigint }
  | { k: 'str'; v: string }
  | { k: 'col'; name: string }
  | { k: 'arith'; op: '+' | '-' | '*'; l: Expr; r: Expr }
  | { k: 'case'; arms: { when: Pred; then: Expr }[]; other: Expr }
  | { k: 'pick'; fn: 'greatest' | 'least'; xs: Expr[] }
  | { k: 'lookup'; agg: 'one' | 'sum' | 'count'; of: Expr; where: Pred };

export type Pred =
  | { k: 'bool'; v: boolean }
  | { k: 'cmp'; op: '=' | '<>' | '<' | '<=' | '>' | '>='; l: Expr; r: Expr }
  | { k: 'and' | 'or'; l: Pred; r: Pred }
  | { k: 'not'; x: Pred };

export type Statement =
  | { k: 'update'; table: string; set: { col: string; to: Expr }[]; where: Pred }
  | { k: 'insert'; table: string; cols: string[]; rows: Expr[][] }
  | { k: 'delete'; table: string; where: Pred }
  | { k: 'select'; table: string; items: Expr[] | 'all'; where: Pred };

/** Raised for anything outside the language. The gate refuses what it cannot read. */
export class CannotRead extends Error {
  readonly at: number;
  constructor(message: string, at: number) {
    super(message);
    this.at = at;
  }
}

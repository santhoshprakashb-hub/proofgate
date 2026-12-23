/** What the gate knows for certain about the bank. It never needs anybody else's balance. */
export type Facts = {
  readonly customer: string;
  readonly accounts: readonly { readonly id: number; readonly name: string; readonly owner: string }[];
  /** Accounts the customer has approved for payments. */
  readonly payees: readonly number[];
  readonly dailyLimit: bigint;
};

/** The customer's own figures right now. The only live data the gate looks at. */
export type Own = {
  readonly balances: ReadonlyMap<number, bigint>;
  readonly spentToday: bigint;
};

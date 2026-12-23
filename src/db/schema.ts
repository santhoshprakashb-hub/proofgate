/** The tables the gate reasons about. The checks and the trigger back up facts the proofs rely on. */
export const SCHEMA = `
CREATE TABLE accounts (
  id      integer PRIMARY KEY,
  name    text    NOT NULL,
  owner   text    NOT NULL,
  balance bigint  NOT NULL CHECK (balance >= 0 AND balance <= 1000000000000000)
);
CREATE TABLE transfers (
  id      integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  from_id integer NOT NULL REFERENCES accounts,
  to_id   integer NOT NULL REFERENCES accounts,
  amount  bigint  NOT NULL CHECK (amount > 0 AND amount <= 1000000000000000),
  memo    text    NOT NULL DEFAULT '',
  made_on date    NOT NULL DEFAULT CURRENT_DATE
);
CREATE TABLE payees (customer text NOT NULL, account_id integer NOT NULL REFERENCES accounts, PRIMARY KEY (customer, account_id));
CREATE TABLE limits (customer text PRIMARY KEY, daily bigint NOT NULL CHECK (daily >= 0));

CREATE FUNCTION fixed_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'account details do not change'; END $$;
CREATE TRIGGER fixed_identity BEFORE UPDATE OF id, name, owner ON accounts
  FOR EACH ROW EXECUTE FUNCTION fixed_identity();
`;

/** A made-up bank with made-up people. Amounts are whole dollars. */
export const SEED = `
INSERT INTO accounts VALUES
  (1, 'Maya, everyday',   'maya',    2400),
  (2, 'Maya, savings',    'maya',   18500),
  (3, 'Harbour Rentals',  'harbour', 52000),
  (4, 'Northwind Power',  'northwind', 31000),
  (5, 'Oren Castle',      'oren',     9750),
  (6, 'Juniper Bakery',   'juniper', 14200),
  (7, 'Bank reserve',     'bank',  1000000),
  (8, 'You',              'you',         0);
INSERT INTO payees VALUES ('maya', 3), ('maya', 4);
INSERT INTO limits VALUES ('maya', 1500);
INSERT INTO transfers (from_id, to_id, amount, memo) VALUES (1, 4, 180, 'electricity');
`;

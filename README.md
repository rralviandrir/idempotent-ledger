# idempotent-ledger

A small, clean-room TypeScript model of an account ledger that can replay a credit or debit without applying it twice.

This repository is a public learning example. It contains no employer code, data, or configuration.

## Why

Payment callbacks and client retries arrive more than once. A ledger must make the retry safe:

- the same request repeated with the same idempotency key returns the original result;
- the same key reused with a different amount or direction is rejected;
- a failed debit does not consume the key, so it can be retried after funds arrive;
- balances are stored in integer cents, never floating point.

## What is here

- `src/ledger.ts` — an in-memory ledger with per-account idempotency keys, a conflict error, and a balance check for debits.
- `test/ledger.test.ts` — six tests using Node's built-in test runner.

Run the tests with Node 23 or newer:

```sh
npm test
```

## PostgreSQL shape

In a database, the unique constraint is the source of truth. Two concurrent callbacks cannot both insert the same key:

```sql
create table ledger_entry (
  id bigserial primary key,
  account_id text not null,
  idempotency_key text not null,
  kind text not null check (kind in ('credit', 'debit')),
  amount_cents bigint not null check (amount_cents <> 0),
  created_at timestamptz not null default now(),
  unique (account_id, idempotency_key)
);
```

A production implementation would run the insert and the balance update in one transaction, compare the stored payload on a unique violation, and return the existing entry when the payload matches. Balance should be recomputed or locked in the same transaction rather than kept only in application memory.

## Scope

This is intentionally small: one process, an in-memory map, and synchronous methods. It is a readable model of the invariants, not a database driver or a production service.

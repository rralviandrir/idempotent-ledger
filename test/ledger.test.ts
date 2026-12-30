import test from "node:test";
import assert from "node:assert/strict";
import {
  IdempotencyConflictError,
  InMemoryLedger,
  InsufficientFundsError,
  ValidationError,
} from "../src/ledger.ts";

test("credits an account and records one entry", () => {
  const ledger = new InMemoryLedger();
  const result = ledger.post({
    accountId: "acct-1",
    idempotencyKey: "order-100-credit",
    amountCents: 12_500,
    kind: "credit",
  });

  assert.equal(result.replayed, false);
  assert.equal(result.balanceCents, 12_500);
  assert.equal(result.entry.amountCents, 12_500);
  assert.equal(ledger.balance("acct-1"), 12_500);
  assert.equal(ledger.history("acct-1").length, 1);
});

test("replays the same key and payload without double-crediting", () => {
  const ledger = new InMemoryLedger();
  const request = {
    accountId: "acct-1",
    idempotencyKey: "order-100-credit",
    amountCents: 12_500,
    kind: "credit" as const,
  };

  const first = ledger.post(request);
  const replay = ledger.post(request);

  assert.equal(replay.replayed, true);
  assert.equal(replay.entry.id, first.entry.id);
  assert.equal(replay.balanceCents, 12_500);
  assert.equal(ledger.balance("acct-1"), 12_500);
  assert.equal(ledger.history("acct-1").length, 1);
});

test("rejects reusing a key with a different payload", () => {
  const ledger = new InMemoryLedger();
  ledger.post({
    accountId: "acct-1",
    idempotencyKey: "order-100-credit",
    amountCents: 12_500,
    kind: "credit",
  });

  assert.throws(
    () =>
      ledger.post({
        accountId: "acct-1",
        idempotencyKey: "order-100-credit",
        amountCents: 99_000,
        kind: "credit",
      }),
    IdempotencyConflictError,
  );
  assert.equal(ledger.balance("acct-1"), 12_500);
  assert.equal(ledger.history("acct-1").length, 1);
});

test("same key on another account is independent", () => {
  const ledger = new InMemoryLedger();
  const one = ledger.post({
    accountId: "acct-1",
    idempotencyKey: "welcome",
    amountCents: 500,
    kind: "credit",
  });
  const two = ledger.post({
    accountId: "acct-2",
    idempotencyKey: "welcome",
    amountCents: 500,
    kind: "credit",
  });

  assert.equal(one.replayed, false);
  assert.equal(two.replayed, false);
  assert.equal(ledger.balance("acct-1"), 500);
  assert.equal(ledger.balance("acct-2"), 500);
});

test("rejects a debit that would make the balance negative, without consuming the key", () => {
  const ledger = new InMemoryLedger();
  const debit = {
    accountId: "acct-1",
    idempotencyKey: "payout-1",
    amountCents: 2_000,
    kind: "debit" as const,
  };

  ledger.post({
    accountId: "acct-1",
    idempotencyKey: "deposit-1",
    amountCents: 1_500,
    kind: "credit",
  });
  assert.throws(() => ledger.post(debit), InsufficientFundsError);
  assert.equal(ledger.balance("acct-1"), 1_500);

  ledger.post({
    accountId: "acct-1",
    idempotencyKey: "deposit-2",
    amountCents: 500,
    kind: "credit",
  });
  const result = ledger.post(debit);
  assert.equal(result.replayed, false);
  assert.equal(result.balanceCents, 0);
  assert.equal(ledger.history("acct-1").length, 3);
});

test("validates request fields", () => {
  const ledger = new InMemoryLedger();
  assert.throws(
    () =>
      ledger.post({
        accountId: "acct-1",
        idempotencyKey: "bad",
        amountCents: 0,
        kind: "credit",
      }),
    ValidationError,
  );
  assert.throws(
    () =>
      ledger.post({
        accountId: "acct-1",
        idempotencyKey: "bad",
        amountCents: 10.5,
        kind: "credit",
      }),
    ValidationError,
  );
  assert.throws(
    () =>
      ledger.post({
        accountId: "acct-1",
        idempotencyKey: " ",
        amountCents: 10,
        kind: "credit",
      }),
    ValidationError,
  );
});

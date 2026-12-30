export type EntryKind = "credit" | "debit";

export interface PostRequest {
  accountId: string;
  idempotencyKey: string;
  amountCents: number;
  kind: EntryKind;
}

export interface LedgerEntry {
  id: number;
  accountId: string;
  idempotencyKey: string;
  kind: EntryKind;
  amountCents: number;
  createdAt: string;
}

export interface PostResult {
  entry: LedgerEntry;
  balanceCents: number;
  replayed: boolean;
}

export class ValidationError extends Error {
  override name = "ValidationError";
}

export class IdempotencyConflictError extends Error {
  override name = "IdempotencyConflictError";
}

export class InsufficientFundsError extends Error {
  override name = "InsufficientFundsError";
}

/**
 * Small in-memory model of an account ledger.
 *
 * The idempotency key is scoped to an account, matching the unique
 * (account_id, idempotency_key) constraint shown in the README.
 * A replay with the same payload returns the original entry.
 * A replay with a different payload is rejected as a conflict.
 */
export class InMemoryLedger {
  private nextId = 1;
  private readonly balances = new Map<string, number>();
  private readonly entries = new Map<string, LedgerEntry>();
  private readonly byKey = new Map<string, LedgerEntry>();

  post(request: PostRequest): PostResult {
    validate(request);
    const signedAmount = request.kind === "credit" ? request.amountCents : -request.amountCents;
    const key = `${request.accountId}\u0000${request.idempotencyKey}`;
    const existing = this.byKey.get(key);

    if (existing) {
      if (existing.kind === request.kind && existing.amountCents === signedAmount) {
        return {
          entry: existing,
          balanceCents: this.balance(request.accountId),
          replayed: true,
        };
      }
      throw new IdempotencyConflictError(
        `idempotency key ${request.idempotencyKey} was already used with a different payload for account ${request.accountId}`,
      );
    }

    const currentBalance = this.balance(request.accountId);
    const nextBalance = currentBalance + signedAmount;
    if (request.kind === "debit" && nextBalance < 0) {
      throw new InsufficientFundsError(
        `account ${request.accountId} has ${currentBalance} cents; cannot debit ${request.amountCents}`,
      );
    }

    const entry: LedgerEntry = {
      id: this.nextId++,
      accountId: request.accountId,
      idempotencyKey: request.idempotencyKey,
      kind: request.kind,
      amountCents: signedAmount,
      createdAt: new Date().toISOString(),
    };

    this.entries.set(`${entry.accountId}\u0000${entry.id}`, entry);
    this.byKey.set(key, entry);
    this.balances.set(entry.accountId, nextBalance);

    return { entry, balanceCents: nextBalance, replayed: false };
  }

  balance(accountId: string): number {
    return this.balances.get(accountId) ?? 0;
  }

  history(accountId: string): LedgerEntry[] {
    return [...this.entries.values()].filter((entry) => entry.accountId === accountId);
  }
}

function validate(request: PostRequest): void {
  if (!request.accountId.trim()) {
    throw new ValidationError("accountId must not be empty");
  }
  if (!request.idempotencyKey.trim()) {
    throw new ValidationError("idempotencyKey must not be empty");
  }
  if (!Number.isSafeInteger(request.amountCents) || request.amountCents <= 0) {
    throw new ValidationError("amountCents must be a positive safe integer");
  }
  if (request.kind !== "credit" && request.kind !== "debit") {
    throw new ValidationError("kind must be credit or debit");
  }
}

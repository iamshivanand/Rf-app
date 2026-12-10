import type { ChainableEvent } from "@rfapp/shared";
import { canonicalJson } from "./canonical.js";
import { sha256Hex } from "./hash.js";

export interface ChainedEvent extends ChainableEvent {
  /** Digest of this event, chained to prevHash. */
  hash: string;
}

/**
 * Compute the hash of an event. The digest covers every canonical field,
 * including prevHash, so any edit to any field (or any reordering) breaks
 * the chain.
 */
export function computeEventHash(event: ChainableEvent): string {
  return sha256Hex(
    canonicalJson({
      tenantId: event.tenantId,
      employeeId: event.employeeId,
      eventType: event.eventType,
      occurredAt: event.occurredAt,
      clientEventId: event.clientEventId,
      payloadHash: event.payloadHash,
      actionTokenJti: event.actionTokenJti,
      prevHash: event.prevHash,
    }),
  );
}

export interface ChainVerification {
  valid: boolean;
  /** Index of the first event that fails verification, if any. */
  brokenIndex: number | null;
}

/**
 * Verify a chain of events in ascending order. The first event must have a
 * null prevHash (genesis) or match the caller-supplied expected anchor.
 */
export function verifyEventChain(
  events: ChainedEvent[],
  expectedGenesisPrevHash: string | null = null,
): ChainVerification {
  let previous: string | null = expectedGenesisPrevHash;
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (!event) return { valid: false, brokenIndex: index };
    if ((event.prevHash ?? null) !== previous) {
      return { valid: false, brokenIndex: index };
    }
    if (computeEventHash(event) !== event.hash) {
      return { valid: false, brokenIndex: index };
    }
    previous = event.hash;
  }
  return { valid: true, brokenIndex: null };
}

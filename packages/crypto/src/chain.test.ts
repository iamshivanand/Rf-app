import { describe, expect, it } from "vitest";
import { type ChainedEvent, canonicalJson, computeEventHash, verifyEventChain } from "./index.js";

function buildChain(length: number): ChainedEvent[] {
  const events: ChainedEvent[] = [];
  let prevHash: string | null = null;

  for (let index = 0; index < length; index += 1) {
    const base = {
      tenantId: "tenant-1",
      employeeId: "employee-1",
      eventType: "IN" as const,
      occurredAt: new Date(Date.UTC(2026, 0, 1, 9, index)).toISOString(),
      clientEventId: `client-${index}`,
      payloadHash: "a".repeat(64),
      actionTokenJti: `jti-${index}`,
      prevHash,
    };
    const hash = computeEventHash(base);
    events.push({ ...base, hash });
    prevHash = hash;
  }

  return events;
}

describe("canonicalJson", () => {
  it("sorts keys recursively", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
  });

  it("is stable regardless of insertion order", () => {
    const a = canonicalJson({ x: 1, y: [3, { q: 2, p: 1 }] });
    const b = canonicalJson({ y: [3, { p: 1, q: 2 }], x: 1 });
    expect(a).toBe(b);
  });
});

describe("event hash chain", () => {
  it("accepts a valid chain", () => {
    const chain = buildChain(4);
    expect(verifyEventChain(chain).valid).toBe(true);
  });

  it("detects a mutated field", () => {
    const chain = buildChain(4);
    chain[2] = { ...chain[2]!, occurredAt: "2026-01-01T00:00:00.000Z" };
    const result = verifyEventChain(chain);
    expect(result.valid).toBe(false);
    expect(result.brokenIndex).toBe(2);
  });

  it("detects reordering", () => {
    const chain = buildChain(3);
    const reordered = [chain[0]!, chain[2]!, chain[1]!];
    expect(verifyEventChain(reordered).valid).toBe(false);
  });

  it("detects a broken link between events", () => {
    const chain = buildChain(3);
    chain[2] = { ...chain[2]!, prevHash: "deadbeef" };
    expect(verifyEventChain(chain).valid).toBe(false);
  });

  it("detects a forged event that recomputes its own hash", () => {
    const chain = buildChain(3);
    const forgedBase = { ...chain[1]!, eventType: "OUT" as const };
    chain[1] = { ...forgedBase, hash: computeEventHash(forgedBase) };
    // The forgery is self-consistent but no longer links to event 0 or 2.
    expect(verifyEventChain(chain).valid).toBe(false);
  });
});

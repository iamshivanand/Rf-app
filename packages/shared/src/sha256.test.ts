import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sha256Hex } from "./sha256.js";

function nodeSha256(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

describe("pure SHA-256", () => {
  const cases = [
    "",
    "a",
    "abc",
    "The quick brown fox jumps over the lazy dog",
    "employee-123|2026-11-26T09:00:00.000Z",
    "héllo wörld",
    "日本語のテキスト",
    "emoji 🔐🧬✅",
    "x".repeat(1_000),
    "y".repeat(10_000),
  ];

  for (const input of cases) {
    it(`matches node:crypto for ${JSON.stringify(input.slice(0, 24))}`, () => {
      expect(sha256Hex(input)).toBe(nodeSha256(input));
    });
  }

  it("matches node:crypto across 200 random payloads", () => {
    for (let index = 0; index < 200; index += 1) {
      const input = Array.from({ length: 1 + (index % 37) }, (_, position) =>
        String.fromCharCode(32 + ((index * 31 + position * 17) % 95)),
      ).join("");
      expect(sha256Hex(input)).toBe(nodeSha256(input));
    }
  });
});

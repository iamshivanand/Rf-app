/**
 * Deterministic JSON serialisation, shared by device and server.
 *
 * Signatures and hash chains must be reproducible byte-for-byte, so object
 * keys are sorted recursively and no whitespace is emitted.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortDeep(value));
}

function sortDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortDeep);
  }
  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      const item = source[key];
      if (item !== undefined) {
        out[key] = sortDeep(item);
      }
    }
    return out;
  }
  return value;
}

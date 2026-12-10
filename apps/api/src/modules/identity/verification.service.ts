import { Injectable } from "@nestjs/common";
// Value imports for injected classes: `import type` erases the metadata Nest
// needs to resolve them (see scripts/check-di-imports.mjs).
import { ConfigService } from "@nestjs/config";

export interface MatchOutcome {
  score: number;
  threshold: number;
  matched: boolean;
}

export function l2Normalize(vector: readonly number[]): number[] {
  let sumSquares = 0;
  for (const value of vector) sumSquares += value * value;
  const norm = Math.sqrt(sumSquares) || 1;
  return vector.map((value) => value / norm);
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let index = 0; index < a.length; index += 1) {
    const x = a[index] ?? 0;
    const y = b[index] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  return denominator === 0 ? 0 : dot / denominator;
}

/**
 * 1:1 biometric matching. Personal devices mean each employee is compared
 * only against their own enrolled template, so there is no 1:N search cost.
 */
/**
 * Cosine thresholds per enrolled-template model version. Embedding models have
 * different score distributions: MobileFaceNet-style 192-d embeddings give
 * genuine pairs around 0.55-0.85 and impostors below 0.45, while the demo
 * seeded template (512-d, deterministic) was calibrated for 0.72. The probe
 * and template come from the same model by construction — a dimension mismatch
 * fails closed (similarity 0).
 */
const MODEL_THRESHOLDS: Readonly<Record<string, number>> = {
  "mobilenet-face-v1": 0.5,
};

const DEFAULT_THRESHOLD = 0.72;

@Injectable()
export class VerificationService {
  constructor(private readonly config: ConfigService) {}

  matchFace(
    probe: readonly number[],
    enrolled: readonly number[],
    modelVersion?: string | null,
  ): MatchOutcome {
    const perModel = modelVersion ? MODEL_THRESHOLDS[modelVersion] : undefined;
    const threshold =
      perModel ?? this.config.get<number>("FACE_MATCH_THRESHOLD") ?? DEFAULT_THRESHOLD;
    const score = cosineSimilarity(l2Normalize(probe), l2Normalize(enrolled));
    return { score, threshold, matched: score >= threshold };
  }

  livenessAcceptable(score: number): boolean {
    // The on-device passive heuristic (v1) scores genuine captures in the
    // 0.7-0.95 band; prints and dim replays land well below 0.6. The demo
    // shim reports a fixed 0.97. Tune via LIVENESS_THRESHOLD if you swap in a
    // trained presentation-attack model.
    const threshold = this.config.get<number>("LIVENESS_THRESHOLD") ?? 0.6;
    return score >= threshold;
  }
}

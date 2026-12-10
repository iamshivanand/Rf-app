import { buildStepUpSignedPayload, type ProtectedAction, payloadHashOf } from "@rfapp/shared";
import { AppState } from "react-native";
import { api } from "./api";
import { requestFaceProof } from "./face";
import { captureLocation } from "./location";
import { getSigner } from "./security";

export type StepUpStage = "challenge" | "location" | "face" | "signing" | "verifying" | "applying";

export const STEP_UP_LABELS: Record<StepUpStage, string> = {
  challenge: "Preparing secure challenge",
  location: "Checking your location",
  face: "Verifying your face",
  signing: "Confirm with fingerprint",
  verifying: "Verifying with the server",
  applying: "Saving",
};

export interface RunStepUpOptions<T> {
  action: ProtectedAction;
  /** The exact body the action token will be bound to. */
  body: unknown;
  accessToken: string;
  deviceId: string;
  onStage?: (stage: StepUpStage) => void;
  /** Called with the minted action token; perform the real request here. */
  apply: (actionToken: string) => Promise<T>;
}

/**
 * The face modal dismisses asynchronously. Raising the biometric prompt while
 * the activity is still animating out can drop the result on Android, which
 * looks like a hang after the fingerprint is read. Wait for a resumed activity
 * and let the modal finish closing first.
 */
async function settleBeforePrompt(): Promise<void> {
  if (AppState.currentState !== "active") {
    await Promise.race([
      new Promise<void>((resolve) => {
        const subscription = AppState.addEventListener("change", (state) => {
          if (state === "active") {
            subscription.remove();
            resolve();
          }
        });
      }),
      new Promise<void>((resolve) => setTimeout(resolve, 3_000)),
    ]);
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 350));
}

/**
 * Run the full AAL2 step-up and then the protected action.
 *
 * Order matters: the payload hash is computed first and bound into the
 * challenge, so the action token can only ever authorise this exact body.
 */
export async function runStepUp<T>(options: RunStepUpOptions<T>): Promise<T> {
  const { action, body, accessToken, deviceId, onStage, apply } = options;

  const payloadHash = payloadHashOf(body);

  onStage?.("challenge");
  const challenge = await api.stepUpChallenge(accessToken, {
    action,
    deviceId,
    payloadHash,
  });

  onStage?.("location");
  const location = await captureLocation();

  onStage?.("face");
  const face = await requestFaceProof();
  await settleBeforePrompt();

  const signedAt = new Date().toISOString();
  const signedPayload = buildStepUpSignedPayload({
    challengeId: challenge.challengeId,
    nonce: challenge.nonce,
    payloadHash,
    deviceId,
    signedAt,
    location,
    livenessScore: face.livenessScore,
    faceEmbedding: face.embedding,
  });

  onStage?.("signing");
  const signature = await getSigner().sign(
    signedPayload,
    "Confirm your fingerprint to authorise this action",
  );

  onStage?.("verifying");
  const verified = await api.stepUpVerify(accessToken, {
    challengeId: challenge.challengeId,
    nonce: challenge.nonce,
    assertion: {
      deviceId,
      signatureB64: signature.signatureB64,
      signatureFormat: signature.signatureFormat,
      signedAt,
      livenessScore: face.livenessScore,
    },
    faceEmbedding: face.embedding,
    selfieB64: face.selfieB64 ?? null,
    location,
  });

  onStage?.("applying");
  return apply(verified.actionToken);
}

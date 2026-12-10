import * as LocalAuthentication from "expo-local-authentication";

export interface BiometricCapability {
  hardware: boolean;
  enrolled: boolean;
  /** Strong enough for AAL1: any enrolled biometric is accepted. */
  available: boolean;
}

export async function biometricCapability(): Promise<BiometricCapability> {
  const [hardware, enrolled] = await Promise.all([
    LocalAuthentication.hasHardwareAsync(),
    LocalAuthentication.isEnrolledAsync(),
  ]);
  return { hardware, enrolled, available: hardware && enrolled };
}

export class BiometricCancelledError extends Error {
  constructor() {
    super("Biometric check cancelled");
    this.name = "BiometricCancelledError";
  }
}

/**
 * Android delivers the biometric result through the activity. If that result
 * is lost (for example when the prompt is raised while a modal is still
 * dismissing) the promise never settles. Cap the wait so the UI can recover
 * instead of spinning forever.
 */
const BIOMETRIC_TIMEOUT_MS = 60_000;

/**
 * Gate routine use of the app behind the device biometric.
 *
 * This is the AAL1 presence check. It is *not* a substitute for the AAL2
 * step-up: the server never sees this result and does not trust it.
 */
export async function requireBiometric(promptMessage: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error("The fingerprint prompt timed out. Try again.")),
      BIOMETRIC_TIMEOUT_MS,
    );
  });

  try {
    const result = await Promise.race([
      LocalAuthentication.authenticateAsync({
        promptMessage,
        cancelLabel: "Cancel",
        disableDeviceFallback: false,
      }),
      timedOut,
    ]);

    if (!result.success) {
      throw new BiometricCancelledError();
    }
  } finally {
    if (timer) clearTimeout(timer);
  }
}

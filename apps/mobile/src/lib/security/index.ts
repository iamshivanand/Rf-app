import { Platform } from "react-native";
import { api } from "../api";
import { deviceStore } from "../session";
import { HardwareSigner, nativeSignerAvailable } from "./native";
import { SoftwareSigner } from "./software";
import type { DeviceSigner } from "./types";

let cached: DeviceSigner | null = null;

export function getSigner(): DeviceSigner {
  if (!cached) {
    cached = nativeSignerAvailable() ? new HardwareSigner() : new SoftwareSigner();
  }
  return cached;
}

export function signerKind(): "hardware" | "software" {
  return getSigner().kind;
}

export interface RegisteredDevice {
  deviceId: string;
  hardwareBacked: boolean;
}

/**
 * Make sure this account has a keypair and a matching server-side device row.
 *
 * The device id is stored with its owning user id, so signing in as someone
 * else on the same phone registers a fresh device instead of reusing one.
 */
export async function ensureRegisteredDevice(
  accessToken: string,
  userId: string,
  options: { forceNew?: boolean } = {},
): Promise<RegisteredDevice> {
  const signer = getSigner();
  const stored = await deviceStore.read();

  if (!options.forceNew && stored && stored.userId === userId) {
    // Re-creating is a no-op when the key still exists, and repairs the key
    // when Android invalidated it (e.g. new biometric enrolment).
    const registration = await signer.ensureKey();
    return { deviceId: stored.deviceId, hardwareBacked: registration.hardwareBacked };
  }

  if (options.forceNew || (stored && stored.userId !== userId)) {
    await signer.reset();
    await deviceStore.clear();
  }

  const registration = await signer.ensureKey();
  const { deviceId } = await api.registerDevice(accessToken, {
    platform: Platform.OS === "ios" ? "ios" : "android",
    publicKeyJwk: registration.publicKeyJwk as unknown as Record<string, unknown>,
    hardwareBacked: registration.hardwareBacked,
    keyAttestationChain: registration.keyAttestationChain ?? null,
  });

  await deviceStore.write({ userId, deviceId });
  return { deviceId, hardwareBacked: registration.hardwareBacked };
}

export type { DeviceSigner };

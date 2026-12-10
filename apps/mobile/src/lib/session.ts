import * as SecureStore from "expo-secure-store";

const SESSION_KEY = "rf.session.v1";
const DEVICE_KEY = "rf.deviceId.v1";
const SOFTWARE_KEY = "rf.softwareKey.v1";
const THEME_KEY = "rf.theme.v1";

export interface StoredSession {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: string;
  refreshExpiresAt: string;
}

async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await SecureStore.getItemAsync(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function writeJson(key: string, value: unknown): Promise<void> {
  await SecureStore.setItemAsync(key, JSON.stringify(value));
}

export const sessionStore = {
  read: () => readJson<StoredSession>(SESSION_KEY),
  write: (session: StoredSession) => writeJson(SESSION_KEY, session),
  clear: () => SecureStore.deleteItemAsync(SESSION_KEY),
};

export interface StoredDevice {
  userId: string;
  deviceId: string;
}

export const deviceStore = {
  read: () => readJson<StoredDevice>(DEVICE_KEY),
  write: (device: StoredDevice) => writeJson(DEVICE_KEY, device),
  clear: () => SecureStore.deleteItemAsync(DEVICE_KEY),
};

export interface SoftwareKeyMaterial {
  secretKeyB64: string;
  publicKeyJwk: JsonWebKey;
}

export const softwareKeyStore = {
  read: () => readJson<SoftwareKeyMaterial>(SOFTWARE_KEY),
  write: (material: SoftwareKeyMaterial) => writeJson(SOFTWARE_KEY, material),
  clear: () => SecureStore.deleteItemAsync(SOFTWARE_KEY),
};

/** The chosen appearance is a preference, not a secret, but SecureStore is
 * already available and needs no extra native dependency. */
export const themeStore = {
  read: async (): Promise<"dark" | "light" | null> => {
    try {
      const raw = await SecureStore.getItemAsync(THEME_KEY);
      return raw === "light" || raw === "dark" ? raw : null;
    } catch {
      return null;
    }
  },
  write: (mode: "dark" | "light") => SecureStore.setItemAsync(THEME_KEY, mode),
};

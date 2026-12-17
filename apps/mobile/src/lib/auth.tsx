import type { TokenPair } from "@rfapp/shared";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState } from "react-native";
import { ApiError, api, type MeResponse } from "./api";
import { type BiometricCapability, biometricCapability, requireBiometric } from "./biometrics";
import { requestFaceProof } from "./face";
import { ensureRegisteredDevice, type RegisteredDevice, signerKind } from "./security";
import { type StoredSession, sessionStore } from "./session";

export type AuthStatus = "loading" | "signed_out" | "locked" | "signed_in";

const SELF_SERVICE_ROLES = new Set(["employee", "manager", "hr_exec", "hr_admin", "super_admin"]);

export function hasSelfServiceAccess(me: MeResponse | null): boolean {
  return (
    me !== null && me.employee !== null && me.roles.some((role) => SELF_SERVICE_ROLES.has(role))
  );
}

export interface AuthState {
  status: AuthStatus;
  me: MeResponse | null;
  session: StoredSession | null;
  device: RegisteredDevice | null;
  biometrics: BiometricCapability;
  signer: "hardware" | "software";
  deviceError: string | null;
  signIn: (input: { email: string; password: string; tenantSlug?: string }) => Promise<void>;
  activate: (input: {
    email: string;
    inviteCode: string;
    password: string;
    tenantSlug?: string;
  }) => Promise<void>;
  unlock: () => Promise<void>;
  signOut: () => Promise<void>;
  lock: () => void;
  getAccessToken: () => Promise<string>;
  refreshMe: () => Promise<void>;
  reRegisterDevice: () => Promise<void>;
  enrollFace: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

function messageOf(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong.";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [me, setMe] = useState<MeResponse | null>(null);
  const [session, setSession] = useState<StoredSession | null>(null);
  const [device, setDevice] = useState<RegisteredDevice | null>(null);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [biometrics, setBiometrics] = useState<BiometricCapability>({
    hardware: false,
    enrolled: false,
    available: false,
  });

  // Kept in a ref so callbacks can read the newest session without being
  // re-created on every token rotation.
  const sessionRef = useRef<StoredSession | null>(null);
  sessionRef.current = session;
  const refreshPromiseRef = useRef<Promise<StoredSession> | null>(null);

  const persistPair = useCallback(async (pair: TokenPair): Promise<StoredSession> => {
    const stored: StoredSession = {
      accessToken: pair.accessToken,
      refreshToken: pair.refreshToken,
      accessExpiresAt: pair.accessExpiresAt,
      refreshExpiresAt: pair.refreshExpiresAt,
    };
    await sessionStore.write(stored);
    setSession(stored);
    return stored;
  }, []);

  const loadIdentity = useCallback(
    async (stored: StoredSession): Promise<StoredSession> => {
      let active = stored;
      let profile: MeResponse;

      try {
        profile = await api.me(active.accessToken);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          const pair = await api.refresh({ refreshToken: active.refreshToken });
          active = await persistPair(pair);
          profile = await api.me(active.accessToken);
        } else {
          throw error;
        }
      }

      setMe(profile);

      if (hasSelfServiceAccess(profile)) {
        try {
          const registered = await ensureRegisteredDevice(active.accessToken, profile.user.id);
          setDevice(registered);
          setDeviceError(null);
        } catch (error) {
          setDevice(null);
          setDeviceError(messageOf(error));
        }
      } else {
        setDevice(null);
        setDeviceError(null);
      }

      return active;
    },
    [persistPair],
  );

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const capability = await biometricCapability();
      if (cancelled) return;
      setBiometrics(capability);

      const stored = await sessionStore.read();
      if (cancelled) return;

      if (!stored) {
        setStatus("signed_out");
        return;
      }

      setSession(stored);

      // A device with biometrics always starts locked: the session exists, but
      // nothing is shown until the fingerprint succeeds.
      if (capability.available) {
        setStatus("locked");
        return;
      }

      try {
        await loadIdentity(stored);
        if (!cancelled) setStatus("signed_in");
      } catch {
        await sessionStore.clear();
        if (!cancelled) {
          setSession(null);
          setStatus("signed_out");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [loadIdentity]);

  // Re-lock when the app is backgrounded, so a handoff of an unlocked phone
  // does not hand over an authenticated session.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next !== "background") return;
      if (!biometrics.available) return;
      setStatus((current) => (current === "signed_in" ? "locked" : current));
    });
    return () => subscription.remove();
  }, [biometrics.available]);

  const signIn = useCallback<AuthState["signIn"]>(
    async (input) => {
      const pair = await api.login({
        email: input.email.trim(),
        password: input.password,
        tenantSlug: input.tenantSlug?.trim() || undefined,
      });
      const stored = await persistPair(pair);
      await loadIdentity(stored);
      setStatus("signed_in");
    },
    [loadIdentity, persistPair],
  );

  /**
   * First-run activation: HR's invite code plus a password the employee picks.
   * The returned session is a normal AAL1 session; the device key and face
   * template are created by the app afterwards, never by HR.
   */
  const activate = useCallback<AuthState["activate"]>(
    async (input) => {
      const pair = await api.activate({
        email: input.email.trim(),
        inviteCode: input.inviteCode.trim(),
        password: input.password,
        tenantSlug: input.tenantSlug?.trim() || undefined,
      });
      const stored = await persistPair(pair);
      await loadIdentity(stored);
      setStatus("signed_in");
    },
    [loadIdentity, persistPair],
  );

  const unlock = useCallback(async () => {
    await requireBiometric("Unlock RFApp");
    const stored = sessionRef.current;
    if (!stored) {
      setStatus("signed_out");
      return;
    }
    try {
      await loadIdentity(stored);
      setStatus("signed_in");
    } catch {
      await sessionStore.clear();
      setSession(null);
      setMe(null);
      setDevice(null);
      setStatus("signed_out");
    }
  }, [loadIdentity]);

  const signOut = useCallback(async () => {
    const refreshToken = sessionRef.current?.refreshToken;
    if (refreshToken) {
      await api.logout({ refreshToken }).catch(() => undefined);
    }
    await sessionStore.clear();
    setSession(null);
    setMe(null);
    setDevice(null);
    setStatus("signed_out");
  }, []);

  const lock = useCallback(() => {
    if (!biometrics.available) return;
    setStatus((current) => (current === "signed_in" ? "locked" : current));
  }, [biometrics.available]);

  const getAccessToken = useCallback(async (): Promise<string> => {
    const current = sessionRef.current;
    if (!current) throw new ApiError("You are signed out.", 401);

    const expiresAt = Date.parse(current.accessExpiresAt);
    const stillFresh = Number.isFinite(expiresAt) && expiresAt - Date.now() > 60_000;
    if (stillFresh) return current.accessToken;

    try {
      if (!refreshPromiseRef.current) {
        refreshPromiseRef.current = api
          .refresh({ refreshToken: current.refreshToken })
          .then((pair) => persistPair(pair))
          .finally(() => {
            refreshPromiseRef.current = null;
          });
      }
      const next = await refreshPromiseRef.current;
      return next.accessToken;
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        await signOut();
      }
      throw error;
    }
  }, [persistPair, signOut]);

  const refreshMe = useCallback(async () => {
    const token = await getAccessToken();
    setMe(await api.me(token));
  }, [getAccessToken]);

  const reRegisterDevice = useCallback(async () => {
    if (!me) throw new Error("Not signed in.");
    const token = await getAccessToken();
    const registered = await ensureRegisteredDevice(token, me.user.id, { forceNew: true });
    setDevice(registered);
    setDeviceError(null);
  }, [getAccessToken, me]);

  /**
   * Enrol (or replace) the face template by running the live camera check.
   * With the native engine compiled in this stores a real MobileFaceNet
   * embedding; in demo builds without the module it stores the seeded template.
   */
  const enrollFace = useCallback(async () => {
    const token = await getAccessToken();
    const proof = await requestFaceProof();
    await api.enrollFace(token, {
      embedding: proof.embedding,
      modelVersion: proof.modelVersion,
      quality: proof.livenessScore,
    });
  }, [getAccessToken]);

  const value = useMemo<AuthState>(
    () => ({
      status,
      me,
      session,
      device,
      biometrics,
      signer: signerKind(),
      deviceError,
      signIn,
      activate,
      unlock,
      signOut,
      lock,
      getAccessToken,
      refreshMe,
      reRegisterDevice,
      enrollFace,
    }),
    [
      status,
      me,
      session,
      device,
      biometrics,
      deviceError,
      signIn,
      activate,
      unlock,
      signOut,
      lock,
      getAccessToken,
      refreshMe,
      reRegisterDevice,
      enrollFace,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside <AuthProvider>.");
  return context;
}

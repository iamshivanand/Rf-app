import * as Network from "expo-network";

/**
 * Connectivity policy: this app is online-only.
 *
 * There is deliberately no local punch queue. Every action that needs the
 * server checks the connection first, and the UI shows a persistent banner
 * telling the user to reconnect. If the check itself fails (for example on a
 * platform where the network module is unavailable), assume the device is
 * online and let the real request surface the error.
 *
 * We block only when there is NO connected interface (airplane mode, radios
 * off). Android's `isInternetReachable` flag additionally requires the OS
 * captive-portal probe to have succeeded — on corporate Wi-Fi, emulators and
 * some carriers that probe is blocked or slow even though the internet works,
 * so treating it as authoritative bricks the app with a false "offline".
 * When the interface is up but the internet is genuinely dead, the request
 * itself fails with "Cannot reach the server", which is the accurate signal.
 */

export const OFFLINE_MESSAGE =
  "No internet connection. Connect to Wi-Fi or mobile data and try again.";

export async function hasInternet(): Promise<boolean> {
  try {
    const state = await Network.getNetworkStateAsync();
    return state.isConnected !== false;
  } catch {
    return true;
  }
}

/** Reactive offline flag for UI. Unknown/initial state is treated as online. */
export function useIsOffline(): boolean {
  const state = Network.useNetworkState();
  return state.isConnected === false;
}

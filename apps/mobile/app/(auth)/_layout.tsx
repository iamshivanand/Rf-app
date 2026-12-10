import { Redirect, Stack } from "expo-router";
import { Splash } from "@/components/splash";
import { useAuth } from "@/lib/auth";

export default function AuthLayout() {
  const { status } = useAuth();

  if (status === "loading") return <Splash />;
  if (status === "signed_in" || status === "locked") return <Redirect href="/" />;

  return <Stack screenOptions={{ headerShown: false }} />;
}

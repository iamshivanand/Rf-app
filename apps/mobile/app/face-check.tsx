import { CameraView, useCameraPermissions } from "expo-camera";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { DEMO_MODE } from "@/lib/config";
import {
  analyzeFace,
  analyzeFacePair,
  cancelFaceProof,
  completeFaceProof,
  DEMO_FACE_MODEL,
  demoEmbedding,
  hasNativeFaceEngine,
  hasPendingFaceProof,
} from "@/lib/face";
import { FACE_TEST_IMAGE_BASE64, FACE_TEST_MODE } from "@/lib/face-test";
import { radius, spacing, type ThemeColors, useThemedStyles } from "@/theme";

/**
 * Face check modal.
 *
 * Primary path: the JPEG is analysed on-device (BlazeFace detector +
 * MobileFaceNet embedding + passive liveness heuristic); only the embedding
 * and scores leave the phone. The demo shim exists only for demo builds
 * without the compiled native module (Expo Go / protocol demos).
 */
export default function FaceCheckScreen() {
  const { colors, styles } = useThemedStyles(createStyles);
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [instruction, setInstruction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requested = useRef(false);
  const pendingOnMount = useRef(hasPendingFaceProof());
  const nativeEngine = hasNativeFaceEngine();
  const demoAllowed = DEMO_MODE && !nativeEngine;

  useEffect(() => {
    if (!permission?.granted && !requested.current) {
      requested.current = true;
      void requestPermission();
    }
  }, [permission, requestPermission]);

  useEffect(() => {
    return () => {
      // If the user swipes this modal away, fail the awaiting step-up instead
      // of leaving it hanging.
      cancelFaceProof("Face check was closed.");
    };
  }, []);

  function finishDemo(withSelfie?: string) {
    completeFaceProof({
      embedding: demoEmbedding(),
      livenessScore: 0.97,
      selfieB64: withSelfie,
      modelVersion: DEMO_FACE_MODEL,
    });
    router.back();
  }

  async function capture() {
    if (!cameraRef.current && !FACE_TEST_MODE) return;
    setCapturing(true);
    setInstruction(null);
    setError(null);
    let selfieB64: string | undefined;
    if (FACE_TEST_MODE) {
      // Scripted validation: analyse the embedded face image instead of the
      // live camera feed.
      selfieB64 = FACE_TEST_IMAGE_BASE64 || undefined;
      if (!selfieB64) {
        setError("No test image embedded in this build.");
        setCapturing(false);
        return;
      }
    } else {
      try {
        const photo = await cameraRef.current?.takePictureAsync({
          quality: 0.6,
          base64: true,
          skipProcessing: true,
        });
        selfieB64 = photo?.base64 ?? undefined;
      } catch {
        setError("Could not capture the selfie. Try again.");
        setCapturing(false);
        return;
      }
    }

    if (nativeEngine && selfieB64) {
      try {
        let analysis: Awaited<ReturnType<typeof analyzeFace>>;
        if (!FACE_TEST_MODE && cameraRef.current) {
          setInstruction("Hold steady and slightly nod or turn your head...");
          await new Promise((resolve) => setTimeout(resolve, 650));
          const frame2 = await cameraRef.current.takePictureAsync({
            quality: 0.6,
            base64: true,
            skipProcessing: true,
          });
          setInstruction(null);
          analysis = frame2?.base64
            ? await analyzeFacePair(selfieB64, frame2.base64)
            : await analyzeFace(selfieB64);
          if (frame2?.base64) selfieB64 = frame2.base64;
        } else {
          analysis = await analyzeFace(selfieB64);
        }
        if (!analysis.found || analysis.embedding.length === 0) {
          setError("No face detected. Center your face in the oval and try again.");
          setCapturing(false);
          return;
        }
        completeFaceProof({
          embedding: analysis.embedding,
          livenessScore: analysis.livenessScore,
          selfieB64,
          modelVersion: analysis.modelVersion,
        });
        router.back();
        return;
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Face analysis failed. Try again.");
        setCapturing(false);
        return;
      }
    }

    if (!demoAllowed) {
      setError("On-device face verification requires the native build.");
      setCapturing(false);
      return;
    }

    // Demo builds without the native module (Expo Go): seeded template.
    finishDemo(selfieB64);
  }

  function cancel() {
    cancelFaceProof();
    router.back();
  }

  if (!pendingOnMount.current) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.centered}>
          <Text style={styles.title}>Nothing to verify</Text>
          <Text style={styles.body}>Start a punch or leave request to run a face check.</Text>
          <Pressable style={styles.secondary} onPress={() => router.back()}>
            <Text style={styles.secondaryText}>Close</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <Text style={styles.title}>Face check</Text>
        <Text style={styles.body}>
          {nativeEngine
            ? "Center your face in the oval. The model runs entirely on this phone."
            : "Center your face in the oval, in good light."}
        </Text>
      </View>

      {demoAllowed ? (
        <View style={styles.demoBanner}>
          <Text style={styles.demoBannerTitle}>Demo Face Mode (Expo Go)</Text>
          <Text style={styles.demoBannerBody}>
            Expo Go uses a test face vector instead of on-device AI. Install the native APK for real
            face matching.
          </Text>
        </View>
      ) : null}

      <View style={styles.cameraWrap}>
        {FACE_TEST_MODE ? (
          <View style={[styles.camera, styles.cameraFallback]}>
            <Text style={styles.fallbackTitle}>Scripted model test</Text>
            <Text style={styles.fallbackBody}>
              Capture runs the on-device detector and embedding model against the bundled test face
              instead of the camera.
            </Text>
          </View>
        ) : permission?.granted ? (
          <CameraView ref={cameraRef} style={styles.camera} facing="front" />
        ) : (
          <View style={[styles.camera, styles.cameraFallback]}>
            {permission === null ? (
              <ActivityIndicator color={colors.accent} />
            ) : (
              <>
                <Text style={styles.fallbackTitle}>Camera permission needed</Text>
                <Text style={styles.fallbackBody}>
                  The selfie is part of the AAL2 check. You can continue in demo mode without it.
                </Text>
                <Pressable style={styles.secondary} onPress={() => requestPermission()}>
                  <Text style={styles.secondaryText}>Grant camera access</Text>
                </Pressable>
              </>
            )}
          </View>
        )}
        <View pointerEvents="none" style={styles.oval} />
      </View>

      {instruction ? <Text style={styles.instruction}>{instruction}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={styles.actions}>
        <Pressable
          style={[styles.primary, capturing ? styles.primaryBusy : null]}
          onPress={() => void capture()}
          disabled={capturing || (!permission?.granted && !FACE_TEST_MODE)}
        >
          {capturing ? (
            <ActivityIndicator color={colors.accentText} />
          ) : (
            <Text style={styles.primaryText}>
              {demoAllowed ? "Capture selfie (Demo mode)" : "Capture & continue"}
            </Text>
          )}
        </Pressable>

        {demoAllowed ? (
          <Pressable style={styles.secondary} onPress={() => finishDemo()} disabled={capturing}>
            <Text style={styles.secondaryText}>Continue in demo mode</Text>
          </Pressable>
        ) : null}

        <Pressable style={styles.cancel} onPress={cancel} disabled={capturing}>
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.bg, padding: spacing.xl, gap: spacing.lg },
    centered: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md },
    header: { gap: spacing.xs },
    title: { color: colors.text, fontSize: 22, fontWeight: "700" },
    body: { color: colors.muted, fontSize: 13, lineHeight: 18 },
    cameraWrap: {
      flex: 1,
      borderRadius: radius.lg,
      overflow: "hidden",
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    camera: { flex: 1 },
    cameraFallback: {
      alignItems: "center",
      justifyContent: "center",
      gap: spacing.md,
      padding: spacing.xl,
    },
    fallbackTitle: { color: colors.text, fontSize: 15, fontWeight: "600" },
    fallbackBody: { color: colors.faint, fontSize: 12, textAlign: "center", lineHeight: 17 },
    oval: {
      position: "absolute",
      top: "18%",
      bottom: "18%",
      left: "18%",
      right: "18%",
      borderRadius: 999,
      borderWidth: 2,
      borderColor: "rgba(16,185,129,0.7)",
    },
    actions: { gap: spacing.sm },
    primary: {
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.accent,
      borderRadius: radius.md,
      paddingVertical: 14,
    },
    primaryBusy: { opacity: 0.7 },
    primaryText: { color: colors.accentText, fontSize: 15, fontWeight: "700" },
    secondary: {
      alignItems: "center",
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      paddingVertical: 12,
      paddingHorizontal: spacing.lg,
    },
    secondaryText: { color: colors.text, fontSize: 14, fontWeight: "600" },
    cancel: { alignItems: "center", paddingVertical: 10 },
    cancelText: { color: colors.faint, fontSize: 13 },
    demoBanner: {
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.warnBorder,
      backgroundColor: colors.warnSoft,
      padding: spacing.md,
      gap: 2,
    },
    demoBannerTitle: { color: colors.warn, fontSize: 12, fontWeight: "700" },
    demoBannerBody: { color: colors.warnText, fontSize: 11, lineHeight: 15 },
    instruction: { color: colors.infoText, fontSize: 13, fontWeight: "600", textAlign: "center" },
    error: { color: colors.danger, fontSize: 12 },
  });

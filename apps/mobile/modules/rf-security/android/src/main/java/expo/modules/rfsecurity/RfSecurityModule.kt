package expo.modules.rfsecurity

import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject
import java.math.BigInteger
import java.security.InvalidKeyException
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import kotlin.concurrent.thread

/**
 * Hardware-backed device identity for RFApp.
 *
 * - Generates a P-256 key inside the Android Keystore (StrongBox when present).
 * - Requires a fresh BiometricPrompt authorisation for every signature.
 * - Exports the public key as a JWK plus the Key Attestation certificate chain,
 *   which the server can later verify to prove the key really is hardware-backed.
 *
 * The private key is non-exportable and is invalidated when biometrics change.
 */
class RfSecurityModule : Module() {
  private val keyStore: KeyStore by lazy {
    KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
  }

  override fun definition() = ModuleDefinition {
    Name("RfSecurity")

    AsyncFunction("ensureKey") { alias: String, requireBiometric: Boolean ->
      ensureKey(alias, requireBiometric)
    }

    AsyncFunction("hasKey") { alias: String ->
      keyStore.containsAlias(alias)
    }

    AsyncFunction("isHardwareBacked") { alias: String ->
      isHardwareBacked(alias)
    }

    AsyncFunction("deleteKey") { alias: String ->
      if (keyStore.containsAlias(alias)) {
        keyStore.deleteEntry(alias)
      }
    }

    AsyncFunction("sign") { alias: String, data: String, title: String, subtitle: String, promise: Promise ->
      signWithBiometric(alias, data, title, subtitle, promise)
    }

    // ---- on-device face pipeline ------------------------------------------

    AsyncFunction("analyzeFace") { imageBase64: String, promise: Promise ->
      analyzeFace(imageBase64, promise)
    }

    AsyncFunction("analyzeFacePair") { frame1Base64: String, frame2Base64: String, promise: Promise ->
      analyzeFacePair(frame1Base64, frame2Base64, promise)
    }
  }

  private fun decodeBase64Image(imageBase64: String): ByteArray {
    val clean = if (imageBase64.contains(",")) {
      imageBase64.substringAfter(",")
    } else {
      imageBase64
    }
    return Base64.decode(clean, Base64.DEFAULT)
  }

  private fun analyzeFace(imageBase64: String, promise: Promise) {
    val context = appContext?.applicationContext
    if (context == null) {
      promise.reject("E_NO_CONTEXT", "No application context for the face engine", null)
      return
    }
    thread {
      try {
        val bytes = decodeBase64Image(imageBase64)
        val result = FaceEngine.analyse(context, bytes)
        promise.resolve(
          mapOf(
            "found" to true,
            "embedding" to result.embedding.map { it.toDouble() },
            "livenessScore" to result.livenessScore,
            "quality" to result.quality,
            "modelVersion" to FaceEngine.MODEL_VERSION,
            "livenessVersion" to FaceEngine.LIVENESS_VERSION,
          ),
        )
      } catch (error: Exception) {
        promise.reject("FACE_ANALYSIS_FAILED", error.message ?: "Face analysis failed", error)
      }
    }
  }

  private fun analyzeFacePair(frame1Base64: String, frame2Base64: String, promise: Promise) {
    val context = appContext?.applicationContext
    if (context == null) {
      promise.reject("E_NO_CONTEXT", "No application context for the face engine", null)
      return
    }
    thread {
      try {
        val bytes1 = decodeBase64Image(frame1Base64)
        val bytes2 = decodeBase64Image(frame2Base64)
        val result = FaceEngine.analysePair(context, bytes1, bytes2)
        promise.resolve(
          mapOf(
            "found" to true,
            "embedding" to result.embedding.map { it.toDouble() },
            "livenessScore" to result.livenessScore,
            "quality" to result.quality,
            "modelVersion" to FaceEngine.MODEL_VERSION,
            "livenessVersion" to FaceEngine.LIVENESS_VERSION,
          ),
        )
      } catch (error: Exception) {
        promise.reject("FACE_ANALYSIS_FAILED", error.message ?: "Face analysis failed", error)
      }
    }
  }

  private fun ensureKey(alias: String, requireBiometric: Boolean): String {
    if (!keyStore.containsAlias(alias)) {
      if (requireBiometric) {
        val context = appContext?.reactContext ?: appContext?.applicationContext
        if (context != null) {
          val canAuth = BiometricManager.from(context)
            .canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)
          if (canAuth == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED) {
            throw CodedException(
              "E_NO_BIOMETRICS",
              "No biometric lock is enrolled on this phone. Set up fingerprint or face unlock in Android settings.",
              null,
            )
          }
          if (canAuth != BiometricManager.BIOMETRIC_SUCCESS) {
            throw CodedException(
              "E_NO_BIOMETRICS",
              "Biometric hardware is unavailable on this device.",
              null,
            )
          }
        }
      }
      try {
        generateKey(alias, requireBiometric)
      } catch (error: Exception) {
        val message = error.message ?: ""
        if (message.contains("biometric", ignoreCase = true) || error is IllegalStateException) {
          throw CodedException(
            "E_NO_BIOMETRICS",
            "No biometric lock is enrolled on this phone. Set up fingerprint or face unlock in Android settings.",
            error,
          )
        }
        throw error
      }
    }
    return publicKeyJson(alias)
  }

  private fun generateKey(alias: String, requireBiometric: Boolean) {
    val builder = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN)
      .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
      .setDigests(KeyProperties.DIGEST_SHA256)
      .setUserAuthenticationRequired(requireBiometric)
      .setInvalidatedByBiometricEnrollment(true)
      .setAttestationChallenge("rfapp-device-key-v1".toByteArray(Charsets.UTF_8))

    val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore")

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      try {
        builder.setIsStrongBoxBacked(true)
        generator.initialize(builder.build())
        generator.generateKeyPair()
        return
      } catch (_: Exception) {
        // StrongBox is optional; fall back to the TEE-backed Keystore.
        builder.setIsStrongBoxBacked(false)
      }
    }

    generator.initialize(builder.build())
    generator.generateKeyPair()
  }

  private fun publicKeyJson(alias: String): String {
    val certificate = keyStore.getCertificate(alias)
      ?: throw IllegalStateException("No certificate for key alias $alias")
    val publicKey = certificate.publicKey as ECPublicKey

    val jwk = JSONObject().apply {
      put("kty", "EC")
      put("crv", "P-256")
      put("x", base64Url(toFixedLength(publicKey.w.affineX, 32)))
      put("y", base64Url(toFixedLength(publicKey.w.affineY, 32)))
      put("ext", true)
      put("key_ops", JSONArray().put("verify"))
    }

    val chain = keyStore.getCertificateChain(alias)
      ?.map { Base64.encodeToString(it.encoded, Base64.NO_WRAP) }
      ?: emptyList()

    val payload = JSONObject().apply {
      put("publicKeyJwk", jwk)
      put("hardwareBacked", isHardwareBacked(alias))
      put("attestationChain", JSONArray(chain))
    }
    return payload.toString()
  }

  private fun isHardwareBacked(alias: String): Boolean {
    return try {
      val factory = KeyFactory.getInstance("EC", "AndroidKeyStore")
      val key = keyStore.getKey(alias, null)
      val info = factory.getKeySpec(key, KeyInfo::class.java) as KeyInfo
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        info.securityLevel == KeyProperties.SECURITY_LEVEL_STRONGBOX ||
          info.securityLevel == KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT
      } else {
        @Suppress("DEPRECATION")
        info.isInsideSecureHardware
      }
    } catch (_: Exception) {
      false
    }
  }

  private fun signWithBiometric(
    alias: String,
    data: String,
    title: String,
    subtitle: String,
    promise: Promise,
  ) {
    val activity = appContext.currentActivity as? FragmentActivity
    if (activity == null) {
      promise.reject("E_NO_ACTIVITY", "No foreground activity for the biometric prompt", null)
      return
    }
    if (!keyStore.containsAlias(alias)) {
      promise.reject("E_NO_KEY", "No signing key for alias $alias", null)
      return
    }

    try {
      val canAuth = BiometricManager.from(activity)
        .canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)
      if (canAuth == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED) {
        promise.reject(
          "E_NO_BIOMETRICS",
          "No biometric lock is enrolled on this phone. Set up fingerprint or face unlock in Android settings.",
          null,
        )
        return
      }
      if (canAuth != BiometricManager.BIOMETRIC_SUCCESS) {
        promise.reject(
          "E_NO_BIOMETRICS",
          "Biometric authentication is unavailable on this device right now.",
          null,
        )
        return
      }

      val privateKey = keyStore.getKey(alias, null) as PrivateKey
      val signature = Signature.getInstance("SHA256withECDSA").apply { initSign(privateKey) }

      val promptInfo = BiometricPrompt.PromptInfo.Builder()
        .setTitle(title)
        .setSubtitle(subtitle)
        .setNegativeButtonText("Cancel")
        .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
        .build()

      val executor = ContextCompat.getMainExecutor(activity)
      val callback = object : BiometricPrompt.AuthenticationCallback() {
        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
          try {
            val authorized = result.cryptoObject?.signature ?: signature
            authorized.update(data.toByteArray(Charsets.UTF_8))
            val signed = authorized.sign()
            promise.resolve(
              mapOf(
                "signatureB64" to Base64.encodeToString(signed, Base64.NO_WRAP),
                "signatureFormat" to "der",
              ),
            )
          } catch (error: Exception) {
            promise.reject("E_FAILED", error.message ?: error.toString(), error)
          }
        }

        override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
          promise.reject("E_BIOMETRIC", errString.toString(), null)
        }

        override fun onAuthenticationFailed() {
          // A single non-match: keep the prompt open so the user can retry.
        }
      }

      activity.runOnUiThread {
        try {
          BiometricPrompt(activity, executor, callback).authenticate(
            promptInfo,
            BiometricPrompt.CryptoObject(signature),
          )
        } catch (error: Exception) {
          promise.reject("E_FAILED", error.message ?: error.toString(), error)
        }
      }
    } catch (error: KeyPermanentlyInvalidatedException) {
      promise.reject(
        "E_KEY_INVALIDATED",
        "Your device biometrics changed. Re-register this device from Profile.",
        error,
      )
    } catch (error: InvalidKeyException) {
      promise.reject(
        "E_KEY_INVALIDATED",
        "Your signing key is no longer valid. Re-register this device from Profile.",
        error,
      )
    } catch (error: Exception) {
      promise.reject("E_FAILED", error.message ?: error.toString(), error)
    }
  }

  private fun toFixedLength(value: BigInteger, length: Int): ByteArray {
    val bytes = value.toByteArray()
    return when {
      bytes.size == length -> bytes
      bytes.size > length -> bytes.copyOfRange(bytes.size - length, bytes.size)
      else -> ByteArray(length - bytes.size) + bytes
    }
  }

  private fun base64Url(bytes: ByteArray): String =
    Base64.encodeToString(bytes, Base64.NO_WRAP or Base64.URL_SAFE or Base64.NO_PADDING)
}

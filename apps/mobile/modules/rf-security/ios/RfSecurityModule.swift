import CryptoKit
import DeviceCheck
import ExpoModulesCore
import Foundation
import LocalAuthentication
import Security

public class RfSecurityModule: Module {
  public func definition() -> ModuleDefinition {
    Name("RfSecurity")

    AsyncFunction("ensureKey") { (alias: String, requireBiometric: Bool) -> String in
      return try self.ensureKey(alias: alias, requireBiometric: requireBiometric)
    }

    AsyncFunction("hasKey") { (alias: String) -> Bool in
      return self.loadPrivateKey(alias: alias) != nil
    }

    AsyncFunction("isHardwareBacked") { (_: String) -> Bool in
      return SecureEnclave.isAvailable
    }

    AsyncFunction("deleteKey") { (alias: String) in
      let query: [String: Any] = [
        kSecClass as String: kSecClassKey,
        kSecAttrApplicationTag as String: alias.data(using: .utf8)!,
      ]
      SecItemDelete(query as CFDictionary)
    }

    AsyncFunction("sign") { (alias: String, data: String, title: String, subtitle: String, promise: Promise) in
      self.signWithBiometric(alias: alias, data: data, title: title, subtitle: subtitle, promise: promise)
    }

    AsyncFunction("analyzeFace") { (imageBase64: String, promise: Promise) in
      DispatchQueue.global(qos: .userInitiated).async {
        do {
          let bytes = try self.decodeBase64Image(imageBase64)
          let result = try FaceEngine.analyse(jpegData: bytes)
          promise.resolve([
            "found": true,
            "embedding": result.embedding,
            "livenessScore": result.livenessScore,
            "quality": result.quality,
            "modelVersion": FaceEngine.modelVersion,
            "livenessVersion": FaceEngine.livenessVersion,
          ])
        } catch {
          promise.reject("FACE_ANALYSIS_FAILED", error.localizedDescription)
        }
      }
    }

    AsyncFunction("analyzeFacePair") { (frame1Base64: String, frame2Base64: String, promise: Promise) in
      DispatchQueue.global(qos: .userInitiated).async {
        do {
          let b1 = try self.decodeBase64Image(frame1Base64)
          let b2 = try self.decodeBase64Image(frame2Base64)
          let result = try FaceEngine.analysePair(frame1: b1, frame2: b2)
          promise.resolve([
            "found": true,
            "embedding": result.embedding,
            "livenessScore": result.livenessScore,
            "quality": result.quality,
            "modelVersion": FaceEngine.modelVersion,
            "livenessVersion": FaceEngine.livenessVersion,
          ])
        } catch {
          promise.reject("FACE_ANALYSIS_FAILED", error.localizedDescription)
        }
      }
    }
  }

  private func decodeBase64Image(_ input: String) throws -> Data {
    let clean = input.contains(",") ? String(input.split(separator: ",").last ?? "") : input
    guard let data = Data(base64Encoded: clean, options: .ignoreUnknownCharacters) else {
      throw NSError(domain: "RfSecurity", code: 1, userInfo: [NSLocalizedDescriptionKey: "Invalid base64 image"])
    }
    return data
  }

  private func ensureKey(alias: String, requireBiometric: Bool) throws -> String {
    if requireBiometric {
      let ctx = LAContext()
      var authErr: NSError?
      if !ctx.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &authErr) {
        throw NSError(
          domain: "RfSecurity",
          code: 2,
          userInfo: [NSLocalizedDescriptionKey: "No Face ID or Touch ID is enrolled on this iPhone."]
        )
      }
    }

    let privateKey = try loadPrivateKey(alias: alias) ?? generateKey(alias: alias, requireBiometric: requireBiometric)
    guard let pubKey = SecKeyCopyPublicKey(privateKey) else {
      throw NSError(domain: "RfSecurity", code: 3, userInfo: [NSLocalizedDescriptionKey: "Could not export public key"])
    }
    var err: Unmanaged<CFError>?
    guard let raw = SecKeyCopyExternalRepresentation(pubKey, &err) as Data? else {
      throw err?.takeRetainedValue() ?? NSError(domain: "RfSecurity", code: 4)
    }
    // Uncompressed EC P-256 point: 0x04 || X(32) || Y(32)
    guard raw.count == 65, raw[0] == 0x04 else {
      throw NSError(domain: "RfSecurity", code: 5, userInfo: [NSLocalizedDescriptionKey: "Unexpected EC key length"])
    }
    let x = raw.subdata(in: 1..<33)
    let y = raw.subdata(in: 33..<65)
    let jwk: [String: Any] = [
      "kty": "EC",
      "crv": "P-256",
      "x": base64Url(x),
      "y": base64Url(y),
      "ext": true,
      "key_ops": ["verify"],
    ]
    let payload: [String: Any] = [
      "publicKeyJwk": jwk,
      "hardwareBacked": SecureEnclave.isAvailable,
      "attestationChain": [] as [String],
    ]
    let json = try JSONSerialization.data(withJSONObject: payload, options: [])
    return String(data: json, encoding: .utf8) ?? "{}"
  }

  private func loadPrivateKey(alias: String) -> SecKey? {
    let query: [String: Any] = [
      kSecClass as String: kSecClassKey,
      kSecAttrApplicationTag as String: alias.data(using: .utf8)!,
      kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
      kSecReturnRef as String: true,
    ]
    var item: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &item)
    guard status == errSecSuccess else { return nil }
    return (item as! SecKey)
  }

  private func generateKey(alias: String, requireBiometric: Bool) throws -> SecKey {
    var flags: SecAccessControlCreateFlags = []
    if SecureEnclave.isAvailable {
      flags.insert(.privateKeyUsage)
    }
    if requireBiometric {
      flags.insert(.biometryCurrentSet)
    }
    var accessErr: Unmanaged<CFError>?
    guard let access = SecAccessControlCreateWithFlags(
      kCFAllocatorDefault,
      kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
      flags,
      &accessErr
    ) else {
      throw accessErr!.takeRetainedValue()
    }

    var attrs: [String: Any] = [
      kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
      kSecAttrKeySizeInBits as String: 256,
      kSecPrivateKeyAttrs as String: [
        kSecAttrIsPermanent as String: true,
        kSecAttrApplicationTag as String: alias.data(using: .utf8)!,
        kSecAttrAccessControl as String: access,
      ],
    ]
    if SecureEnclave.isAvailable {
      attrs[kSecAttrTokenID as String] = kSecAttrTokenIDSecureEnclave
    }
    var err: Unmanaged<CFError>?
    guard let key = SecKeyCreateRandomKey(attrs as CFDictionary, &err) else {
      throw err?.takeRetainedValue() ?? NSError(domain: "RfSecurity", code: 6)
    }
    return key
  }

  private func signWithBiometric(alias: String, data: String, title: String, subtitle: String, promise: Promise) {
    guard let privateKey = loadPrivateKey(alias: alias) else {
      promise.reject("E_NO_KEY", "No signing key for alias \(alias)")
      return
    }
    let ctx = LAContext()
    ctx.localizedReason = "\(title) — \(subtitle)"
    ctx.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: ctx.localizedReason) { ok, err in
      if !ok {
        promise.reject("E_BIOMETRIC", err?.localizedDescription ?? "Biometric authentication failed")
        return
      }
      DispatchQueue.global(qos: .userInitiated).async {
        let digestData = Data(data.utf8)
        var signErr: Unmanaged<CFError>?
        guard let sig = SecKeyCreateSignature(
          privateKey,
          .ecdsaSignatureMessageX962SHA256,
          digestData as CFData,
          &signErr
        ) as Data? else {
          promise.reject("E_FAILED", signErr?.takeRetainedValue().localizedDescription ?? "Signing failed")
          return
        }
        promise.resolve([
          "signatureB64": sig.base64EncodedString(),
          "signatureFormat": "der",
        ])
      }
    }
  }

  private func base64Url(_ data: Data) -> String {
    return data.base64EncodedString()
      .replacingOccurrences(of: "+", with: "-")
      .replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "=", with: "")
  }
}

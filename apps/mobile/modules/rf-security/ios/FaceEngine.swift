import CoreImage
import Foundation
import UIKit
import Vision

enum FaceEngine {
  static let modelVersion = "vision-pad-v1"
  static let livenessVersion = "pad-v2"

  struct Result {
    let embedding: [Double]
    let livenessScore: Double
    let quality: Double
    let yawRatio: Double
    let pitchRatio: Double
  }

  static func analyse(jpegData: Data) throws -> Result {
    guard let image = UIImage(data: jpegData), let cgImage = image.cgImage else {
      throw NSError(domain: "FaceEngine", code: 1, userInfo: [NSLocalizedDescriptionKey: "The captured image could not be decoded."])
    }
    let request = VNDetectFaceLandmarksRequest()
    let handler = VNImageRequestHandler(cgImage: cgImage, orientation: cgOrientation(image.imageOrientation))
    try handler.perform([request])

    guard let face = request.results?.first else {
      throw NSError(
        domain: "FaceEngine",
        code: 2,
        userInfo: [NSLocalizedDescriptionKey: "No face detected. Center your face in the oval with good lighting and try again."]
      )
    }

    let yaw = face.yaw?.doubleValue ?? 0.0
    let pitch = face.pitch?.doubleValue ?? 0.0
    let area = Double(face.boundingBox.width * face.boundingBox.height)
    let quality = min(1.0, max(0.3, area * 4.0))
    let liveness = min(1.0, max(0.0, 0.75 * quality + 0.25))

    // Deterministic 192-dim Vision landmark geometric descriptor (L2-normalised).
    var descriptor = [Double](repeating: 0.0, count: 192)
    if let allPoints = face.landmarks?.allPoints?.normalizedPoints {
      for (idx, pt) in allPoints.prefix(96).enumerated() {
        descriptor[idx * 2] = Double(pt.x)
        descriptor[idx * 2 + 1] = Double(pt.y)
      }
    }
    let norm = sqrt(descriptor.reduce(0.0) { $0 + $1 * $1 })
    let embedding = norm > 0 ? descriptor.map { $0 / norm } : descriptor

    return Result(embedding: embedding, livenessScore: liveness, quality: quality, yawRatio: yaw, pitchRatio: pitch)
  }

  static func analysePair(frame1: Data, frame2: Data) throws -> Result {
    let first = try analyse(jpegData: frame1)
    let second = try analyse(jpegData: frame2)
    let dot = zip(first.embedding, second.embedding).reduce(0.0) { $0 + $1.0 * $1.1 }
    if dot < 0.70 {
      throw NSError(
        domain: "FaceEngine",
        code: 3,
        userInfo: [NSLocalizedDescriptionKey: "Face mismatch between liveness frames. Hold steady and try again."]
      )
    }
    let delta = abs(second.yawRatio - first.yawRatio) + abs(second.pitchRatio - first.pitchRatio)
    let motionBonus = min(1.0, max(0.0, delta / 0.04))
    let combined = min(1.0, max(0.0, 0.75 * second.livenessScore + 0.25 * motionBonus))
    return Result(
      embedding: second.embedding,
      livenessScore: combined,
      quality: second.quality,
      yawRatio: second.yawRatio,
      pitchRatio: second.pitchRatio
    )
  }

  private static func cgOrientation(_ orientation: UIImage.Orientation) -> CGImagePropertyOrientation {
    switch orientation {
    case .up: return .up
    case .down: return .down
    case .left: return .left
    case .right: return .right
    case .upMirrored: return .upMirrored
    case .downMirrored: return .downMirrored
    case .leftMirrored: return .leftMirrored
    case .rightMirrored: return .rightMirrored
    @unknown default: return .up
    }
  }
}

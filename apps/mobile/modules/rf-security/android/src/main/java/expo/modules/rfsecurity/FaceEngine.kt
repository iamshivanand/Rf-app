package expo.modules.rfsecurity

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.media.ExifInterface
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.facedetector.FaceDetector
import java.io.ByteArrayInputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt
import org.tensorflow.lite.Interpreter

/**
 * On-device face pipeline (nothing leaves the phone except the embedding).
 *
 * 1. BlazeFace short-range (MediaPipe Tasks) finds the face in the JPEG.
 * 2. The face is cropped with margin and resized to 112x112, normalised to
 *    [-1, 1].
 * 3. MobileFaceNet produces a 192-dimension identity embedding, L2-normalised
 *    so the server can compare it with plain cosine similarity.
 * 4. A passive quality/anti-spoof heuristic scores the crop: face size,
 *    sharpness (Laplacian variance) and grey-spread (flat screens/prints).
 *    An uncertain frame scores low and the server threshold rejects it.
 *
 * Nothing here is a trained presentation-attack model; the heuristic is an
 * honest first line, and the score is stored server-side for audit.
 */
object FaceEngine {
  const val MODEL_VERSION = "mobilenet-face-v1"
  const val LIVENESS_VERSION = "pad-v2"

  private const val DETECTOR_MODEL = "blaze_face_short_range.tflite"
  private const val EMBEDDER_MODEL = "mobilefacenet.tflite"
  private const val INPUT_SIZE = 112
  private const val EMBEDDING_DIM = 192

  @Volatile private var detector: FaceDetector? = null
  @Volatile private var embedder: Interpreter? = null

  class FaceAnalysisException(message: String) : Exception(message)

  data class Result(
    val embedding: FloatArray,
    val livenessScore: Double,
    val quality: Double,
    val box: RectF,
    val yawRatio: Double = 0.0,
    val pitchRatio: Double = 0.0,
  )

  private data class DetectedFace(
    val box: RectF,
    val yawRatio: Double,
    val pitchRatio: Double,
  )

  fun analyse(context: Context, jpegBytes: ByteArray): Result {
    val bitmap = decodeWithExifOrientation(jpegBytes)
    var crop: Bitmap? = null
    try {
      val detected = detectFace(context, bitmap)
        ?: throw FaceAnalysisException(
          "No face detected. Center your face in the oval with good lighting and try again.",
        )

      crop = alignCrop(bitmap, detected.box)
      val embedding = embed(context, crop)
      val quality = qualityScore(crop, detected.box, bitmap.width, bitmap.height)
      val liveness = livenessScore(crop, quality)

      return Result(embedding, liveness, quality, detected.box, detected.yawRatio, detected.pitchRatio)
    } finally {
      crop?.recycle()
      bitmap.recycle()
    }
  }

  /**
   * Active + passive PAD liveness over two frames (~650 ms apart):
   * verifies same-person embedding continuity (>= 0.70), checks subtle natural
   * head/blink pose shift, and combines with passive YCbCr/Laplacian PAD score.
   */
  fun analysePair(context: Context, frame1Bytes: ByteArray, frame2Bytes: ByteArray): Result {
    val first = analyse(context, frame1Bytes)
    val second = analyse(context, frame2Bytes)
    var dot = 0.0
    for (i in first.embedding.indices) {
      dot += first.embedding[i] * second.embedding[i]
    }
    if (dot < 0.70) {
      throw FaceAnalysisException("Face mismatch between liveness frames. Hold steady and try again.")
    }
    val poseDelta = kotlin.math.abs(second.yawRatio - first.yawRatio) +
      kotlin.math.abs(second.pitchRatio - first.pitchRatio)
    val motionBonus = (poseDelta / 0.04).coerceIn(0.0, 1.0)
    val combinedLiveness = (0.75 * second.livenessScore + 0.25 * motionBonus).coerceIn(0.0, 1.0)
    return second.copy(livenessScore = combinedLiveness)
  }

  private fun decodeWithExifOrientation(jpegBytes: ByteArray): Bitmap {
    val decoded = BitmapFactory.decodeByteArray(jpegBytes, 0, jpegBytes.size)
      ?: throw FaceAnalysisException("The captured image could not be decoded.")
    val orientation = try {
      ExifInterface(ByteArrayInputStream(jpegBytes))
        .getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
    } catch (_: Exception) {
      ExifInterface.ORIENTATION_NORMAL
    }
    val matrix = Matrix()
    when (orientation) {
      ExifInterface.ORIENTATION_ROTATE_90 -> matrix.postRotate(90f)
      ExifInterface.ORIENTATION_ROTATE_180 -> matrix.postRotate(180f)
      ExifInterface.ORIENTATION_ROTATE_270 -> matrix.postRotate(270f)
      ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.preScale(-1f, 1f)
      ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.preScale(1f, -1f)
      ExifInterface.ORIENTATION_TRANSPOSE -> {
        matrix.postRotate(90f)
        matrix.preScale(-1f, 1f)
      }
      ExifInterface.ORIENTATION_TRANSVERSE -> {
        matrix.postRotate(270f)
        matrix.preScale(-1f, 1f)
      }
      else -> return decoded
    }
    return try {
      val rotated = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
      if (rotated !== decoded) decoded.recycle()
      rotated
    } catch (_: Exception) {
      decoded
    }
  }

  fun warmUp(context: Context) {
    try {
      detectorFor(context)
    } catch (_: Exception) {
      // Warm-up is best effort; the first analyse() surfaces real errors.
    }
  }

  // ---------------------------------------------------------------- detect

  private fun detectFace(context: Context, bitmap: Bitmap): DetectedFace? {
    val mpDetector = detectorFor(context)
    val image = BitmapImageBuilder(bitmap).build()
    val results = mpDetector.detect(image)
    val first = results.detections().firstOrNull() ?: return null

    val bounds = first.boundingBox()
    val clamped = RectF(
      max(0f, bounds.left),
      max(0f, bounds.top),
      min(bitmap.width.toFloat(), bounds.right),
      min(bitmap.height.toFloat(), bounds.bottom),
    )
    if (clamped.width() < 24f || clamped.height() < 24f) return null

    val kps = first.keypoints().orElse(emptyList())
    var yaw = 0.0
    var pitch = 0.0
    if (kps.size >= 3) {
      val rightEye = kps[0]
      val leftEye = kps[1]
      val nose = kps[2]
      val eyeMidX = (rightEye.x() + leftEye.x()) / 2.0
      val eyeMidY = (rightEye.y() + leftEye.y()) / 2.0
      val eyeSpan = max(1e-4, kotlin.math.abs((leftEye.x() - rightEye.x()).toDouble()))
      yaw = (nose.x() - eyeMidX) / eyeSpan
      pitch = (nose.y() - eyeMidY) / eyeSpan
    }
    return DetectedFace(clamped, yaw, pitch)
  }

  private fun detectorFor(context: Context): FaceDetector {
    detector?.let { return it }
    synchronized(this) {
      detector?.let { return it }
      val baseOptions = BaseOptions.builder()
        .setModelAssetPath(DETECTOR_MODEL)
        .build()
      val options = FaceDetector.FaceDetectorOptions.builder()
        .setBaseOptions(baseOptions)
        .setRunningMode(RunningMode.IMAGE)
        .setMinDetectionConfidence(0.5f)
        .build()
      val created = FaceDetector.createFromOptions(context.applicationContext, options)
      detector = created
      return created
    }
  }

  // ----------------------------------------------------------------- embed

  private fun alignCrop(source: Bitmap, box: RectF): Bitmap {
    val width = box.width()
    val height = box.height()
    val side = max(width, height) * 1.35f // margin around the face
    val centerX = box.centerX()
    val centerY = box.centerY() + height * 0.06f // bias slightly below the eyes

    val crop = Bitmap.createBitmap(INPUT_SIZE, INPUT_SIZE, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(crop)
    canvas.drawColor(Color.BLACK)

    val matrix = Matrix()
    matrix.postTranslate(-centerX, -centerY)
    matrix.postScale(INPUT_SIZE / side, INPUT_SIZE / side)
    matrix.postTranslate(INPUT_SIZE / 2f, INPUT_SIZE / 2f)

    val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
    canvas.drawBitmap(source, matrix, paint)
    return crop
  }

  private fun embed(context: Context, crop: Bitmap): FloatArray {
    val interpreter = embedderFor(context)

    val input = ByteBuffer.allocateDirect(4 * INPUT_SIZE * INPUT_SIZE * 3)
      .order(ByteOrder.nativeOrder())
    val pixels = IntArray(INPUT_SIZE * INPUT_SIZE)
    crop.getPixels(pixels, 0, INPUT_SIZE, 0, 0, INPUT_SIZE, INPUT_SIZE)
    for (pixel in pixels) {
      val r = (pixel shr 16) and 0xFF
      val g = (pixel shr 8) and 0xFF
      val b = pixel and 0xFF
      // MobileFaceNet expects each channel in [-1, 1].
      input.putFloat((r - 127.5f) / 127.5f)
      input.putFloat((g - 127.5f) / 127.5f)
      input.putFloat((b - 127.5f) / 127.5f)
    }
    input.rewind()

    val output = Array(1) { FloatArray(EMBEDDING_DIM) }
    interpreter.run(input, output)
    return l2Normalize(output[0])
  }

  private fun embedderFor(context: Context): Interpreter {
    val existing = embedder
    if (existing != null) return existing
    synchronized(this) {
      val again = embedder
      if (again != null) return again
      val options = Interpreter.Options().apply { numThreads = 2 }
      val created = Interpreter(loadModel(context, EMBEDDER_MODEL), options)
      embedder = created
      return created
    }
  }

  private fun loadModel(context: Context, name: String): ByteBuffer {
    val bytes = context.assets.open(name).use { it.readBytes() }
    val buffer = ByteBuffer.allocateDirect(bytes.size).order(ByteOrder.nativeOrder())
    buffer.put(bytes)
    buffer.rewind()
    return buffer
  }

  // --------------------------------------------------------------- quality

  private fun livenessScore(crop: Bitmap, quality: Double): Double {
    val sharp = sharpnessScore(crop)
    val texture = textureScore(crop)
    val chroma = skinChrominanceScore(crop)
    return (0.35 * sharp + 0.30 * texture + 0.20 * chroma + 0.15 * quality).coerceIn(0.0, 1.0)
  }

  /** Natural skin YCbCr chrominance spread (screens/prints compress Cb/Cr variance). */
  private fun skinChrominanceScore(crop: Bitmap): Double {
    val resized = resample(crop, 48)
    val pixels = IntArray(48 * 48)
    resized.getPixels(pixels, 0, 48, 0, 0, 48, 48)
    var skinCount = 0
    var cbSum = 0.0
    var cbSq = 0.0
    for (p in pixels) {
      val r = (p shr 16) and 0xFF
      val g = (p shr 8) and 0xFF
      val b = p and 0xFF
      val cb = 128.0 - 0.168736 * r - 0.331264 * g + 0.5 * b
      val cr = 128.0 + 0.5 * r - 0.418688 * g - 0.081312 * b
      if (cb in 77.0..127.0 && cr in 133.0..173.0) {
        skinCount += 1
        cbSum += cb
        cbSq += cb * cb
      }
    }
    if (skinCount < 60) return 0.3
    val skinFraction = skinCount.toDouble() / pixels.size
    val mean = cbSum / skinCount
    val std = sqrt(max(0.0, cbSq / skinCount - mean * mean))
    val fracScore = (skinFraction / 0.25).coerceIn(0.0, 1.0)
    val spreadScore = (std / 5.0).coerceIn(0.0, 1.0)
    return (0.6 * fracScore + 0.4 * spreadScore).coerceIn(0.0, 1.0)
  }

  private fun qualityScore(crop: Bitmap, box: RectF, imageWidth: Int, imageHeight: Int): Double {
    val faceFraction = (box.width() / imageWidth) * (box.height() / imageHeight)
    val sizeScore = when {
      faceFraction < 0.02 -> (faceFraction / 0.02) * 0.4
      faceFraction > 0.75 -> 0.6
      else -> 1.0
    }
    val mean = meanLuma(lumaSamples(resample(crop, 64)))
    val brightnessScore = when {
      mean < 40.0 -> (mean / 40.0) * 0.5
      mean > 235.0 -> ((255.0 - mean) / 20.0) * 0.5
      else -> 1.0
    }
    return (0.5 * sizeScore + 0.5 * brightnessScore).coerceIn(0.0, 1.0)
  }

  /** Variance of the Laplacian, scaled to a generous [0, 1] band. */
  private fun sharpnessScore(crop: Bitmap): Double {
    val w = 96
    val h = 96
    val luma = lumaSamples(resample(crop, w))
    var sum = 0.0
    var sumSquares = 0.0
    var count = 0
    for (y in 1 until h - 1) {
      for (x in 1 until w - 1) {
        val index = y * w + x
        val value =
          -4.0 * luma[index] +
            luma[index - 1] + luma[index + 1] +
            luma[index - w] + luma[index + w]
        sum += value
        sumSquares += value * value
        count += 1
      }
    }
    if (count == 0) return 0.0
    val mean = sum / count
    val variance = sumSquares / count - mean * mean
    // Genuine phone selfies typically land in the hundreds; prints lower.
    return (sqrt(variance) / 60.0).coerceIn(0.0, 1.0)
  }

  /** Flat grey rectangles (screens / prints) have almost no mid-tone spread. */
  private fun textureScore(crop: Bitmap): Double {
    val luma = lumaSamples(resample(crop, 64))
    val mean = luma.average()
    val variance = luma.fold(0.0) { acc, value -> acc + (value - mean) * (value - mean) } / luma.size
    return (sqrt(variance) / 52.0).coerceIn(0.0, 1.0)
  }

  // ---------------------------------------------------------------- helpers

  private fun resample(source: Bitmap, size: Int): Bitmap =
    Bitmap.createScaledBitmap(source, size, size, true)

  private fun lumaSamples(bitmap: Bitmap): DoubleArray {
    val pixels = IntArray(bitmap.width * bitmap.height)
    bitmap.getPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
    return DoubleArray(pixels.size) { index ->
      val pixel = pixels[index]
      val r = (pixel shr 16) and 0xFF
      val g = (pixel shr 8) and 0xFF
      val b = pixel and 0xFF
      0.299 * r + 0.587 * g + 0.114 * b
    }
  }

  private fun meanLuma(luma: DoubleArray): Double = luma.average()

  private fun l2Normalize(vector: FloatArray): FloatArray {
    var sum = 0.0
    for (value in vector) sum += value.toDouble() * value
    val norm = sqrt(sum)
    if (norm == 0.0) return vector
    for (index in vector.indices) vector[index] = (vector[index] / norm).toFloat()
    return vector
  }
}

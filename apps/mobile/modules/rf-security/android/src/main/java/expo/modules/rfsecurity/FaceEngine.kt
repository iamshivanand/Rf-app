package expo.modules.rfsecurity

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.facedetector.FaceDetector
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
  const val LIVENESS_VERSION = "heuristic-v1"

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
  )

  fun analyse(context: Context, jpegBytes: ByteArray): Result {
    val bitmap = BitmapFactory.decodeByteArray(jpegBytes, 0, jpegBytes.size)
      ?: throw FaceAnalysisException("The captured image could not be decoded.")
    try {
      val box = detectFace(context, bitmap)
        ?: throw FaceAnalysisException(
          "No face detected. Center your face in the oval with good lighting and try again.",
        )

      val crop = alignCrop(bitmap, box)
      val embedding = embed(context, crop)
      val quality = qualityScore(crop, box, bitmap.width, bitmap.height)
      val liveness = livenessScore(crop, quality)

      return Result(embedding, liveness, quality, box)
    } finally {
      bitmap.recycle()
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

  private fun detectFace(context: Context, bitmap: Bitmap): RectF? {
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
    return clamped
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
    return (0.45 * sharp + 0.35 * texture + 0.20 * quality).coerceIn(0.0, 1.0)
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

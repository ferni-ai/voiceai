package ai.ferni.nativeapp.platform

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import java.io.ByteArrayOutputStream
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Scales a user-picked visual frame strictly in memory to `<= 1024 px` JPEG (`<= 325 KB`)
 * so no ephemeral "Show Ferni" frame is ever written to app storage or Photos.
 */
object EphemeralVisionEncoder {
    private const val MAX_DIMENSION_PX = 1024
    private const val MAX_JPEG_BYTES = 325_000

    fun encodeFromUri(context: Context, uri: Uri): ByteArray? {
        val resolver = context.contentResolver
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        val rawWidth = bounds.outWidth
        val rawHeight = bounds.outHeight
        if (rawWidth <= 0 || rawHeight <= 0) return null

        var sample = 1
        while ((rawWidth / sample) > MAX_DIMENSION_PX * 2 || (rawHeight / sample) > MAX_DIMENSION_PX * 2) {
            sample *= 2
        }

        val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sample }
        val decoded = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, decodeOpts) }
            ?: return null

        val scaled = try {
            val longest = max(decoded.width, decoded.height)
            if (longest > MAX_DIMENSION_PX) {
                val factor = MAX_DIMENSION_PX.toFloat() / longest.toFloat()
                val targetW = max(1, (decoded.width * factor).roundToInt())
                val targetH = max(1, (decoded.height * factor).roundToInt())
                Bitmap.createScaledBitmap(decoded, targetW, targetH, true).also {
                    if (it !== decoded) decoded.recycle()
                }
            } else {
                decoded
            }
        } catch (t: Throwable) {
            if (!decoded.isRecycled) decoded.recycle()
            throw t
        }

        return try {
            compressUnderCap(scaled, 65) ?: compressUnderCap(scaled, 42)
        } finally {
            if (!scaled.isRecycled) scaled.recycle()
        }
    }

    private fun compressUnderCap(bitmap: Bitmap, quality: Int): ByteArray? {
        val out = ByteArrayOutputStream()
        if (!bitmap.compress(Bitmap.CompressFormat.JPEG, quality, out)) return null
        val bytes = out.toByteArray()
        return if (bytes.size <= MAX_JPEG_BYTES) bytes else null
    }
}

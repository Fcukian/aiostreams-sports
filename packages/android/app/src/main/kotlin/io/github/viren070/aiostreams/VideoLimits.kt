package io.github.viren070.aiostreams

import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.os.Build

private const val HEVC = "video/hevc"
private val SIZES = listOf(3840 to 2160, 2560 to 1440, 1920 to 1080)

/**
 * The tallest HEVC video, as nearly all 4K is, that the device's own decoders take. Null where they
 * don't say, so nothing is held back on a guess: Android's software decoders claim 4K on any device.
 */
fun maxVideoHeight(): Int? = runCatching {
    val decoders = MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos
        .filter { !it.isEncoder && it.inHardware() && it.supportedTypes.any { type -> type.equals(HEVC, true) } }
        .mapNotNull { it.getCapabilitiesForType(HEVC).videoCapabilities }
    SIZES.firstOrNull { (width, height) -> decoders.any { it.isSizeSupported(width, height) } }?.second
}.getOrNull()

private fun MediaCodecInfo.inHardware(): Boolean {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) return isHardwareAccelerated
    val codec = this.name.lowercase()
    return !codec.startsWith("omx.google.") && !codec.startsWith("c2.android.") && ".sw." !in codec
}

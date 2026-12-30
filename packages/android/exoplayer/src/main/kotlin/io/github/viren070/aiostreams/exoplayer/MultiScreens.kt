package io.github.viren070.aiostreams.exoplayer

import android.content.Context
import android.graphics.Color
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.widget.FrameLayout
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.FileTypes
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.extractor.DefaultExtractorsFactory
import io.github.viren070.aiostreams.exoplayer.audio.AudioOutput
import io.github.viren070.aiostreams.logs.AppLog
import io.github.viren070.aiostreams.playback.PlayerSettings
import io.github.viren070.aiostreams.playback.Screen
import java.util.concurrent.Executors
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * Several live channels at once, beneath the page where it leaves room for each,
 * apart from the app's one player. Only the main one is heard. The page says
 * what to show each time, and what stays the same plays on.
 */
@OptIn(UnstableApi::class)
class MultiScreens(private val context: Context, private val send: (JsonObject) -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private val loader = Executors.newSingleThreadExecutor { Thread(it, "multi-loader") }
    private val playing = LinkedHashMap<String, Playing>()

    /** Where their pictures go. */
    val stage = FrameLayout(context)
    val active get() = playing.isNotEmpty()

    fun show(screens: List<Screen>) {
        // Those left go first, as a provider and a decoder allow only so many.
        val kept = screens.associateBy { it.id }
        playing.values.filter { kept[it.id]?.token != it.token }.forEach(::close)
        stage.setBackgroundColor(if (screens.isEmpty()) Color.TRANSPARENT else Color.BLACK)
        for (screen in screens) {
            val one = playing.getOrPut(screen.id) { Playing(screen).also { it.open(screen) } }
            one.place(screen)
        }
        main.removeCallbacks(count)
        if (active) main.postDelayed(count, COUNT_MS)
    }

    fun setPaused(paused: Boolean) = playing.values.forEach { it.player.playWhenReady = !paused }

    fun release() {
        show(emptyList())
        loader.shutdown()
    }

    private fun close(one: Playing) {
        playing.remove(one.id)
        one.closed = true
        one.player.release()
        stage.removeView(one.view)
    }

    /** Frames each showed and dropped since the last count, which say whether the device keeps up. */
    private val count = object : Runnable {
        override fun run() {
            playing.values.forEach { it.count() }
            main.postDelayed(this, COUNT_MS)
        }
    }

    private inner class Playing(screen: Screen) : Player.Listener {
        val id = screen.id
        val token = screen.token
        val view = Stage(context) { _, _, _ -> }
        var closed = false
        private var shown = 0
        private var dropped = 0
        private val http = DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setDefaultRequestProperties(screen.headers)
        private val audio = AudioOutput()
        val player = ExoPlayer.Builder(
            context,
            Renderers(context, audio),
            DefaultMediaSourceFactory(DefaultDataSource.Factory(context, http), DefaultExtractorsFactory())
                .setLoadErrorHandlingPolicy(LoadErrorPolicy().apply { live = true }),
        )
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), false)
            // Three of these are held in memory at once.
            .setLoadControl(
                DefaultLoadControl.Builder()
                    .setBufferDurationsMs(8_000, 20_000, 1_000, 2_500)
                    .setTargetBufferBytes(BUFFER_BYTES)
                    .setPrioritizeTimeOverSizeThresholds(false)
                    .build(),
            )
            .build()

        init {
            // Decoded, and in stereo: an output passes through or plays surround for one sound alone.
            audio.setSettings(PlayerSettings(audioChannels = "stereo"))
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                .build()
            player.addListener(this)
            stage.addView(view)
            player.setVideoSurfaceView(view.video)
        }

        fun open(screen: Screen) {
            val uri = Uri.parse(screen.url)
            val unknown = Util.inferContentType(uri) == C.CONTENT_TYPE_OTHER &&
                FileTypes.inferFileTypeFromUri(uri) == FileTypes.UNKNOWN
            if (!unknown) return prepare(screen, null)
            loader.execute {
                val type = ManifestType.of(http.createDataSource(), screen.url)
                main.post { if (!closed) prepare(screen, type) }
            }
        }

        private fun prepare(screen: Screen, mimeType: String?) {
            player.setMediaItem(MediaItem.Builder().setUri(screen.url).setMimeType(mimeType).build())
            player.playWhenReady = true
            player.prepare()
        }

        fun place(screen: Screen) {
            player.volume = if (screen.main) 1f else 0f
            val params = FrameLayout.LayoutParams(screen.width, screen.height)
            params.leftMargin = screen.x
            params.topMargin = screen.y
            view.layoutParams = params
        }

        fun count() {
            val counters = player.videoDecoderCounters ?: return
            counters.ensureUpdated()
            val (nowShown, nowDropped) = counters.renderedOutputBufferCount to counters.droppedBufferCount
            tell("frames") {
                put("shown", (nowShown - shown).coerceAtLeast(0))
                put("dropped", (nowDropped - dropped).coerceAtLeast(0))
            }
            shown = nowShown
            dropped = nowDropped
        }

        override fun onVideoSizeChanged(videoSize: VideoSize) {
            view.videoSize = videoSize
        }

        override fun onRenderedFirstFrame() = tell("playing") {
            player.videoFormat?.let { put("height", it.height) }
        }

        override fun onPlaybackStateChanged(state: Int) {
            when (state) {
                Player.STATE_BUFFERING -> tell("waiting")
                Player.STATE_READY -> tell("ready")
                Player.STATE_ENDED -> tell("ended")
            }
        }

        override fun onPlayerError(error: PlaybackException) {
            val link = Failures.isLink(error)
            val why = if (link) Failures.linkFailure(error).second else Failures.unplayable(error)
            AppLog.w(TAG, "a screen of ${playing.size} failed: $why")
            tell("failed") {
                put("link", link)
                put("error", why)
            }
        }

        private fun tell(event: String, more: JsonObjectBuilder.() -> Unit = {}) {
            if (closed) return
            send(buildJsonObject {
                put("type", "multiview")
                put("id", id)
                put("token", token)
                put("event", event)
                more()
            })
        }
    }

    private companion object {
        const val TAG = "multiview"
        const val COUNT_MS = 5_000L
        const val BUFFER_BYTES = 24 shl 20
    }
}

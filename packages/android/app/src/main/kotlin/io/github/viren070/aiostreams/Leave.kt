package io.github.viren070.aiostreams

import android.os.Handler
import android.os.Looper

/**
 * Closes the app once a viewer has left it for another or for the home screen. A screensaver, a TV
 * going to sleep and what the app opened itself are not leaving.
 */
class Leave(private val close: () -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private val closing = Runnable { close() }
    private var left = false
    private var opened = false

    /** The app is opening something over itself. */
    fun opening() {
        opened = true
    }

    fun leaving() {
        left = !opened
    }

    fun hidden() {
        if (left) gone()
    }

    /** Off the screen for good, but for the time the page needs to save where it had got to. */
    fun gone() {
        main.removeCallbacks(closing)
        main.postDelayed(closing, SAVE_MS)
    }

    fun back() {
        main.removeCallbacks(closing)
        left = false
        opened = false
    }

    private companion object {
        const val SAVE_MS = 1500L
    }
}

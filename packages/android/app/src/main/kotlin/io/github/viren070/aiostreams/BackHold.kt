package io.github.viren070.aiostreams

import android.os.Handler
import android.os.Looper

/**
 * Tells a remote's Back held down from one pressed. Older Androids show the key itself; newer ones
 * only say when a Back starts and how it ends.
 */
class BackHold(private val held: () -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private var waiting = false
    private var took = false
    private val timer = Runnable {
        waiting = false
        took = true
        held()
    }

    fun down() {
        if (waiting) return
        took = false
        waiting = true
        main.postDelayed(timer, HOLD_MS)
    }

    /** Whether the hold has already done something, so letting go is no press. */
    fun up(): Boolean {
        main.removeCallbacks(timer)
        waiting = false
        return took.also { took = false }
    }

    private companion object {
        const val HOLD_MS = 500L
    }
}

package io.github.viren070.aiostreams

import io.github.viren070.aiostreams.logs.AppLog
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/** A YouTube video's stream for a trailer, asked as the desktop app's `core/src/youtube.rs` asks. */
class YouTube(private val send: (JsonObject) -> Unit) {
    private val worker = Executors.newSingleThreadExecutor { Thread(it, "youtube") }
    private val asks = Executors.newFixedThreadPool(3) { Thread(it, "youtube-ask") }
    private val client = OkHttpClient()
    // Followed, a redirect could carry an account's token to another site.
    private val asking = client.newBuilder()
        .followRedirects(false)
        .followSslRedirects(false)
        .callTimeout(20, TimeUnit.SECONDS)
        .build()

    private class Client(
        val name: String,
        val id: String,
        val version: String,
        val userAgent: String,
        val key: String?,
        val fields: Map<String, String>,
        val hls: Boolean,
    )

    private class Stream(val url: String, val originalLanguage: String?)

    /** `skip` tries that many ways of asking last, as their streams didn't play. */
    fun resolve(request: String, videoId: String, skip: Int) = worker.execute {
        val stream = if (VIDEO_ID.matches(videoId)) {
            val first = skip.coerceIn(0, CLIENTS.size)
            (CLIENTS.drop(first) + CLIENTS.take(first)).firstNotNullOfOrNull { runCatching { ask(it, videoId) }.onFailure { e -> AppLog.w(TAG, it.name, e) }.getOrNull() }
        } else {
            null
        }
        send(buildJsonObject {
            put("type", "youtube-resolved")
            put("request", request)
            put("url", stream?.url)
            stream?.originalLanguage?.let { put("originalLanguage", it) }
        })
    }

    /** A question the page has for YouTube, which answers no other site's pages. */
    class Ask(
        val path: String,
        /** JSON to post; without it the path is read. */
        val body: String?,
        val token: String?,
        /** Answers with only the text from each place this is in, as scripts run to megabytes. */
        val find: String?,
        /** Asked of YouTube Music's catalogue, which turns the TV sign-in's token down. */
        val music: Boolean = false,
    ) {
        val origin get() = if (music) "https://music.youtube.com" else "https://www.youtube.com"

        /** Null for anything but the parts of youtube.com the page may ask. */
        val url: String?
            get() = path.takeIf { p -> ASKED.any(p::startsWith) && ".." !in p && p.none { it in "\\@\r\n" } }
                ?.let { "$origin$it" }
    }

    fun ask(request: String, ask: Ask) = asks.execute {
        val (status, body) = runCatching { answer(ask) }
            .onFailure { AppLog.w(TAG, "ask", it) }
            .getOrDefault(0 to "")
        send(buildJsonObject {
            put("type", "youtube-answer")
            put("request", request)
            put("status", status)
            put("body", body)
        })
    }

    private fun answer(ask: Ask): Pair<Int, String> {
        val url = ask.url ?: return 0 to ""
        val request = Request.Builder().url(url)
            .header("User-Agent", if (ask.music) WEB_AGENT else TV_AGENT)
            .header("Referer", ask.origin + if (ask.music) "/" else "/tv")
            .header("Accept-Language", "en-US")
            // Without it Europe is sent to a consent page.
            .header("Cookie", "SOCS=CAI")
            .apply {
                ask.body?.let {
                    post(it.toRequestBody("application/json".toMediaType()))
                    header("Origin", ask.origin)
                }
                // Of what is read, only the history needs to know whose it is.
                ask.token?.takeIf { !ask.music && (ask.body != null || ask.path.startsWith("/api/stats/")) }
                    ?.let { header("Authorization", "Bearer $it") }
            }
            .build()
        return asking.newCall(request).execute().use { response ->
            val text = response.body.string()
            response.code to (ask.find?.let { found(text, it) } ?: text)
        }
    }

    private fun found(text: String, find: String): String =
        generateSequence(text.indexOf(find)) { text.indexOf(find, it + find.length) }
            .takeWhile { it >= 0 }
            .take(8)
            .joinToString("\n") { text.substring(it, minOf(text.length, it + AROUND)) }

    fun release() {
        worker.shutdownNow()
        asks.shutdownNow()
    }

    private fun ask(client: Client, videoId: String): Stream? {
        var visitor: String? = null
        repeat(2) {
            val answer = player(client, videoId, visitor)
            val ok = answer["playabilityStatus"]?.jsonObject?.get("status")?.jsonPrimitive?.contentOrNull == "OK"
            val streaming = answer["streamingData"]?.jsonObject
            if (ok && streaming != null) {
                val url = if (client.hls) {
                    streaming["hlsManifestUrl"]?.jsonPrimitive?.contentOrNull
                } else {
                    (streaming["formats"] as? JsonArray)?.firstNotNullOfOrNull {
                        it.jsonObject["url"]?.jsonPrimitive?.contentOrNull
                    }
                }
                return url?.let { Stream(it, originalLanguage(streaming)) }
            }
            visitor = answer["responseContext"]?.jsonObject?.get("visitorData")?.jsonPrimitive?.contentOrNull ?: return null
        }
        return null
    }

    /** The original audio's language, which a manifest with dubs doesn't mark. */
    private fun originalLanguage(streaming: JsonObject): String? {
        val tracks = (streaming["adaptiveFormats"] as? JsonArray).orEmpty()
            .mapNotNull { (it as? JsonObject)?.get("audioTrack") as? JsonObject }
        // The default can be a dub, where YouTube takes the viewer to want one.
        val track = tracks.find { it["displayName"]?.jsonPrimitive?.contentOrNull?.contains("original", ignoreCase = true) == true }
            ?: tracks.find { it["audioIsDefault"]?.jsonPrimitive?.booleanOrNull == true }
        // Such as `en-US.4`.
        return track?.get("id")?.jsonPrimitive?.contentOrNull?.substringBefore('.')
    }

    private fun player(client: Client, videoId: String, visitor: String?): JsonObject {
        val body = buildJsonObject {
            put("videoId", videoId)
            putJsonObject("context") {
                putJsonObject("client") {
                    put("clientName", client.name)
                    put("clientVersion", client.version)
                    put("hl", "en")
                    put("gl", "US")
                    visitor?.let { put("visitorData", it) }
                    for ((name, value) in client.fields) put(name, value)
                }
            }
            put("contentCheckOk", true)
            put("racyCheckOk", true)
        }
        val url = "https://www.youtube.com/youtubei/v1/player?" +
            (client.key?.let { "key=$it&" } ?: "") + "prettyPrint=false"
        val request = Request.Builder().url(url)
            .post(body.toString().toRequestBody("application/json".toMediaType()))
            .header("User-Agent", client.userAgent)
            .header("Origin", "https://www.youtube.com")
            .header("Referer", "https://www.youtube.com/")
            .header("X-YouTube-Client-Name", client.id)
            .header("X-YouTube-Client-Version", client.version)
            .apply { visitor?.let { header("X-Goog-Visitor-Id", it) } }
            .build()
        return this.client.newCall(request).execute().use { response ->
            check(response.isSuccessful) { "HTTP ${response.code}" }
            Json.parseToJsonElement(response.body.string()).jsonObject
        }
    }

    private companion object {
        const val TAG = "youtube"

        /** What YouTube's app for TVs calls itself, whose sign-in with a code this is. */
        const val TV_AGENT =
            "Mozilla/5.0 (ChromiumStylePlatform) Cobalt/25.lts.30.1034943-gold (unlike Gecko), Unknown_TV_Unknown_0/Unknown (Unknown, Unknown)"
        const val WEB_AGENT =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0"
        val ASKED = listOf("/tv", "/s/", "/o/oauth2/", "/youtubei/v1/", "/api/stats/", "/complete/search?")

        /** How much is kept around each `find`. */
        const val AROUND = 400
        val VIDEO_ID = Regex("[A-Za-z0-9_-]{11}")

        val CLIENTS = listOf(
            Client(
                name = "VISIONOS",
                id = "101",
                version = "1.02",
                userAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
                key = null,
                fields = mapOf(
                    "deviceMake" to "Apple",
                    "deviceModel" to "RealityDevice17,1",
                    "osName" to "visionOS",
                    "osVersion" to "26.5.23O471",
                ),
                hls = true,
            ),
            Client(
                name = "ANDROID",
                id = "3",
                version = "20.10.41",
                userAgent = "com.google.android.youtube/20.10.41 (Linux; U; Android 11) gzip",
                key = "AIzaSyA8eiZmM1FaDVjRy-df2KTyQ_vz_yYM39w",
                fields = mapOf(
                    "deviceMake" to "Google",
                    "deviceModel" to "Pixel 5",
                    "osName" to "Android",
                    "osVersion" to "11",
                    "androidSdkVersion" to "30",
                    "platform" to "MOBILE",
                ),
                hls = false,
            ),
        )
    }
}

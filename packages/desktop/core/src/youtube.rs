//! A YouTube video's stream, asked of its player API as YouTube's apps ask. The
//! links only play from the address that asked, so the app resolves them itself.

use std::time::Duration;

use serde_json::{Map, Value, json};

struct Client {
    name: &'static str,
    id: &'static str,
    version: &'static str,
    user_agent: &'static str,
    key: Option<&'static str>,
    fields: &'static [(&'static str, &'static str)],
    /// An HLS playlist of every size, where the muxed formats stop at 360p.
    hls: bool,
}

const CLIENTS: &[Client] = &[
    Client {
        name: "VISIONOS",
        id: "101",
        version: "1.02",
        user_agent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
        key: None,
        fields: &[
            ("deviceMake", "Apple"),
            ("deviceModel", "RealityDevice17,1"),
            ("osName", "visionOS"),
            ("osVersion", "26.5.23O471"),
        ],
        hls: true,
    },
    Client {
        name: "ANDROID",
        id: "3",
        version: "20.10.41",
        user_agent: "com.google.android.youtube/20.10.41 (Linux; U; Android 11) gzip",
        key: Some("AIzaSyA8eiZmM1FaDVjRy-df2KTyQ_vz_yYM39w"),
        fields: &[
            ("deviceMake", "Google"),
            ("deviceModel", "Pixel 5"),
            ("osName", "Android"),
            ("osVersion", "11"),
            ("androidSdkVersion", "30"),
            ("platform", "MOBILE"),
        ],
        hls: false,
    },
];

/// What YouTube's app for TVs calls itself, whose sign-in with a code this is.
const TV_AGENT: &str = "Mozilla/5.0 (ChromiumStylePlatform) Cobalt/25.lts.30.1034943-gold (unlike Gecko), Unknown_TV_Unknown_0/Unknown (Unknown, Unknown)";

const WEB_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0";

/// The only parts of youtube.com the page may ask.
const ASKED: &[&str] = &[
    "/tv",
    "/s/",
    "/o/oauth2/",
    "/youtubei/v1/",
    "/api/stats/",
    "/complete/search?",
];
/// How much is kept around each `find`.
const AROUND: usize = 400;

/// A question the page has for YouTube, which answers no other site's pages.
#[derive(Debug, Clone, serde::Deserialize)]
pub struct Ask {
    path: String,
    /// JSON to post; without it the path is read.
    body: Option<String>,
    token: Option<String>,
    /// Asked of YouTube Music's catalogue, which turns the TV sign-in's token down.
    #[serde(default)]
    music: bool,
    /// Answers with only the text from each place this is in, as scripts run to megabytes.
    find: Option<String>,
}

impl Ask {
    fn origin(&self) -> &'static str {
        if self.music {
            "https://music.youtube.com"
        } else {
            "https://www.youtube.com"
        }
    }

    fn url(&self) -> Option<String> {
        let plain = !self.path.contains("..") && !self.path.contains(['\\', '@', '\r', '\n']);
        (plain && ASKED.iter().any(|p| self.path.starts_with(p)))
            .then(|| format!("{}{}", self.origin(), self.path))
    }

    pub fn answer(&self) -> Result<(u16, String), String> {
        let url = self.url().ok_or("not asked of YouTube")?;
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(20)))
            .http_status_as_error(false)
            .max_redirects(0)
            .build()
            .into();
        let mut response = match &self.body {
            Some(body) => {
                let mut request = agent
                    .post(&url)
                    .header("Content-Type", "application/json")
                    .header("User-Agent", if self.music { WEB_AGENT } else { TV_AGENT })
                    .header("Origin", self.origin())
                    .header(
                        "Referer",
                        format!("{}{}", self.origin(), if self.music { "/" } else { "/tv" }),
                    )
                    .header("Cookie", "SOCS=CAI");
                if let Some(token) = self.token.as_ref().filter(|_| !self.music) {
                    request = request.header("Authorization", format!("Bearer {token}"));
                }
                request.send(body.as_str())
            }
            None => {
                let mut request = agent
                    .get(&url)
                    .header("User-Agent", TV_AGENT)
                    .header("Referer", "https://www.youtube.com/tv")
                    .header("Accept-Language", "en-US")
                    // Without it Europe is sent to a consent page.
                    .header("Cookie", "SOCS=CAI");
                // Of what is read, only the history needs to know whose it is.
                if let Some(token) = self
                    .token
                    .as_ref()
                    .filter(|_| !self.music && self.path.starts_with("/api/stats/"))
                {
                    request = request.header("Authorization", format!("Bearer {token}"));
                }
                request.call()
            }
        }
        .map_err(|e| e.to_string())?;
        let status = response.status().as_u16();
        let text = response
            .body_mut()
            .with_config()
            .limit(32 * 1024 * 1024)
            .read_to_string()
            .map_err(|e| e.to_string())?;
        Ok((
            status,
            match &self.find {
                Some(find) => found(&text, find),
                None => text,
            },
        ))
    }
}

fn found(text: &str, find: &str) -> String {
    text.match_indices(find)
        .take(8)
        .map(|(at, _)| text[at..].chars().take(AROUND).collect::<String>())
        .collect::<Vec<_>>()
        .join("\n")
}

pub struct Stream {
    pub url: String,
    pub original_language: Option<String>,
    /// What mpv plays for `url`, which FFmpeg would open every variant of before playing.
    pub playable: Option<String>,
}

/// `height` is the screen's, for a picture taller than every device decodes.
pub fn resolve(video_id: &str, height: Option<u32>) -> Option<Stream> {
    let valid = video_id.len() == 11
        && video_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    if !valid {
        return None;
    }
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(10)))
        .build()
        .into();
    CLIENTS
        .iter()
        .find_map(|client| match ask(&agent, client, video_id, height) {
            Ok(url) => url,
            Err(e) => {
                log::warn!("youtube {}: {e}", client.name);
                None
            }
        })
}

fn ask(
    agent: &ureq::Agent,
    client: &Client,
    video_id: &str,
    height: Option<u32>,
) -> Result<Option<Stream>, String> {
    let mut visitor: Option<String> = None;
    for _ in 0..2 {
        let answer = player(agent, client, video_id, visitor.as_deref())?;
        if answer["playabilityStatus"]["status"] == "OK" {
            let streaming = &answer["streamingData"];
            let url = if client.hls {
                streaming["hlsManifestUrl"].as_str()
            } else {
                streaming["formats"]
                    .as_array()
                    .and_then(|formats| formats.iter().find_map(|f| f["url"].as_str()))
            };
            let original = original_audio(streaming);
            return Ok(url.map(|url| Stream {
                url: url.to_string(),
                original_language: original
                    .and_then(|id| id.split('.').next())
                    .map(String::from),
                playable: client
                    .hls
                    .then(|| playable(agent, url, original, height))
                    .flatten(),
            }));
        }
        // Without a visitor id YouTube refuses, but hands one out for the next ask.
        match answer["responseContext"]["visitorData"].as_str() {
            Some(id) => visitor = Some(id.to_string()),
            None => return Ok(None),
        }
    }
    Ok(None)
}

/// The original audio's id, such as `en-US.4`, which a manifest with dubs doesn't mark.
fn original_audio(streaming: &Value) -> Option<&str> {
    let formats = streaming["adaptiveFormats"].as_array()?;
    let track = |fits: fn(&Value) -> bool| {
        formats
            .iter()
            .map(|format| &format["audioTrack"])
            .find(|track| fits(track))
    };
    // The default can be a dub, where YouTube takes the viewer to want one.
    track(|t| {
        t["displayName"]
            .as_str()
            .is_some_and(|name| name.to_lowercase().contains("original"))
    })
    .or_else(|| track(|t| t["audioIsDefault"] == true))?["id"]
        .as_str()
}

fn playable(
    agent: &ureq::Agent,
    url: &str,
    original: Option<&str>,
    height: Option<u32>,
) -> Option<String> {
    let master = agent
        .get(url)
        .call()
        .and_then(|mut response| response.body_mut().read_to_string())
        .inspect_err(|e| log::warn!("youtube playlist: {e}"))
        .ok()?;
    one_variant(&master, original, height)
}

type Attributes<'a> = Vec<(&'a str, &'a str)>;

fn attributes(mut list: &str) -> Attributes<'_> {
    let mut all = Vec::new();
    while let Some((name, rest)) = list.split_once('=') {
        let (value, rest) = match rest.strip_prefix('"') {
            Some(quoted) => quoted.split_once('"').unwrap_or((quoted, "")),
            None => rest.split_once(',').unwrap_or((rest, "")),
        };
        all.push((name, value));
        list = rest.strip_prefix(',').unwrap_or(rest);
    }
    all
}

fn get<'a>(attributes: &Attributes<'a>, name: &str) -> Option<&'a str> {
    attributes.iter().find(|(n, _)| *n == name).map(|(_, v)| *v)
}

fn edl_value(value: &str) -> String {
    format!("%{}%{value}", value.len())
}

/// The largest H.264 variant of `master` with its group's audio as an EDL, each
/// audio opened only once mpv picks it by language.
/// How tall H.264 goes there, which every device decodes.
const H264_MOST: u32 = 1080;

fn one_variant(master: &str, original: Option<&str>, screen: Option<u32>) -> Option<String> {
    let mut audio = Vec::new();
    let mut best: Option<((u32, u64), Attributes, &str)> = None;
    let mut lines = master.lines();
    while let Some(line) = lines.next() {
        if let Some(list) = line.strip_prefix("#EXT-X-MEDIA:") {
            let media = attributes(list);
            if get(&media, "TYPE") == Some("AUDIO") {
                audio.push(media);
            }
        } else if let Some(list) = line.strip_prefix("#EXT-X-STREAM-INF:") {
            let variant = attributes(list);
            let uri = lines.next()?.trim();
            let height = get(&variant, "RESOLUTION")
                .and_then(|r| r.split_once('x')?.1.parse().ok())
                .unwrap_or(0);
            let bandwidth = get(&variant, "BANDWIDTH")
                .and_then(|b| b.parse().ok())
                .unwrap_or(0);
            let codecs = get(&variant, "CODECS").unwrap_or_default();
            // Past that it is VP9, and only worth it on a screen that shows it.
            let taller = codecs.starts_with("vp09")
                && height > H264_MOST
                && screen.is_some_and(|screen| height <= screen);
            if (codecs.starts_with("avc1") || taller)
                && best
                    .as_ref()
                    .is_none_or(|(size, ..)| (height, bandwidth) > *size)
            {
                best = Some(((height, bandwidth), variant, uri));
            }
        }
    }
    let (_, variant, uri) = best?;
    let Some(group) = get(&variant, "AUDIO") else {
        return Some(uri.to_string());
    };
    if !get(&variant, "CODECS")?.contains("mp4a") {
        return None;
    }
    let mut tracks: Vec<_> = audio
        .iter()
        .filter(|media| get(media, "GROUP-ID") == Some(group) && get(media, "URI").is_some())
        .collect();
    if let Some(original) = original {
        tracks.sort_by_key(|media| get(media, "YT-EXT-AUDIO-CONTENT-ID") != Some(original));
    }
    if tracks.is_empty() {
        return None;
    }
    // Otherwise each segment becomes a chapter titled with its URL.
    let mut edl = format!("edl://!no_chapters;{}", edl_value(uri));
    for media in tracks {
        edl.push_str(";!new_stream;!no_clip;!delay_open,media_type=audio,codec=aac");
        let meta: Vec<_> = [("lang", "LANGUAGE"), ("title", "NAME")]
            .into_iter()
            .filter_map(|(key, name)| Some(format!("{key}={}", edl_value(get(media, name)?))))
            .collect();
        if !meta.is_empty() {
            edl.push_str(&format!(";!track_meta,{}", meta.join(",")));
        }
        edl.push_str(&format!(";{}", edl_value(get(media, "URI")?)));
    }
    Some(edl)
}

fn player(
    agent: &ureq::Agent,
    client: &Client,
    video_id: &str,
    visitor: Option<&str>,
) -> Result<Value, String> {
    let mut fields = Map::new();
    fields.insert("clientName".into(), client.name.into());
    fields.insert("clientVersion".into(), client.version.into());
    fields.insert("hl".into(), "en".into());
    fields.insert("gl".into(), "US".into());
    if let Some(id) = visitor {
        fields.insert("visitorData".into(), id.into());
    }
    for (name, value) in client.fields {
        fields.insert((*name).into(), (*value).into());
    }
    let body = json!({
        "videoId": video_id,
        "context": { "client": fields },
        "contentCheckOk": true,
        "racyCheckOk": true,
    });
    let key = client.key.map(|k| format!("key={k}&")).unwrap_or_default();
    let mut request = agent
        .post(format!(
            "https://www.youtube.com/youtubei/v1/player?{key}prettyPrint=false"
        ))
        .header("Content-Type", "application/json")
        .header("User-Agent", client.user_agent)
        .header("Origin", "https://www.youtube.com")
        .header("Referer", "https://www.youtube.com/")
        .header("X-YouTube-Client-Name", client.id)
        .header("X-YouTube-Client-Version", client.version);
    if let Some(id) = visitor {
        request = request.header("X-Goog-Visitor-Id", id);
    }
    let mut response = request.send(body.to_string()).map_err(|e| e.to_string())?;
    let text = response
        .body_mut()
        .read_to_string()
        .map_err(|e| e.to_string())?;
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asks_only_youtube() {
        let url = |path: &str| {
            Ask {
                path: path.into(),
                body: None,
                token: None,
                music: false,
                find: None,
            }
            .url()
        };
        assert_eq!(url("/tv").as_deref(), Some("https://www.youtube.com/tv"));
        assert!(url("/youtubei/v1/browse?prettyPrint=false").is_some());
        assert!(url("/api/stats/playback?docid=1").is_some());
        assert!(url("/complete/search?q=cats").is_some());
        for path in ["/watch?v=1", "/tv@evil.com", "//evil.com/", "/s/../o", "tv"] {
            assert_eq!(url(path), None, "{path}");
        }
    }

    #[test]
    fn finds_the_original_audio_among_dubs() {
        let track = |id: &str, name: &str, default: bool| json!({ "audioTrack": { "id": id, "displayName": name, "audioIsDefault": default } });
        let formats = |tracks: Vec<Value>| json!({ "adaptiveFormats": tracks });
        let dubbed = formats(vec![
            json!({ "itag": 137 }),
            track("hi.10", "Hindi", true),
            track("en.4", "English original", false),
        ]);
        assert_eq!(original_audio(&dubbed), Some("en.4"));
        let unnamed = formats(vec![
            track("hi.10", "Hindi", false),
            track("en.4", "English", true),
        ]);
        assert_eq!(original_audio(&unnamed), Some("en.4"));
        assert_eq!(original_audio(&json!({})), None);
    }

    #[test]
    fn plays_as_tall_a_picture_as_the_screen_shows() {
        let master = [
            "#EXTM3U",
            r#"#EXT-X-MEDIA:URI="a.m3u8",TYPE=AUDIO,GROUP-ID="234",NAME="Default""#,
            r#"#EXT-X-STREAM-INF:BANDWIDTH=7200000,CODECS="avc1.64002A,mp4a.40.2",RESOLUTION=1920x1080,AUDIO="234""#,
            "h264-1080",
            r#"#EXT-X-STREAM-INF:BANDWIDTH=5500000,CODECS="vp09.00.41.08,mp4a.40.2",RESOLUTION=1920x1080,AUDIO="234""#,
            "vp9-1080",
            r#"#EXT-X-STREAM-INF:BANDWIDTH=14000000,CODECS="vp09.00.50.08,mp4a.40.2",RESOLUTION=2560x1440,AUDIO="234""#,
            "vp9-1440",
            r#"#EXT-X-STREAM-INF:BANDWIDTH=28000000,CODECS="vp09.00.51.08,mp4a.40.2",RESOLUTION=3840x2160,AUDIO="234""#,
            "vp9-2160",
        ]
        .join("\n");
        for (screen, plays) in [
            (None, "h264-1080"),
            (Some(1080), "h264-1080"),
            (Some(1440), "vp9-1440"),
            (Some(1600), "vp9-1440"),
            (Some(2160), "vp9-2160"),
        ] {
            let edl = one_variant(&master, None, screen).unwrap();
            assert!(edl.contains(plays), "{screen:?}: {edl}");
        }
    }

    #[test]
    fn keeps_only_what_is_looked_for() {
        assert_eq!(found("aa id:1 bb id:2", "id:"), "id:1 bb id:2\nid:2");
        assert_eq!(found("nothing", "id:"), "");
    }
}

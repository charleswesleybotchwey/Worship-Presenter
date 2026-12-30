//! Worship Presenter's built-in renderer. It draws a theme (the same JSON the screens
//! use) straight into pixels, without a browser window, so NDI gets exact transparency
//! (no green keying) and no hidden window is needed. Text is shaped properly (ɛ ɔ ŋ and
//! tone marks), with Noto Sans built in and system fonts for everything else.
//!
//! Supported: transparent/colour/picture backgrounds with dimming; boxes (fill, rounded
//! corners, outline); pictures (cover/contain); text fields with font, size, weight,
//! italic, colour, alignment, line height, capitals, shrink-to-fit, shadow and outline;
//! the alert band and live subtitles. Not drawn: video backgrounds, tickers, animations.

use cosmic_text::{Align, Attrs, Buffer, Color, Family, FontSystem, Metrics, Shaping, Style, SwashCache, Weight, Wrap};
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use tiny_skia::{FillRule, Paint, PathBuilder, Pixmap, PixmapPaint, Rect, Stroke, Transform};

/// What a slide shows.
#[derive(Debug, Clone)]
pub struct Content {
    pub primary: Vec<String>,
    pub second: Vec<String>,
    pub reference: Option<String>,
    pub title: Option<String>,
    pub copyright: Option<String>,
    pub section: Option<String>,
    pub clock: String,
    /// "Clear": the theme without its words.
    pub hide_text: bool,
    pub alert: Option<String>,
    pub subtitle: Option<String>,
    /// The operator's quick change for this item: 1.0 = the theme's size.
    pub text_scale: f32,
    /// Moved down (+) or up (−), in % of the height.
    pub text_shift: f32,
    /// The item's first / last slide (for layers shown only there).
    pub first: bool,
    pub last: bool,
}

impl Default for Content {
    fn default() -> Self {
        Content {
            primary: vec![],
            second: vec![],
            reference: None,
            title: None,
            copyright: None,
            section: None,
            clock: String::new(),
            hide_text: false,
            alert: None,
            subtitle: None,
            text_scale: 1.0,
            text_shift: 0.0,
            first: true,
            last: true,
        }
    }
}

/// The church's brand kit (Settings → Brand kit): themes may refer to its colours as
/// "brand:N" (or "brand:N/AA" with opacity) and to its fonts as "brand"/"brand-heading".
#[derive(Debug, Clone, PartialEq)]
pub struct Brand {
    pub colors: [String; 4],
    pub font: String,
    pub heading: String,
}

impl Brand {
    pub fn from_settings(colors: Option<&str>, font: Option<&str>, heading: Option<&str>) -> Brand {
        let mut c = ["#1f4e9c".to_string(), "#f2b705".into(), "#ffffff".into(), "#0d1424".into()];
        if let Some(Ok(Value::Array(v))) = colors.map(serde_json::from_str::<Value>) {
            for (i, x) in v.iter().take(4).enumerate() {
                if let Some(h) = x.as_str().filter(|h| h.len() == 7 && h.starts_with('#')) {
                    c[i] = h.to_string();
                }
            }
        }
        let font = font.filter(|f| !f.is_empty()).unwrap_or("Noto Sans").to_string();
        let heading = heading.filter(|f| !f.is_empty()).map(str::to_string).unwrap_or_else(|| font.clone());
        Brand { colors: c, font, heading }
    }

    /// A number that changes when the brand changes (for caches).
    pub fn key(&self) -> u64 {
        use std::hash::{Hash, Hasher};
        let mut h = std::collections::hash_map::DefaultHasher::new();
        (&self.colors, &self.font, &self.heading).hash(&mut h);
        h.finish()
    }

    fn color(&self, v: &str) -> Option<String> {
        let rest = v.strip_prefix("brand:")?;
        let (n, alpha) = rest.split_once('/').map(|(n, a)| (n, Some(a))).unwrap_or((rest, None));
        let base = self.colors.get(n.parse::<usize>().ok()?.checked_sub(1)?)?.clone();
        Some(match alpha.filter(|a| a.len() == 2 && !a.eq_ignore_ascii_case("ff")) {
            Some(a) => format!("{base}{a}"),
            None => base,
        })
    }

    /// The theme with brand references replaced by the real colours and fonts.
    pub fn resolve(&self, t: &Value) -> Value {
        fn walk(b: &Brand, v: &Value, key: &str) -> Value {
            match v {
                Value::String(s) if key == "font" && s == "brand" => Value::String(b.font.clone()),
                Value::String(s) if key == "font" && s == "brand-heading" => Value::String(b.heading.clone()),
                Value::String(s) => b.color(s).map(Value::String).unwrap_or_else(|| v.clone()),
                Value::Array(a) => Value::Array(a.iter().map(|x| walk(b, x, "")).collect()),
                Value::Object(o) => Value::Object(o.iter().map(|(k, x)| (k.clone(), walk(b, x, k))).collect()),
                _ => v.clone(),
            }
        }
        walk(self, t, "")
    }
}

pub struct Renderer {
    fonts: FontSystem,
    cache: SwashCache,
    images: HashMap<PathBuf, Option<Pixmap>>,
}

/// The fonts that come with the app: every one has ɛ ɔ ŋ and the tone marks.
const BUILT_IN: [&[u8]; 19] = [
    include_bytes!("../fonts/NotoSans-Regular.ttf"),
    include_bytes!("../fonts/NotoSans-SemiBold.ttf"),
    include_bytes!("../fonts/NotoSans-Bold.ttf"),
    include_bytes!("../fonts/NotoSans-Italic.ttf"),
    include_bytes!("../fonts/Montserrat-Medium.ttf"),
    include_bytes!("../fonts/Montserrat-MediumItalic.ttf"),
    include_bytes!("../fonts/Montserrat-Bold.ttf"),
    include_bytes!("../fonts/Montserrat-ExtraBold.ttf"),
    include_bytes!("../fonts/EBGaramond-Medium.ttf"),
    include_bytes!("../fonts/EBGaramond-MediumItalic.ttf"),
    include_bytes!("../fonts/EBGaramond-Bold.ttf"),
    include_bytes!("../fonts/Anton-Regular.ttf"),
    include_bytes!("../fonts/GreatVibes-Regular.ttf"),
    include_bytes!("../fonts/FiraSansCondensed-Medium.ttf"),
    include_bytes!("../fonts/FiraSansCondensed-Bold.ttf"),
    include_bytes!("../fonts/FiraSansCondensed-ExtraBold.ttf"),
    include_bytes!("../fonts/NotoSerif-Regular.ttf"),
    include_bytes!("../fonts/NotoSerif-Italic.ttf"),
    include_bytes!("../fonts/NotoSerif-Bold.ttf"),
];

impl Default for Renderer {
    fn default() -> Self {
        Self::new()
    }
}

impl Renderer {
    /// Loads the computer's fonts once (about half a second) plus the built-in ones.
    pub fn new() -> Self {
        let mut fonts = FontSystem::new();
        for f in BUILT_IN {
            fonts.db_mut().load_font_data(f.to_vec());
        }
        Renderer { fonts, cache: SwashCache::new(), images: HashMap::new() }
    }

    /// Draws one frame. Returns BGRA with straight (not premultiplied) alpha.
    pub fn render(&mut self, theme: &Value, c: &Content, width: u32, height: u32, media_dir: &Path) -> Vec<u8> {
        let mut px = Pixmap::new(width, height).expect("frame size");
        let (w, h) = (width as f32, height as f32);
        let bg = &theme["background"];
        match bg["kind"].as_str().unwrap_or("color") {
            "transparent" => {}
            "gradient" => {
                let full = Rect::from_xywh(0.0, 0.0, w, h).unwrap();
                if let Some(sh) = gradient_shader(&bg["gradient"], full, 1.0) {
                    fill_rect_shader(&mut px, full, sh, 0.0);
                }
            }
            kind => {
                if let Some(col) = parse_color(bg["color"].as_str().unwrap_or("#000000")) {
                    px.fill(col);
                }
                // a drawn background ("art") keeps its own picture for this renderer
                if kind == "image" || kind == "art" {
                    if let Some(img) = self.image(bg["image"].as_str().unwrap_or(""), media_dir) {
                        draw_background(&mut px, &img, w, h, bg);
                        soften(&mut px, bg);
                    }
                    darken(&mut px, bg);
                }
            }
        }
        let empty = Vec::new();
        // a chorus, bridge… may look different from the verses
        let sec_style = section_style(theme, c);
        for l in theme["layers"].as_array().unwrap_or(&empty) {
            if l["hidden"].as_bool() == Some(true) {
                continue;
            }
            match l["onlyOn"].as_str() {
                Some("first") if !c.first => continue,
                Some("last") if !c.last => continue,
                _ => {}
            }
            let opacity = l["opacity"].as_f64().unwrap_or(1.0) as f32;
            // a tilted layer is drawn straight on a frame of its own, then turned about its middle
            let turn = l["turn"].as_f64().unwrap_or(0.0) as f32;
            let mut own = if turn != 0.0 { Pixmap::new(width, height) } else { None };
            let mut middle = None;
            let rect = |r: &Value| Rect::from_xywh(pc(r["x"].as_f64()) * w, pc(r["y"].as_f64()) * h, pc(r["w"].as_f64()) * w, pc(r["h"].as_f64()) * h);
            let out = own.as_mut().unwrap_or(&mut px);
            match l["kind"].as_str().unwrap_or("") {
                "shape" => {
                    let Some(r) = rect(l) else { continue };
                    middle = Some(r);
                    let fill = parse_color(l["fill"].as_str().unwrap_or("#00000000"));
                    let radius = if l["shape"] == "oval" { OVAL } else { l["radius"].as_f64().unwrap_or(0.0) as f32 / 100.0 * h };
                    let border = &l["border"];
                    let bw = border["width"].as_f64().unwrap_or(0.0) as f32 / 100.0 * h;
                    let bc = parse_color(border["color"].as_str().unwrap_or("#00000000"));
                    match gradient_shader(&l["gradient"], r, opacity) {
                        Some(sh) => fill_rect_shader(out, r, sh, radius),
                        None => {
                            if let Some(f) = fill {
                                fill_rect(out, r, with_alpha(f, opacity), radius, None);
                            }
                        }
                    }
                    if bw > 0.0 {
                        if let Some(b) = bc {
                            fill_rect(out, r, with_alpha(b, opacity), radius, Some(bw));
                        }
                    }
                }
                "image" => {
                    let Some(r) = rect(l) else { continue };
                    middle = Some(r);
                    if let Some(img) = self.image(l["src"].as_str().unwrap_or(""), media_dir) {
                        draw_image(out, &img, r, l["fit"].as_str() != Some("contain"), opacity);
                    }
                }
                "text" => {
                    // Clear: every text goes, except a clock
                    if c.hide_text && l["field"].as_str() != Some("clock") {
                        continue;
                    }
                    // two languages in the words' own box (the theme's choice): the second
                    // language's box stays empty, its lines go in with its colour and italic
                    let together = one_box(theme, c);
                    let lines: Vec<String> = match l["field"].as_str().unwrap_or("") {
                        "lyrics" => together.clone().unwrap_or_else(|| c.primary.clone()),
                        "second" if together.is_some() => vec![],
                        "second" => c.second.clone(),
                        "reference" => c.reference.clone().into_iter().collect(),
                        "title" => c.title.clone().into_iter().collect(),
                        "copyright" => c.copyright.clone().into_iter().collect(),
                        "section" => c.section.clone().into_iter().collect(),
                        "clock" => vec![c.clock.clone()],
                        "free" => l["text"].as_str().unwrap_or("").lines().map(str::to_string).collect(),
                        _ => vec![],
                    };
                    if lines.iter().all(|s| s.trim().is_empty()) {
                        continue;
                    }
                    // the box to use when there is no second language
                    // (one box for both languages: always that box, so the words do not jump
                    // between songs with one language and songs with two)
                    let alone = l["field"] == "lyrics" && (c.second.is_empty() || together.is_some());
                    let r = if alone && l["solo"].is_object() {
                        rect(&l["solo"])
                    } else if alone {
                        // no box set for one language: the words take the room of both boxes,
                        // so no empty band is left where the second language would be
                        let second = theme["layers"].as_array().and_then(|ls| ls.iter().find(|x| x["kind"] == "text" && x["field"] == "second" && x["hidden"] != true));
                        match (rect(l), second.and_then(|x| rect(x))) {
                            (Some(a), Some(b)) => Some(union_rect(a, b)),
                            (a, _) => a,
                        }
                    } else {
                        rect(l)
                    };
                    let Some(r) = r else { continue };
                    let field = l["field"].as_str().unwrap_or("");
                    // set in from the left, as hymn books print a chorus
                    let r = match sec_style.and_then(|x| x["indent"].as_f64()).filter(|n| *n != 0.0 && (field == "lyrics" || field == "second")) {
                        Some(n) => {
                            let d = n as f32 / 100.0 * w;
                            Rect::from_xywh(r.left() + d, r.top(), (r.width() - d).max(w * 0.05), r.height()).unwrap_or(r)
                        }
                        None => r,
                    };
                    let mut style = l["style"].clone();
                    if let (Some(sec), true) = (sec_style, field == "lyrics" || field == "second") {
                        if let Some(i) = sec["italic"].as_bool() {
                            style["italic"] = i.into();
                        }
                        if let Some(w) = sec["weight"].as_u64() {
                            style["weight"] = w.into();
                        }
                        let own = if field == "lyrics" { &sec["color"] } else { &sec["color2"] };
                        if let Some(col) = own.as_str().filter(|c| !c.is_empty()) {
                            style["color"] = col.into();
                            style["gradient"] = Value::Null;
                        }
                        for k in ["font", "uppercase", "align", "box"] {
                            if !sec[k].is_null() && sec[k] != "" {
                                style[k] = sec[k].clone();
                            }
                        }
                        if let Some(p) = sec["scale"].as_f64() {
                            for k in ["size", "minSize"] {
                                if let Some(v) = style[k].as_f64() {
                                    style[k] = (v * p / 100.0).into();
                                }
                            }
                        }
                    }
                    // the operator's quick change applies to the slide's own words
                    let r = if matches!(field, "lyrics" | "second" | "reference" | "section") && (c.text_scale != 1.0 || c.text_shift != 0.0) {
                        for k in ["size", "minSize"] {
                            if let Some(v) = style[k].as_f64() {
                                style[k] = (v * c.text_scale as f64).into();
                            }
                        }
                        Rect::from_xywh(r.left(), r.top() + c.text_shift / 100.0 * h, r.width(), r.height()).unwrap_or(r)
                    } else {
                        r
                    };
                    if together.is_some() && field == "lyrics" {
                        style["secondLook"] = second_look(theme);
                        style["languageGap"] = theme["languageGap"].clone();
                    }
                    middle = Some(r);
                    self.text(out, r, &lines.join("\n"), &style, opacity);
                }
                _ => {}
            }
            if let (Some(layer), Some(r)) = (own, middle) {
                let t = Transform::from_rotate_at(turn, r.left() + r.width() / 2.0, r.top() + r.height() / 2.0);
                let paint = PixmapPaint { quality: tiny_skia::FilterQuality::Bilinear, ..PixmapPaint::default() };
                px.draw_pixmap(0, 0, layer.as_ref(), &paint, t, None);
            }
        }
        // the alert band across the top, and live subtitles near the bottom
        if let Some(a) = c.alert.as_ref().filter(|a| !a.trim().is_empty()) {
            let band = Rect::from_xywh(0.0, 0.0, w, h * 0.085).unwrap();
            fill_rect(&mut px, band, tiny_skia::Color::from_rgba8(12, 13, 16, 220), 0.0, None);
            self.text(&mut px, Rect::from_xywh(w * 0.03, 0.0, w * 0.94, h * 0.085).unwrap(), a, &band_style(3.6, "middle"), 1.0);
        }
        if let Some(sub) = c.subtitle.as_ref().filter(|s| !s.trim().is_empty()) {
            let size = 3.2 / 100.0 * w / h * 100.0; // the screens size it by width
            let area = Rect::from_xywh(w * 0.08, h * 0.955 - size / 100.0 * h * 2.8, w * 0.84, size / 100.0 * h * 2.8).unwrap();
            let words: Vec<&str> = sub.split_whitespace().collect();
            let text = words[words.len().saturating_sub(22)..].join(" ");
            let used = self.measure(area.width(), &text, &band_style(size, "bottom"));
            let bh = used.1 + size / 100.0 * h * 0.7;
            let bw = (used.0 + size / 100.0 * h * 1.6).min(area.width());
            let band = Rect::from_xywh(w / 2.0 - bw / 2.0, h * 0.955 - bh, bw, bh).unwrap();
            fill_rect(&mut px, band, tiny_skia::Color::from_rgba8(0, 0, 0, 184), size / 100.0 * h * 0.3, None);
            self.text(&mut px, band, &text, &band_style(size, "middle"), 1.0);
        }
        to_bgra_straight(&px)
    }

    fn image(&mut self, src: &str, media_dir: &Path) -> Option<Pixmap> {
        // a picture kept inside the theme ("data:image/…;base64,…") is known by its own text
        let inside = src.starts_with("data:image/");
        let path = if inside {
            use std::hash::{Hash, Hasher};
            let mut h = std::collections::hash_map::DefaultHasher::new();
            src.hash(&mut h);
            PathBuf::from(format!("data:{:x}-{}", h.finish(), src.len()))
        } else {
            media_dir.join(src.strip_prefix("media:")?)
        };
        if let Some(p) = self.images.get(&path) {
            return p.clone();
        }
        let read = if inside {
            use base64::Engine;
            // each change of a theme leaves its old picture behind: keep only a few
            if self.images.keys().filter(|k| k.to_string_lossy().starts_with("data:")).count() >= 12 {
                self.images.retain(|k, _| !k.to_string_lossy().starts_with("data:"));
            }
            src.split_once("base64,").and_then(|(_, b)| base64::engine::general_purpose::STANDARD.decode(b.trim()).ok()).and_then(|b| image::load_from_memory(&b).ok())
        } else {
            image::open(&path).ok()
        };
        let loaded = read.and_then(|i| {
            let rgba = i.to_rgba8();
            let (iw, ih) = rgba.dimensions();
            let mut data = rgba.into_raw();
            for p in data.chunks_exact_mut(4) {
                let a = p[3] as u16;
                for c in &mut p[..3] {
                    *c = ((*c as u16 * a + 127) / 255) as u8;
                }
            }
            Pixmap::from_vec(data, tiny_skia::IntSize::from_wh(iw, ih)?)
        });
        self.images.insert(path, loaded.clone());
        loaded
    }

    fn buffer(&mut self, width: f32, text: &str, s: &Value, size_px: f32) -> Buffer {
        let line_h = size_px * s["lineHeight"].as_f64().unwrap_or(1.2) as f32;
        let mut buf = Buffer::new(&mut self.fonts, Metrics::new(size_px, line_h));
        buf.set_size(&mut self.fonts, Some(width.max(1.0)), None);
        if s["wholeWords"] == true {
            buf.set_wrap(&mut self.fonts, Wrap::Word);
        }
        let family = s["font"].as_str().unwrap_or("Noto Sans").to_string();
        let attrs = Attrs::new()
            .family(Family::Name(&family))
            .weight(Weight(s["weight"].as_u64().unwrap_or(400) as u16))
            .style(if s["italic"].as_bool() == Some(true) { Style::Italic } else { Style::Normal });
        let align = match s["align"].as_str() {
            Some("left") => Align::Left,
            Some("right") => Align::Right,
            _ => Align::Center,
        };
        let upper = s["uppercase"].as_bool() == Some(true);
        let spans = rich_spans(text);
        let look = &s["secondLook"];
        if spans.iter().any(|p| p.bold || p.italic || p.color.is_some() || p.second || p.gap) {
            // **bold**, *italic*, {gold}colour{/}: each piece with its own look
            let texts: Vec<String> = spans.iter().map(|p| if upper { p.text.to_uppercase() } else { p.text.clone() }).collect();
            let list: Vec<(&str, Attrs)> = spans
                .iter()
                .zip(texts.iter())
                .map(|(p, t)| {
                    let mut a = attrs.clone();
                    if p.bold {
                        a = a.weight(Weight(800));
                    }
                    if p.gap {
                        a = a.metrics(Metrics::new(1.0, (size_px * s["languageGap"].as_f64().unwrap_or(0.0) as f32 / 100.0).max(1.0)));
                    }
                    if p.second {
                        // its own font, weight and size, as on the screens
                        if let Some(f) = look["font"].as_str() {
                            a = a.family(Family::Name(f));
                        }
                        if let Some(w) = look["weight"].as_u64() {
                            a = a.weight(Weight(w as u16));
                        }
                        let k = look["scale"].as_f64().unwrap_or(1.0) as f32;
                        a = a.metrics(Metrics::new(size_px * k, line_h * k));
                    }
                    if p.italic {
                        a = a.style(Style::Italic);
                    }
                    if let Some([r, g, b]) = p.color {
                        a.color_opt = Some(Color::rgba(r, g, b, 255));
                    }
                    (t.as_str(), a)
                })
                .collect();
            buf.set_rich_text(&mut self.fonts, list, &attrs, Shaping::Advanced, Some(align));
        } else {
            let plain: String = spans.iter().map(|p| p.text.as_str()).collect();
            let shown = if upper { plain.to_uppercase() } else { plain };
            buf.set_text(&mut self.fonts, &shown, &attrs, Shaping::Advanced, Some(align));
        }
        buf.shape_until_scroll(&mut self.fonts, false);
        buf
    }

    /// How wide a line of words is at this size (px), with the fonts the pictures use.
    pub fn line_width(&mut self, text: &str, font: &str, weight: u32, italic: bool, size: f32) -> f32 {
        let s = serde_json::json!({ "font": font, "weight": weight, "italic": italic, "align": "left" });
        extent(&self.buffer(100_000.0, text, &s, size)).0
    }

    /// Width of the widest line and the total height, for a text at its style's size.
    fn measure(&mut self, width: f32, text: &str, s: &Value) -> (f32, f32) {
        let size_px = s["size"].as_f64().unwrap_or(5.0) as f32 / 100.0 * 1080.0;
        let buf = self.buffer(width, text, s, size_px);
        extent(&buf)
    }

    fn text(&mut self, px: &mut Pixmap, r: Rect, text: &str, s: &Value, opacity: f32) {
        let h = px.height() as f32;
        // ProPresenter-style box behind the words: the padding comes out of the text area
        let bx = &s["box"];
        let mode = bx["mode"].as_str().unwrap_or("off");
        let (pad_x, pad_y) = if mode == "off" { (0.0, 0.0) } else { (bx["padX"].as_f64().unwrap_or(2.0) as f32 / 100.0 * h, bx["padY"].as_f64().unwrap_or(1.0) as f32 / 100.0 * h) };
        let outer = r;
        let Some(r) = Rect::from_xywh(r.left() + pad_x, r.top() + pad_y, (r.width() - 2.0 * pad_x).max(1.0), (r.height() - 2.0 * pad_y).max(1.0)) else { return };
        let mut size = s["size"].as_f64().unwrap_or(5.0) as f32;
        // shrink to fit, as the screens do: words are never cut off, so below the theme's
        // smallest size too (down to a quarter) if they still would not fit
        let min = size * 0.25;
        // a word is never cut in two: smaller instead, unless it is so long that the words
        // would be under half their size (as FitText in ThemeView.tsx)
        let mut whole = s.clone();
        whole["wholeWords"] = true.into();
        let s = if extent(&self.buffer(r.width(), text, &whole, size * 0.45 / 100.0 * h)).0 <= r.width() + 1.0 { &whole } else { s };
        let mut buf = self.buffer(r.width(), text, s, size / 100.0 * h);
        {
            while size > min {
                let (ew, eh) = extent(&buf);
                if eh <= r.height() + 1.0 && ew <= r.width() + 1.0 {
                    break;
                }
                size = (size * 0.95).max(min);
                buf = self.buffer(r.width(), text, s, size / 100.0 * h);
            }
        }
        let (_, eh) = extent(&buf);
        let top = match s["valign"].as_str() {
            Some("top") => r.top(),
            Some("bottom") => r.bottom() - eh,
            _ => r.top() + (r.height() - eh) / 2.0,
        };
        if mode == "block" || mode == "lines" {
            if let Some(col) = parse_color(bx["color"].as_str().unwrap_or("#000000d9")) {
                let radius = bx["radius"].as_f64().unwrap_or(0.6) as f32 / 100.0 * h;
                // each line's inked extent (alignment is already in the glyph positions)
                let mut lines: Vec<(f32, f32, f32, f32)> = vec![];
                for run in buf.layout_runs() {
                    let (mut x0, mut x1) = (f32::MAX, f32::MIN);
                    for g in run.glyphs.iter() {
                        x0 = x0.min(g.x);
                        x1 = x1.max(g.x + g.w);
                    }
                    // (not the room between two languages: no box there)
                    if x0 <= x1 && run.text != "\u{a0}" {
                        lines.push((x0, x1, run.line_top, run.line_height));
                    }
                }
                let col = with_alpha(col, opacity);
                let blur = (bx["blur"].as_f64().unwrap_or(0.0) as f32 / 100.0 * h).round() as usize;
                if mode == "block" && !lines.is_empty() {
                    let x0 = lines.iter().map(|l| l.0).fold(f32::MAX, f32::min);
                    let x1 = lines.iter().map(|l| l.1).fold(f32::MIN, f32::max);
                    let y0 = lines.first().unwrap().2;
                    let y1 = lines.last().map(|l| l.2 + l.3).unwrap();
                    if let Some(b) = Rect::from_ltrb(r.left() + x0 - pad_x, top + y0 - pad_y, r.left() + x1 + pad_x, top + y1 + pad_y) {
                        let b = b.intersect(&outer).unwrap_or(b);
                        if blur > 0 {
                            blur_region(px, b, blur);
                        }
                        fill_rect(px, b, col, radius, None);
                    }
                } else {
                    for (x0, x1, y, lh) in &lines {
                        if let Some(b) = Rect::from_ltrb(r.left() + x0 - pad_x, top + y - pad_y * 0.5, r.left() + x1 + pad_x, top + y + lh + pad_y * 0.5) {
                            if blur > 0 {
                                blur_region(px, b, blur);
                            }
                            fill_rect(px, b, col, radius, None);
                        }
                    }
                }
            }
        }
        // glyph coverage into a mask covering only the words and room around them for the
        // shadow, its blur and the outline (not the whole frame: several times faster)
        let (fw, fh) = (px.width() as i32, px.height() as i32);
        let unit = h / 100.0;
        let sh = &s["shadow"];
        let ol = &s["outline"];
        let mut margin = 8.0f32;
        if sh["on"].as_bool() == Some(true) {
            margin += (sh["x"].as_f64().unwrap_or(0.0).abs() + sh["y"].as_f64().unwrap_or(0.0).abs()) as f32 * unit + 3.0 * (sh["blur"].as_f64().unwrap_or(0.5) as f32 * unit / 2.0) + 2.0;
        }
        if ol["on"].as_bool() == Some(true) {
            margin += ol["width"].as_f64().unwrap_or(0.15) as f32 * unit + 2.0;
        }
        let x0 = ((r.left() - margin).floor() as i32).clamp(0, fw);
        let x1 = ((r.right() + margin).ceil() as i32).clamp(0, fw);
        let y0 = ((top.min(r.top()) - margin).floor() as i32).clamp(0, fh);
        let y1 = (((top + eh).max(r.bottom()) + margin).ceil() as i32).clamp(0, fh);
        let (rw, rh) = ((x1 - x0).max(0), (y1 - y0).max(0));
        if rw == 0 || rh == 0 {
            return;
        }
        let area = Area { x: x0 as usize, y: y0 as usize, w: rw as usize };
        let mut mask = vec![0u8; (rw * rh) as usize];
        let (ox, oy) = (r.left().round() as i32, top.round() as i32);
        // the colour of words given one in the lyrics ({gold}…{/}); 0 = the layer's colour
        let mut tint = vec![0u32; (rw * rh) as usize];
        buf.draw(&mut self.fonts, &mut self.cache, Color::rgba(255, 255, 255, 255), |x, y, w, hh, col| {
            let a = col.a();
            if a == 0 {
                return;
            }
            let own = (col.r(), col.g(), col.b()) != (255, 255, 255);
            for yy in 0..hh as i32 {
                for xx in 0..w as i32 {
                    let (gx, gy) = (ox + x + xx - x0, oy + y + yy - y0);
                    if gx >= 0 && gy >= 0 && gx < rw && gy < rh {
                        let i = (gy * rw + gx) as usize;
                        mask[i] = mask[i].max(a);
                        if own {
                            tint[i] = 0xff00_0000 | (col.r() as u32) << 16 | (col.g() as u32) << 8 | col.b() as u32;
                        }
                    }
                }
            }
        });
        // the words in their own colours are painted separately from the rest
        let mut colours: Vec<u32> = tint.iter().copied().filter(|t| *t != 0).collect();
        colours.sort_unstable();
        colours.dedup();
        let plain_mask: Vec<u8> = if colours.is_empty() { mask.clone() } else { mask.iter().zip(&tint).map(|(m, t)| if *t == 0 { *m } else { 0 }).collect() };
        if sh["on"].as_bool() == Some(true) {
            if let Some(col) = parse_color(sh["color"].as_str().unwrap_or("#000000cc")) {
                let dx = (sh["x"].as_f64().unwrap_or(0.0) as f32 * unit).round() as i32;
                let dy = (sh["y"].as_f64().unwrap_or(0.0) as f32 * unit).round() as i32;
                let blur = (sh["blur"].as_f64().unwrap_or(0.5) as f32 * unit / 2.0).round().max(0.0) as usize;
                let shadow = blurred(&shifted(&mask, rw as usize, rh as usize, dx, dy), rw as usize, rh as usize, blur);
                paint_mask(px, &shadow, area, with_alpha(col, opacity));
            }
        }
        if ol["on"].as_bool() == Some(true) {
            if let Some(col) = parse_color(ol["color"].as_str().unwrap_or("#000000")) {
                let rad = (ol["width"].as_f64().unwrap_or(0.15) as f32 * unit).round().max(1.0) as usize;
                paint_mask(px, &dilated(&mask, rw as usize, rh as usize, rad), area, with_alpha(col, opacity));
            }
        }
        let g = &s["gradient"];
        match (parse_color(g["from"].as_str().unwrap_or("")), parse_color(g["to"].as_str().unwrap_or(""))) {
            (Some(a), Some(b)) if g.is_object() => paint_mask_gradient(px, &plain_mask, area, outer, a, b, g["angle"].as_f64().unwrap_or(180.0) as f32, opacity),
            _ => {
                if let Some(col) = parse_color(s["color"].as_str().unwrap_or("#ffffff")) {
                    paint_mask(px, &plain_mask, area, with_alpha(col, opacity));
                }
            }
        }
        for c in colours {
            let m: Vec<u8> = mask.iter().zip(&tint).map(|(m, t)| if *t == c { *m } else { 0 }).collect();
            let col = tiny_skia::Color::from_rgba8((c >> 16) as u8, (c >> 8) as u8, c as u8, 255);
            paint_mask(px, &m, area, with_alpha(col, opacity));
        }
    }
}

fn extent(buf: &Buffer) -> (f32, f32) {
    let mut w: f32 = 0.0;
    let mut bottom: f32 = 0.0;
    for run in buf.layout_runs() {
        w = w.max(run.line_w);
        bottom = bottom.max(run.line_top + run.line_height);
    }
    (w, bottom)
}

fn band_style(size: f32, valign: &str) -> Value {
    serde_json::json!({ "font": "Noto Sans", "size": size, "weight": 600, "color": "#ffffff", "align": "center", "valign": valign, "lineHeight": 1.3, "autoFit": true, "minSize": size * 0.7 })
}

fn pc(v: Option<f64>) -> f32 {
    (v.unwrap_or(0.0) / 100.0) as f32
}

/// "#rgb", "#rrggbb" or "#rrggbbaa".
pub fn parse_color(s: &str) -> Option<tiny_skia::Color> {
    let h = s.trim().strip_prefix('#')?;
    let hex = |i: usize, n: usize| u8::from_str_radix(&h[i..i + n], 16).ok();
    let (r, g, b, a) = match h.len() {
        3 => (hex(0, 1)? * 17, hex(1, 1)? * 17, hex(2, 1)? * 17, 255),
        6 => (hex(0, 2)?, hex(2, 2)?, hex(4, 2)?, 255),
        8 => (hex(0, 2)?, hex(2, 2)?, hex(4, 2)?, hex(6, 2)?),
        _ => return None,
    };
    Some(tiny_skia::Color::from_rgba8(r, g, b, a))
}

fn with_alpha(c: tiny_skia::Color, opacity: f32) -> tiny_skia::Color {
    let mut c = c;
    c.apply_opacity(opacity);
    c
}

/// The smallest rectangle holding both.
fn union_rect(a: Rect, b: Rect) -> Rect {
    let (l, t) = (a.left().min(b.left()), a.top().min(b.top()));
    let (r, bt) = (a.right().max(b.right()), a.bottom().max(b.bottom()));
    Rect::from_ltrb(l, t, r, bt).unwrap_or(a)
}

/// The corner radius that asks for an oval.
const OVAL: f32 = f32::INFINITY;

/// A rectangle with rounded corners (square when the radius is tiny), or an oval.
fn rounded(r: Rect, radius: f32) -> Option<tiny_skia::Path> {
    if radius == OVAL {
        return PathBuilder::from_oval(r);
    }
    if radius <= 0.5 {
        return Some(PathBuilder::from_rect(r));
    }
    let rad = radius.min(r.width() / 2.0).min(r.height() / 2.0);
    let (l, t, rt, b) = (r.left(), r.top(), r.right(), r.bottom());
    let k = 0.552_284_8 * rad;
    let mut pb = PathBuilder::new();
    pb.move_to(l + rad, t);
    pb.line_to(rt - rad, t);
    pb.cubic_to(rt - rad + k, t, rt, t + rad - k, rt, t + rad);
    pb.line_to(rt, b - rad);
    pb.cubic_to(rt, b - rad + k, rt - rad + k, b, rt - rad, b);
    pb.line_to(l + rad, b);
    pb.cubic_to(l + rad - k, b, l, b - rad + k, l, b - rad);
    pb.line_to(l, t + rad);
    pb.cubic_to(l, t + rad - k, l + rad - k, t, l + rad, t);
    pb.close();
    pb.finish()
}

fn fill_rect(px: &mut Pixmap, r: Rect, col: tiny_skia::Color, radius: f32, stroke: Option<f32>) {
    let mut paint = Paint::default();
    paint.set_color(col);
    paint.anti_alias = true;
    let path = rounded(r, radius);
    let Some(path) = path else { return };
    match stroke {
        Some(width) => {
            let st = Stroke { width, ..Stroke::default() };
            px.stroke_path(&path, &paint, &st, Transform::identity(), None);
        }
        None => {
            px.fill_path(&path, &paint, FillRule::Winding, Transform::identity(), None);
        }
    }
}

/// A background picture as the theme says: fill / show all / stretch, turned and flipped
/// about its centre, with its opacity.
fn draw_background(px: &mut Pixmap, img: &Pixmap, w: f32, h: f32, bg: &Value) {
    let turn = bg["turn"].as_f64().unwrap_or(0.0) as f32;
    let quarter = ((turn / 90.0).round() as i32).rem_euclid(2) == 1;
    // a quarter turn swaps the picture's sides when fitting it
    let (iw, ih) = if quarter { (img.height() as f32, img.width() as f32) } else { (img.width() as f32, img.height() as f32) };
    let (sx, sy) = match bg["fit"].as_str() {
        Some("contain") => {
            let k = (w / iw).min(h / ih);
            (k, k)
        }
        Some("fill") => (w / iw, h / ih),
        _ => {
            let k = (w / iw).max(h / ih);
            (k, k)
        }
    };
    let (sx, sy) = if quarter { (sy, sx) } else { (sx, sy) };
    // nearer, and a little larger when blurred, so the soft edge falls outside the screen
    let blur = bg["blur"].as_f64().unwrap_or(0.0) as f32;
    let near = bg["zoom"].as_f64().unwrap_or(1.0).clamp(0.1, 10.0) as f32 * (1.0 + blur.max(0.0) / 25.0);
    let (sx, sy) = (sx * near, sy * near);
    let fx = if bg["flipH"].as_bool() == Some(true) { -1.0 } else { 1.0 };
    let fy = if bg["flipV"].as_bool() == Some(true) { -1.0 } else { 1.0 };
    let t = Transform::from_translate(-(img.width() as f32) / 2.0, -(img.height() as f32) / 2.0).post_scale(sx * fx, sy * fy).post_rotate(turn).post_translate(w / 2.0, h / 2.0);
    let opacity = bg["opacity"].as_f64().unwrap_or(1.0).clamp(0.0, 1.0) as f32;
    let paint = PixmapPaint { opacity, quality: tiny_skia::FilterQuality::Bilinear, ..PixmapPaint::default() };
    px.draw_pixmap(0, 0, img.as_ref(), &paint, t, None);
}

/// The background picture blurred and without its colour, as the theme says.
fn soften(px: &mut Pixmap, bg: &Value) {
    let (w, h) = (px.width() as f32, px.height() as f32);
    let blur = bg["blur"].as_f64().unwrap_or(0.0) as f32 / 100.0 * h;
    if blur >= 1.0 {
        // two passes of a box as wide as the screens' blur come close to its soft round shape
        let full = Rect::from_xywh(0.0, 0.0, w, h).unwrap();
        for _ in 0..2 {
            blur_region(px, full, blur.round() as usize);
        }
    }
    if bg["grey"].as_bool() == Some(true) {
        for p in px.data_mut().chunks_exact_mut(4) {
            let g = (0.2126 * p[0] as f32 + 0.7152 * p[1] as f32 + 0.0722 * p[2] as f32).round() as u8;
            p[..3].fill(g);
        }
    }
}

/// Darkens the background: everywhere, up from the bottom, or in from the edges.
fn darken(px: &mut Pixmap, bg: &Value) {
    let dim = bg["dim"].as_f64().unwrap_or(0.0) as f32;
    if dim <= 0.0 {
        return;
    }
    let (w, h) = (px.width() as f32, px.height() as f32);
    let full = Rect::from_xywh(0.0, 0.0, w, h).unwrap();
    let black = |a: f32| tiny_skia::Color::from_rgba(0.0, 0.0, 0.0, a.clamp(0.0, 1.0)).unwrap();
    let stops = |a: tiny_skia::GradientStop, b: tiny_skia::GradientStop| vec![a, b];
    use tiny_skia::{GradientStop as Stop, LinearGradient, Point, RadialGradient, SpreadMode::Pad};
    let shader = match bg["dimHow"].as_str() {
        Some("bottom") => LinearGradient::new(Point::from_xy(0.0, h), Point::from_xy(0.0, 0.0), stops(Stop::new(0.0, black(dim * 1.6)), Stop::new(0.75, black(0.0))), Pad, Transform::identity()),
        Some("edges") => {
            // a circle stretched to the screen's shape, reaching its corners
            let t = Transform::from_scale(w * 0.707, h * 0.707).post_translate(w / 2.0, h / 2.0);
            RadialGradient::new(Point::from_xy(0.0, 0.0), Point::from_xy(0.0, 0.0), 1.0, stops(Stop::new(0.25, black(0.0)), Stop::new(1.0, black(dim * 1.6))), Pad, t)
        }
        _ => return fill_rect(px, full, black(dim), 0.0, None),
    };
    if let Some(s) = shader {
        fill_rect_shader(px, full, s, 0.0);
    }
}

/// A piece of a lyrics line with its look (the app's rich-text markers).
struct Span {
    text: String,
    bold: bool,
    italic: bool,
    color: Option<[u8; 3]>,
    /// A line of the second language in a box both languages share.
    second: bool,
    /// The room between two languages: an empty line of its own height.
    gap: bool,
}
/// Stands for that room in the text.
const GAP: &str = "\u{2062}";

/// Starts a line of the second language in a shared box (the screens use the same mark).
const PAIRED: char = '\u{2063}';

const COLOUR_NAMES: [(&str, [u8; 3]); 13] = [
    ("white", [255, 255, 255]),
    ("black", [0, 0, 0]),
    ("red", [255, 0, 0]),
    ("gold", [255, 215, 0]),
    ("yellow", [255, 255, 0]),
    ("orange", [255, 165, 0]),
    ("green", [0, 128, 0]),
    ("blue", [0, 0, 255]),
    ("purple", [128, 0, 128]),
    ("pink", [255, 192, 203]),
    ("grey", [128, 128, 128]),
    ("gray", [128, 128, 128]),
    ("silver", [192, 192, 192]),
];

/// How a theme shows two languages: "boxes" (each in its own box), "together" (one box:
/// all of the first language, then all of the second) or "lines" (one box: each line, then
/// its translation). Older themes say `pairLines: true` for "lines".
pub fn two_languages(theme: &Value) -> &str {
    match theme["twoLanguages"].as_str() {
        Some(m @ ("together" | "lines" | "boxes")) => m,
        _ if theme["pairLines"].as_bool() == Some(true) => "lines",
        _ => "boxes",
    }
}

/// Both languages' lines for the words' box, when the theme puts them in one box and the
/// slide has a second language. The second language keeps its own box's colour, italic and
/// bold here, and its font and size when drawn (see `second_look`).
fn one_box(theme: &Value, c: &Content) -> Option<Vec<String>> {
    let mode = two_languages(theme);
    if mode == "boxes" || c.second.iter().all(|l| l.trim().is_empty()) {
        return None;
    }
    let second_style = theme["layers"].as_array().and_then(|ls| ls.iter().find(|l| l["kind"] == "text" && l["field"] == "second")).map(|l| &l["style"]);
    let italic = second_style.map_or(true, |s| s["italic"].as_bool() != Some(false));
    // this part of the song (a chorus…) may colour the second language too
    let own = section_style(theme, c).and_then(|x| x["color2"].as_str()).filter(|c| !c.is_empty());
    let colour = own.or_else(|| second_style.and_then(|s| s["color"].as_str())).filter(|c| colour_of(c).is_some());
    // bold when the second language is set heavier than the first
    let weight = |s: Option<&Value>| s.and_then(|s| s["weight"].as_f64()).unwrap_or(400.0);
    let first_style = theme["layers"].as_array().and_then(|ls| ls.iter().find(|l| l["kind"] == "text" && l["field"] == "lyrics")).map(|l| &l["style"]);
    let bold = second_style.is_some() && weight(second_style) >= 600.0 && weight(first_style) < 600.0;
    let mark = |line: &str| {
        let mut t = line.to_string();
        if let Some(col) = colour {
            t = format!("{{{col}}}{t}{{/}}");
        }
        if italic {
            t = format!("*{t}*");
        }
        if bold {
            t = format!("**{t}**");
        }
        format!("{PAIRED}{t}")
    };
    let (p, s) = (&c.primary, &c.second);
    let gap = theme["languageGap"].as_f64().is_some_and(|g| g > 0.0).then(|| GAP.to_string());
    Some(match mode {
        "together" => p.iter().cloned().chain(gap.filter(|_| !p.is_empty())).chain(s.iter().map(|l| mark(l))).collect(),
        _ => {
            let mut out = vec![];
            for i in 0..p.len().max(s.len()) {
                if let Some(a) = p.get(i) {
                    out.extend(gap.clone().filter(|_| i > 0 && i <= s.len()));
                    out.push(a.clone());
                }
                if let Some(b) = s.get(i) {
                    out.push(mark(b));
                }
            }
            out
        }
    })
}

/// The second language's font, weight and size in a shared box, as the screens draw it: the
/// size is the theme's share of the first language's (86 % unless it says otherwise).
/// How this part of the song (chorus, bridge…) differs from the verses, if the theme says.
fn section_style<'a>(theme: &'a Value, c: &Content) -> Option<&'a Value> {
    let s = c.section.as_deref()?.to_lowercase();
    let k = ["pre-chorus", "chorus", "bridge", "tag", "ending"].into_iter().find(|k| s.starts_with(k))?;
    Some(&theme["sections"][k]).filter(|v| v.is_object())
}

fn second_look(theme: &Value) -> Value {
    let s = theme["layers"].as_array().and_then(|ls| ls.iter().find(|l| l["kind"] == "text" && l["field"] == "second")).map_or(&Value::Null, |l| &l["style"]);
    serde_json::json!({ "font": s["font"], "weight": s["weight"], "scale": theme["pairedSize"].as_f64().unwrap_or(86.0) / 100.0 })
}

fn colour_of(name: &str) -> Option<[u8; 3]> {
    if let Some(h) = name.strip_prefix('#') {
        let full: String = if h.len() == 3 { h.chars().flat_map(|c| [c, c]).collect() } else { h.chars().take(6).collect() };
        if full.len() == 6 && full.chars().all(|c| c.is_ascii_hexdigit()) {
            let v = u32::from_str_radix(&full, 16).ok()?;
            return Some([(v >> 16) as u8, (v >> 8) as u8, v as u8]);
        }
        return None;
    }
    COLOUR_NAMES.iter().find(|(n, _)| n.eq_ignore_ascii_case(name)).map(|(_, c)| *c)
}

/// "**Jesus** is {gold}King{/}" → pieces with their looks (underline is not drawn here).
fn rich_spans(text: &str) -> Vec<Span> {
    let (mut b, mut i, mut c): (bool, bool, Option<[u8; 3]>) = (false, false, None);
    let mut out: Vec<Span> = vec![];
    let mut cur = String::new();
    let mut rest = text;
    let second = std::cell::Cell::new(false);
    let flush = |cur: &mut String, out: &mut Vec<Span>, b: bool, i: bool, c: Option<[u8; 3]>| {
        if !cur.is_empty() {
            out.push(Span { text: std::mem::take(cur), bold: b, italic: i, color: c, second: second.get(), gap: false });
        }
    };
    while !rest.is_empty() {
        if let Some(r) = rest.strip_prefix(GAP) {
            flush(&mut cur, &mut out, b, i, c);
            out.push(Span { text: "\u{a0}".into(), bold: false, italic: false, color: None, second: false, gap: true });
            rest = r;
        } else if let Some(r) = rest.strip_prefix(PAIRED) {
            flush(&mut cur, &mut out, b, i, c);
            second.set(true);
            rest = r;
        } else if second.get() && rest.starts_with('\n') {
            // the mark is for its own line only
            flush(&mut cur, &mut out, b, i, c);
            second.set(false);
            cur.push('\n');
            rest = &rest[1..];
        } else if let Some(r) = rest.strip_prefix("**") {
            flush(&mut cur, &mut out, b, i, c);
            b = !b;
            rest = r;
        } else if let Some(r) = rest.strip_prefix("__") {
            rest = r;
        } else if let Some(r) = rest.strip_prefix('*') {
            flush(&mut cur, &mut out, b, i, c);
            i = !i;
            rest = r;
        } else if let Some(r) = rest.strip_prefix("{/}") {
            flush(&mut cur, &mut out, b, i, c);
            c = None;
            rest = r;
        } else if let Some(end) = rest.strip_prefix('{').and_then(|r| r.find('}')).filter(|e| colour_of(&rest[1..1 + e]).is_some()) {
            flush(&mut cur, &mut out, b, i, c);
            c = colour_of(&rest[1..1 + end]);
            rest = &rest[end + 2..];
        } else {
            let ch = rest.chars().next().unwrap();
            cur.push(ch);
            rest = &rest[ch.len_utf8()..];
        }
    }
    flush(&mut cur, &mut out, b, i, c);
    out
}

fn draw_image(px: &mut Pixmap, img: &Pixmap, r: Rect, cover: bool, opacity: f32) {
    let (iw, ih) = (img.width() as f32, img.height() as f32);
    let scale = if cover { (r.width() / iw).max(r.height() / ih) } else { (r.width() / iw).min(r.height() / ih) };
    let (dw, dh) = (iw * scale, ih * scale);
    let tx = r.left() + (r.width() - dw) / 2.0;
    let ty = r.top() + (r.height() - dh) / 2.0;
    let clip = tiny_skia::Mask::from_pixmap(
        {
            let mut m = Pixmap::new(px.width(), px.height()).unwrap();
            let mut p = Paint::default();
            p.set_color(tiny_skia::Color::WHITE);
            m.fill_rect(r, &p, Transform::identity(), None);
            m
        }
        .as_ref(),
        tiny_skia::MaskType::Alpha,
    );
    let paint = PixmapPaint { opacity, quality: tiny_skia::FilterQuality::Bilinear, ..PixmapPaint::default() };
    px.draw_pixmap(0, 0, img.as_ref(), &paint, Transform::from_row(scale, 0.0, 0.0, scale, tx, ty), Some(&clip));
}

/// Where a mask sits in the frame (its top-left corner and width).
#[derive(Clone, Copy)]
struct Area {
    x: usize,
    y: usize,
    w: usize,
}

fn paint_mask(px: &mut Pixmap, mask: &[u8], at: Area, col: tiny_skia::Color) {
    let c = col.premultiply().to_color_u8();
    let fw = px.width() as usize;
    let data = px.data_mut();
    for (i, &m) in mask.iter().enumerate() {
        if m == 0 {
            continue;
        }
        let a = m as u32 * c.alpha() as u32 / 255;
        let o = ((at.y + i / at.w) * fw + at.x + i % at.w) * 4;
        let inv = 255 - a;
        let src = [c.red() as u32 * m as u32 / 255, c.green() as u32 * m as u32 / 255, c.blue() as u32 * m as u32 / 255, a];
        for k in 0..4 {
            data[o + k] = (src[k] + data[o + k] as u32 * inv / 255).min(255) as u8;
        }
    }
}

/// CSS linear-gradient geometry: 0° points up, 90° right; the line spans the box.
fn gradient_line(r: Rect, angle: f32) -> (tiny_skia::Point, tiny_skia::Point) {
    let a = angle.to_radians();
    let (dx, dy) = (a.sin(), -a.cos());
    let len = (r.width() * dx).abs() + (r.height() * dy).abs();
    let (cx, cy) = (r.left() + r.width() / 2.0, r.top() + r.height() / 2.0);
    (tiny_skia::Point::from_xy(cx - dx * len / 2.0, cy - dy * len / 2.0), tiny_skia::Point::from_xy(cx + dx * len / 2.0, cy + dy * len / 2.0))
}

fn gradient_shader(g: &Value, r: Rect, opacity: f32) -> Option<tiny_skia::Shader<'static>> {
    if !g.is_object() {
        return None;
    }
    let from = with_alpha(parse_color(g["from"].as_str()?)?, opacity);
    let to = with_alpha(parse_color(g["to"].as_str()?)?, opacity);
    let (a, b) = gradient_line(r, g["angle"].as_f64().unwrap_or(180.0) as f32);
    tiny_skia::LinearGradient::new(a, b, vec![tiny_skia::GradientStop::new(0.0, from), tiny_skia::GradientStop::new(1.0, to)], tiny_skia::SpreadMode::Pad, Transform::identity())
}

fn fill_rect_shader(px: &mut Pixmap, r: Rect, shader: tiny_skia::Shader<'static>, radius: f32) {
    let mut paint = Paint::default();
    paint.shader = shader;
    paint.anti_alias = true;
    if let Some(path) = rounded(r, radius) {
        px.fill_path(&path, &paint, FillRule::Winding, Transform::identity(), None);
    }
}

/// Words filled with a gradient across their layer.
fn paint_mask_gradient(px: &mut Pixmap, mask: &[u8], at: Area, r: Rect, from: tiny_skia::Color, to: tiny_skia::Color, angle: f32, opacity: f32) {
    let w = px.width() as usize;
    let (a, b) = gradient_line(r, angle);
    let (vx, vy) = (b.x - a.x, b.y - a.y);
    let len2 = (vx * vx + vy * vy).max(1.0);
    let (f, t) = (from.to_color_u8(), to.to_color_u8());
    let data = px.data_mut();
    for (i, &m) in mask.iter().enumerate() {
        if m == 0 {
            continue;
        }
        let (x, y) = ((at.x + i % at.w) as f32, (at.y + i / at.w) as f32);
        let k = (((x - a.x) * vx + (y - a.y) * vy) / len2).clamp(0.0, 1.0);
        let mix = |p: u8, q: u8| p as f32 + (q as f32 - p as f32) * k;
        let alpha = mix(f.alpha(), t.alpha()) / 255.0 * opacity * m as f32 / 255.0;
        let src = [mix(f.red(), t.red()) * alpha, mix(f.green(), t.green()) * alpha, mix(f.blue(), t.blue()) * alpha, alpha * 255.0];
        let o = ((at.y + i / at.w) * w + at.x + i % at.w) * 4;
        for c in 0..4 {
            data[o + c] = (src[c] + data[o + c] as f32 * (1.0 - alpha)).round().clamp(0.0, 255.0) as u8;
        }
    }
}

/// Frosted glass: blurs what is already drawn inside a rectangle.
fn blur_region(px: &mut Pixmap, r: Rect, radius: usize) {
    let (fw, fh) = (px.width() as i32, px.height() as i32);
    let (x0, y0) = ((r.left().floor() as i32).clamp(0, fw), (r.top().floor() as i32).clamp(0, fh));
    let (x1, y1) = ((r.right().ceil() as i32).clamp(0, fw), (r.bottom().ceil() as i32).clamp(0, fh));
    let (w, h) = ((x1 - x0) as usize, (y1 - y0) as usize);
    if w < 2 || h < 2 || radius == 0 {
        return;
    }
    let data = px.data_mut();
    for c in 0..4 {
        let chan: Vec<u8> = (0..h).flat_map(|y| (0..w).map(move |x| (y, x))).map(|(y, x)| data[((y0 as usize + y) * fw as usize + x0 as usize + x) * 4 + c]).collect();
        let out = blurred(&chan, w, h, radius);
        for y in 0..h {
            for x in 0..w {
                data[((y0 as usize + y) * fw as usize + x0 as usize + x) * 4 + c] = out[y * w + x];
            }
        }
    }
}

fn shifted(mask: &[u8], w: usize, h: usize, dx: i32, dy: i32) -> Vec<u8> {
    let mut out = vec![0u8; w * h];
    for y in 0..h as i32 {
        let sy = y - dy;
        if sy < 0 || sy >= h as i32 {
            continue;
        }
        for x in 0..w as i32 {
            let sx = x - dx;
            if sx >= 0 && sx < w as i32 {
                out[(y as usize) * w + x as usize] = mask[sy as usize * w + sx as usize];
            }
        }
    }
    out
}

/// Three box blurs ≈ a Gaussian blur.
fn blurred(mask: &[u8], w: usize, h: usize, r: usize) -> Vec<u8> {
    if r == 0 {
        return mask.to_vec();
    }
    let mut a: Vec<u32> = mask.iter().map(|&v| v as u32).collect();
    let mut b = vec![0u32; w * h];
    for _ in 0..3 {
        for y in 0..h {
            let row = &a[y * w..(y + 1) * w];
            let mut sum: u32 = row[..r.min(w)].iter().sum();
            for x in 0..w {
                if x + r < w {
                    sum += row[x + r];
                }
                if x > r {
                    sum -= row[x - r - 1];
                }
                b[y * w + x] = sum / (2 * r as u32 + 1);
            }
        }
        for x in 0..w {
            let mut sum: u32 = (0..r.min(h)).map(|y| b[y * w + x]).sum();
            for y in 0..h {
                if y + r < h {
                    sum += b[(y + r) * w + x];
                }
                if y > r {
                    sum -= b[(y - r - 1) * w + x];
                }
                a[y * w + x] = sum / (2 * r as u32 + 1);
            }
        }
    }
    a.into_iter().map(|v| v.min(255) as u8).collect()
}

fn dilated(mask: &[u8], w: usize, h: usize, r: usize) -> Vec<u8> {
    let mut tmp = vec![0u8; w * h];
    for y in 0..h {
        for x in 0..w {
            let lo = x.saturating_sub(r);
            let hi = (x + r).min(w - 1);
            tmp[y * w + x] = *mask[y * w + lo..=y * w + hi].iter().max().unwrap();
        }
    }
    let mut out = vec![0u8; w * h];
    for x in 0..w {
        for y in 0..h {
            let lo = y.saturating_sub(r);
            let hi = (y + r).min(h - 1);
            out[y * w + x] = (lo..=hi).map(|yy| tmp[yy * w + x]).max().unwrap();
        }
    }
    out
}

/// tiny-skia keeps premultiplied RGBA; NDI and the pump want straight BGRA.
fn to_bgra_straight(px: &Pixmap) -> Vec<u8> {
    let mut out = px.data().to_vec();
    for p in out.chunks_exact_mut(4) {
        let a = p[3] as u32;
        let (r, g, b) = if a == 0 { (0, 0, 0) } else { ((p[0] as u32 * 255 + a / 2) / a, (p[1] as u32 * 255 + a / 2) / a, (p[2] as u32 * 255 + a / 2) / a) };
        p[0] = b.min(255) as u8;
        p[1] = g.min(255) as u8;
        p[2] = r.min(255) as u8;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lower_third() -> Value {
        serde_json::from_str(include_str!("../../wp-core/themes/lower-third.json")).unwrap()
    }

    fn save_png(path: &str, bgra: &[u8], w: u32, h: u32) {
        let mut rgba = bgra.to_vec();
        for p in rgba.chunks_exact_mut(4) {
            p.swap(0, 2);
        }
        image::save_buffer(path, &rgba, w, h, image::ColorType::Rgba8).unwrap();
    }

    #[test]
    fn one_language_fills_both_boxes_with_no_band_left_empty() {
        let mut r = Renderer::new();
        let style = serde_json::json!({ "font": "Noto Sans", "size": 6, "weight": 700, "color": "#ffffff", "align": "center", "valign": "bottom", "autoFit": false });
        let mut theme = serde_json::json!({ "background": { "kind": "transparent" }, "layers": [
            { "kind": "text", "field": "lyrics", "x": 10, "y": 10, "w": 80, "h": 35, "style": style },
            { "kind": "text", "field": "second", "x": 10, "y": 55, "w": 80, "h": 35, "style": style } ] });
        let lowest = |f: &[u8]| (0..540).rev().find(|&y| (0..960).any(|x| f[(y * 960 + x) * 4 + 3] > 0)).unwrap_or(0);
        let one = Content { primary: vec!["Blessed assurance".into()], ..Content::default() };
        // one language: the words reach down into the second language's room
        assert!(lowest(&r.render(&theme, &one, 960, 540, Path::new("/x"))) > 540 * 70 / 100);
        // a box set for one language still wins
        theme["layers"][0]["solo"] = serde_json::json!({ "x": 10, "y": 10, "w": 80, "h": 35 });
        assert!(lowest(&r.render(&theme, &one, 960, 540, Path::new("/x"))) < 540 * 50 / 100);
    }

    #[test]
    fn ovals_and_tilted_layers() {
        let mut r = Renderer::new();
        let one = |l: Value| serde_json::json!({ "background": { "kind": "transparent" }, "layers": [l] });
        let at = |f: &[u8], x: usize, y: usize| f[(y * 960 + x) * 4 + 3];
        let oval = r.render(&one(serde_json::json!({ "kind": "shape", "shape": "oval", "x": 25, "y": 25, "w": 50, "h": 50, "fill": "#ff0000", "border": { "color": "#0000", "width": 0 } })), &Content::default(), 960, 540, Path::new("/x"));
        assert_eq!(at(&oval, 480, 270), 255, "the middle");
        assert_eq!(at(&oval, 245, 140), 0, "its corner stays clear");
        // a wide bar turned a quarter stands up about its own middle
        let bar = r.render(&one(serde_json::json!({ "kind": "shape", "shape": "rect", "turn": 90, "x": 30, "y": 45, "w": 40, "h": 10, "fill": "#ff0000", "border": { "color": "#0000", "width": 0 } })), &Content::default(), 960, 540, Path::new("/x"));
        assert_eq!(at(&bar, 480, 100), 255, "up");
        assert_eq!(at(&bar, 320, 270), 0, "not across");
    }

    #[test]
    fn a_background_picture_is_blurred_darkened_and_without_colour() {
        let dir = std::env::temp_dir().join("wp-render-soft");
        std::fs::create_dir_all(&dir).unwrap();
        // left half red, right half white
        let img = image::RgbImage::from_fn(96, 54, |x, _| if x < 48 { image::Rgb([200, 0, 0]) } else { image::Rgb([255, 255, 255]) });
        img.save(dir.join("halves.png")).unwrap();
        let mut r = Renderer::new();
        let mut draw = |extra: Value| {
            let mut bg = serde_json::json!({ "kind": "image", "image": "media:halves.png", "color": "#000000", "fit": "cover", "dim": 0 });
            for (k, v) in extra.as_object().unwrap() {
                bg[k] = v.clone();
            }
            r.render(&serde_json::json!({ "background": bg, "layers": [] }), &Content::default(), 960, 540, &dir)
        };
        let px = |f: &[u8], x: usize, y: usize| (f[(y * 960 + x) * 4 + 2], f[(y * 960 + x) * 4 + 1], f[(y * 960 + x) * 4]);
        let blurred = px(&draw(serde_json::json!({ "blur": 6 })), 470, 270);
        assert!(blurred.1 > 60 && blurred.1 < 200, "the edge is soft: {blurred:?}");
        let grey = px(&draw(serde_json::json!({ "grey": true })), 100, 270);
        assert!(grey.0 == grey.1 && grey.1 == grey.2 && grey.0 > 20, "{grey:?}");
        let low = draw(serde_json::json!({ "dim": 0.5, "dimHow": "bottom" }));
        assert!(px(&low, 900, 530).0 < 80 && px(&low, 900, 20).0 > 250);
        let edges = draw(serde_json::json!({ "dim": 0.5, "dimHow": "edges" }));
        assert!(px(&edges, 955, 5).0 < 90 && px(&edges, 500, 270).0 > 250);
    }

    #[test]
    fn gradients_and_frosted_glass() {
        let mut r = Renderer::new();
        let theme = serde_json::json!({ "background": { "kind": "gradient", "gradient": { "from": "#ff0000", "to": "#0000ff", "angle": 90 } },
            "layers": [{ "kind": "text", "field": "lyrics", "x": 10, "y": 40, "w": 80, "h": 20,
                "style": { "font": "Noto Sans", "size": 8, "weight": 800, "color": "#ffffff", "align": "center", "valign": "middle", "autoFit": false,
                    "gradient": { "from": "#ffffff", "to": "#ffd000", "angle": 180 },
                    "box": { "mode": "block", "color": "#ffffff40", "padX": 2, "padY": 1, "radius": 0, "blur": 1.5, "animate": true } } }] });
        let f = r.render(&theme, &Content { primary: vec!["Blessed assurance".into()], ..Content::default() }, 960, 540, Path::new("/x"));
        // a gradient box with round corners: the very corner stays clear
        let boxy = serde_json::json!({ "background": { "kind": "transparent" }, "layers": [{ "kind": "shape", "x": 10, "y": 10, "w": 50, "h": 50, "radius": 8, "fill": "#000000", "gradient": { "from": "#ff0000", "to": "#0000ff", "angle": 90 }, "border": { "color": "#0000", "width": 0 } }] });
        let g = r.render(&boxy, &Content::default(), 960, 540, Path::new("/x"));
        assert_eq!(g[(54 * 960 + 96) * 4 + 3], 0, "rounded corner");
        assert_eq!(g[(200 * 960 + 300) * 4 + 3], 255, "inside");
        save_png(&std::env::temp_dir().join("render-gradient.png").to_string_lossy(), &f, 960, 540);
        let px = |x: usize, y: usize| (f[(y * 960 + x) * 4 + 2], f[(y * 960 + x) * 4], f[(y * 960 + x) * 4 + 3]); // r, b, a
        let (lr, lb, _) = px(5, 10);
        let (rr, rb, _) = px(954, 10);
        assert!(lr > 200 && lb < 60 && rb > 200 && rr < 60, "red on the left, blue on the right: {:?} {:?}", (lr, lb), (rr, rb));
        // gradient words: white at the top of the layer turning yellow (less blue) lower down
        let blue_in_words = |y: usize| -> Option<f32> {
            let v: Vec<f32> = (0..960).filter_map(|x| { let p = &f[(y * 960 + x) * 4..]; (p[2] > 230 && p[1] > 200 && p[3] > 250).then_some(p[0] as f32) }).collect();
            (v.len() > 3).then(|| v.iter().sum::<f32>() / v.len() as f32)
        };
        let rows: Vec<(usize, f32)> = (200..340).filter_map(|y| blue_in_words(y).map(|b| (y, b))).collect();
        let (top, bottom) = (rows.first().unwrap().1, rows.last().unwrap().1);
        assert!(top > bottom + 25.0, "letters less blue lower down: top {top}, bottom {bottom}");
    }

    #[test]
    fn brand_references_resolve() {
        let b = Brand::from_settings(Some(r##"["#112233","#ffcc00","#ffffff","#000000"]"##), Some("Ubuntu"), None);
        let t = serde_json::json!({ "background": { "kind": "color", "color": "brand:4" }, "layers": [{ "kind": "shape", "fill": "brand:1/80" }, { "kind": "text", "style": { "font": "brand-heading", "color": "brand:2" } }] });
        let r = b.resolve(&t);
        assert_eq!(r["background"]["color"], "#000000");
        assert_eq!(r["layers"][0]["fill"], "#11223380");
        assert_eq!(r["layers"][1]["style"]["font"], "Ubuntu", "the heading font falls back to the text font");
        assert_eq!(r["layers"][1]["style"]["color"], "#ffcc00");
        assert_ne!(b.key(), Brand::from_settings(None, None, None).key());
    }

    #[test]
    fn colours() {
        assert_eq!(parse_color("#fff").unwrap().to_color_u8().red(), 255);
        assert_eq!(parse_color("#0c0d10db").unwrap().to_color_u8().alpha(), 219);
        assert!(parse_color("red").is_none());
    }

    #[test]
    fn lower_third_with_akan_and_exact_alpha() {
        let mut r = Renderer::new();
        let c = Content {
            primary: vec!["O for a thousand tongues to sing".into(), "My great Redeemer’s praise,".into()],
            second: vec!["Meenya ngyiramá apem matow ndwom".into(), "Meyi mo Pomfò ayɛw,".into()],
            ..Content::default()
        };
        let t = std::time::Instant::now();
        let f = r.render(&lower_third(), &c, 1920, 1080, Path::new("/nonexistent"));
        println!("1080p lower third rendered in {:?}", t.elapsed());
        save_png(&std::env::temp_dir().join("render-lt.png").to_string_lossy(), &f, 1920, 1080);
        let alpha = |x: usize, y: usize| f[(y * 1920 + x) * 4 + 3];
        assert_eq!(alpha(960, 100), 0, "top of the frame is see-through");
        assert!(alpha(30, 1000) > 150, "the band is (mostly) opaque");
        let text_px = f.chunks_exact(4).filter(|p| p[3] > 200 && p[0] > 200 && p[1] > 200 && p[2] > 200).count();
        assert!(text_px > 5000, "white words drawn: {text_px}");
        // blank-style content: nothing at all
        let empty = r.render(&serde_json::json!({ "background": { "kind": "transparent" }, "layers": [] }), &Content::default(), 64, 36, Path::new("/x"));
        assert!(empty.chunks_exact(4).all(|p| p[3] == 0));
    }

    #[test]
    fn box_grows_with_the_words() {
        let mut r = Renderer::new();
        let theme = |mode: &str| {
            serde_json::json!({ "background": { "kind": "transparent" }, "layers": [{ "kind": "text", "field": "lyrics", "x": 5, "y": 60, "w": 90, "h": 30,
                "style": { "font": "Noto Sans", "size": 6, "weight": 700, "color": "#ffffff", "align": "center", "valign": "middle", "lineHeight": 1.2, "autoFit": true, "minSize": 3,
                    "box": { "mode": mode, "color": "#000000ff", "padX": 2, "padY": 1, "radius": 0, "animate": true } } }] })
        };
        let width_of = |f: &[u8]| {
            let row = 810; // a row through the text
            let xs: Vec<usize> = (0..1920).filter(|x| f[(row * 1920 + x) * 4 + 3] > 200).collect();
            xs.last().map(|l| l - xs[0]).unwrap_or(0)
        };
        let short = r.render(&theme("block"), &Content { primary: vec!["The Lord".into()], ..Content::default() }, 1920, 1080, Path::new("/x"));
        let long = r.render(&theme("block"), &Content { primary: vec!["The Lord is my shepherd, I shall not want".into()], ..Content::default() }, 1920, 1080, Path::new("/x"));
        let (ws, wl) = (width_of(&short), width_of(&long));
        println!("box width: short {ws}px, long {wl}px");
        assert!(ws > 200 && wl > ws + 600, "the box follows the words ({ws} vs {wl})");
        assert_eq!(short[(810 * 1920 + 100) * 4 + 3], 0, "outside the box stays clear");
        save_png(&std::env::temp_dir().join("render-box.png").to_string_lossy(), &long, 1920, 1080);
        let lines = r.render(&theme("lines"), &Content { primary: vec!["The Lord is my shepherd".into(), "I shall not want".into()], ..Content::default() }, 1920, 1080, Path::new("/x"));
        save_png(&std::env::temp_dir().join("render-lines.png").to_string_lossy(), &lines, 1920, 1080);
        assert!(lines.chunks_exact(4).filter(|p| p[3] == 255 && p[0] < 10).count() > 20_000, "strips drawn behind the lines");
    }

    #[test]
    fn subtitles_and_alert_bands() {
        let mut r = Renderer::new();
        let c = Content { subtitle: Some("so turn with me to John three sixteen".into()), alert: Some("Car GT-1234-20 is blocking the gate".into()), ..Content::default() };
        let f = r.render(&serde_json::json!({ "background": { "kind": "transparent" }, "layers": [] }), &c, 1920, 1080, Path::new("/x"));
        save_png(&std::env::temp_dir().join("render-bands.png").to_string_lossy(), &f, 1920, 1080);
        assert!(f[(40 * 1920 + 960) * 4 + 3] > 150, "alert band at the top");
        assert!(f[(1000 * 1920 + 960) * 4 + 3] > 120, "subtitle band near the bottom");
    }
}

#[cfg(test)]
mod rich_and_background_tests {
    use super::*;

    #[test]
    fn markers_become_styled_pieces() {
        let s = rich_spans("Praise **Jesus**, {gold}King{/} of *kings* __Amen__");
        let t: Vec<(&str, bool, bool, Option<[u8; 3]>)> = s.iter().map(|p| (p.text.as_str(), p.bold, p.italic, p.color)).collect();
        assert_eq!(t, vec![("Praise ", false, false, None), ("Jesus", true, false, None), (", ", false, false, None), ("King", false, false, Some([255, 215, 0])), (" of ", false, false, None), ("kings", false, true, None), (" Amen", false, false, None)]);
        assert_eq!(rich_spans("{here} stays").iter().map(|p| p.text.clone()).collect::<String>(), "{here} stays");
    }

    fn frame(theme: serde_json::Value, words: &str, dir: &Path) -> Vec<u8> {
        let c = Content { primary: vec![words.to_string()], ..Default::default() };
        Renderer::new().render(&theme, &c, 320, 180, dir)
    }

    #[test]
    fn a_coloured_word_is_drawn_in_its_colour() {
        let theme = serde_json::json!({ "background": { "kind": "color", "color": "#000000" }, "layers": [
            { "kind": "text", "field": "lyrics", "x": 0, "y": 0, "w": 100, "h": 100, "opacity": 1,
              "style": { "font": "Noto Sans", "size": 20, "color": "#ffffff", "align": "center", "valign": "middle", "lineHeight": 1.2, "autoFit": true, "minSize": 4 } } ] });
        let dir = std::env::temp_dir();
        // frames are BGRA: red is the third byte
        let reds = |px: &[u8]| px.chunks(4).filter(|p| p[2] > 180 && p[1] < 60 && p[0] < 60).count();
        assert_eq!(reds(&frame(theme.clone(), "Jesus is King", &dir)), 0);
        assert!(reds(&frame(theme, "Jesus is {red}King{/}", &dir)) > 20, "the word in red");
    }

    #[test]
    fn a_flipped_background_is_mirrored() {
        // a picture: red on the left, blue on the right
        let mut img = Pixmap::new(40, 20).unwrap();
        for (i, p) in img.pixels_mut().iter_mut().enumerate() {
            *p = if i % 40 < 20 { tiny_skia::PremultipliedColorU8::from_rgba(255, 0, 0, 255).unwrap() } else { tiny_skia::PremultipliedColorU8::from_rgba(0, 0, 255, 255).unwrap() };
        }
        let dir = std::env::temp_dir().join(format!("wp-render-bg-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        img.save_png(dir.join("halves.png")).unwrap();
        let theme = |flip: bool| serde_json::json!({ "background": { "kind": "image", "image": "media:halves.png", "fit": "fill", "flipH": flip, "dim": 0 }, "layers": [] });
        // (red, blue) at a point on the left; frames are BGRA
        let left = |px: &[u8]| { let p = &px[(90 * 320 + 40) * 4..(90 * 320 + 40) * 4 + 4]; (p[2], p[0]) };
        let plain = frame(theme(false), "", &dir);
        let flipped = frame(theme(true), "", &dir);
        assert!(left(&plain).0 > 200 && left(&plain).1 < 50, "red on the left as it is");
        assert!(left(&flipped).1 > 200 && left(&flipped).0 < 50, "blue on the left when flipped");
        let _ = std::fs::remove_dir_all(&dir);
    }
}

/// One drawn part of a screen canvas: its own frame (straight BGRA, `w`×`h`) placed at
/// (`x`, `y`) on the screen and blended with what is behind it.
pub struct Part {
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
    pub bgra: Vec<u8>,
    pub opacity: f32,
}

/// A screen canvas as one frame: the background colour, then each part in front of the
/// last (straight BGRA, as `render`).
pub fn compose(width: u32, height: u32, background: &str, parts: &[Part]) -> Vec<u8> {
    let (w, h) = (width as usize, height as usize);
    let mut out = vec![0u8; w * h * 4];
    if let Some(c) = parse_color(background) {
        let (b, g, r, a) = ((c.blue() * 255.0).round() as u8, (c.green() * 255.0).round() as u8, (c.red() * 255.0).round() as u8, (c.alpha() * 255.0).round() as u8);
        for p in out.chunks_exact_mut(4) {
            p.copy_from_slice(&[b, g, r, a]);
        }
    }
    for part in parts {
        if part.bgra.len() != (part.w * part.h * 4) as usize {
            continue;
        }
        let op = (part.opacity.clamp(0.0, 1.0) * 255.0).round() as u32;
        if op == 0 {
            continue;
        }
        let pw = part.w as usize;
        let cols = pw.min(w.saturating_sub(part.x as usize));
        for row in 0..part.h as usize {
            let y = part.y as usize + row;
            if y >= h {
                break;
            }
            let src = &part.bgra[row * pw * 4..(row * pw + cols) * 4];
            let dst = &mut out[(y * w + part.x as usize) * 4..(y * w + part.x as usize + cols) * 4];
            if op == 255 && src.chunks_exact(4).all(|p| p[3] == 255) {
                // a solid row: copied as it is
                dst.copy_from_slice(src);
                continue;
            }
            for (s, d) in src.chunks_exact(4).zip(dst.chunks_exact_mut(4)) {
                let sa = s[3] as u32 * op / 255;
                if sa == 0 {
                    continue;
                }
                if sa == 255 {
                    d.copy_from_slice(s);
                    continue;
                }
                // straight alpha "over", in integers
                let da = d[3] as u32;
                let keep = da * (255 - sa) / 255;
                let oa = sa + keep;
                for k in 0..3 {
                    d[k] = ((s[k] as u32 * sa + d[k] as u32 * keep + oa / 2) / oa).min(255) as u8;
                }
                d[3] = oa.min(255) as u8;
            }
        }
    }
    out
}

#[cfg(test)]
mod two_language_tests {
    use super::*;

    fn slide() -> Content {
        Content { primary: vec!["O for a thousand".into(), "My great Redeemer".into()], second: vec!["Meenya ngyiramá".into(), "Me Pomfo".into()], ..Content::default() }
    }
    fn theme(mode: &str) -> Value {
        serde_json::json!({ "twoLanguages": mode, "layers": [{ "kind": "text", "field": "second", "style": { "color": "#ffd166", "italic": true } }] })
    }

    #[test]
    fn a_long_word_gets_smaller_and_is_not_cut_in_two() {
        let mut r = Renderer::new();
        // rows of the picture with ink: one block of rows is one line
        let mut lines = |text: &str, size: f64| {
            let t = serde_json::json!({ "background": { "kind": "transparent" }, "layers": [{ "kind": "text", "field": "lyrics", "x": 10, "y": 5, "w": 80, "h": 90,
                "style": { "font": "Noto Sans", "size": size, "weight": 700, "color": "#ffffff", "align": "center", "valign": "middle", "lineHeight": 1.3 } }] });
            let f = r.render(&t, &Content { primary: vec![text.into()], ..Content::default() }, 960, 540, Path::new("/x"));
            let ink: Vec<bool> = f.chunks(960 * 4).map(|row| row.chunks(4).any(|p| p[3] > 60)).collect();
            ink.windows(2).filter(|w| !w[0] && w[1]).count()
        };
        // too wide for the box at this size: still one line
        assert_eq!(lines("PROCESSIONAL", 26.0), 1);
        assert_eq!(lines("PROCESSIONAL HYMN", 26.0), 2);
        // endless: broken, not tiny
        assert!(lines("WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW", 20.0) > 1);
    }

    #[test]
    fn room_between_two_languages_moves_the_second_down_and_shrinks_with_the_words() {
        let mut r = Renderer::new();
        let c = Content { primary: vec!["One".into(), "Two".into()], second: vec!["Baako".into(), "Mmienu".into()], ..slide() };
        let mut high = |mode: &str, gap: f64| {
            let t = serde_json::json!({ "twoLanguages": mode, "languageGap": gap, "layers": [] });
            let lines = one_box(&t, &c).unwrap().join("\n");
            let s = serde_json::json!({ "font": "Noto Sans", "lineHeight": 1.2, "secondLook": second_look(&t), "languageGap": gap });
            extent(&r.buffer(1000.0, &lines, &s, 50.0)).1
        };
        // half a letter's height at 50 px: once between the languages, once between two pairs
        for mode in ["together", "lines"] {
            let more = high(mode, 50.0) - high(mode, 0.0);
            assert!((more - 25.0).abs() < 1.5, "{mode}: {more}");
        }
        let t = serde_json::json!({ "twoLanguages": "together", "languageGap": 40, "layers": [] });
        assert!(one_box(&t, &Content { second: vec![], ..c.clone() }).is_none(), "one language: no room to leave");
    }

    #[test]
    fn one_box_puts_both_languages_together_or_line_by_line() {
        let c = slide();
        assert_eq!(one_box(&theme("together"), &c).unwrap(), vec!["O for a thousand", "My great Redeemer", "\u{2063}*{#ffd166}Meenya ngyiramá{/}*", "\u{2063}*{#ffd166}Me Pomfo{/}*"]);
        assert_eq!(one_box(&theme("lines"), &c).unwrap(), vec!["O for a thousand", "\u{2063}*{#ffd166}Meenya ngyiramá{/}*", "My great Redeemer", "\u{2063}*{#ffd166}Me Pomfo{/}*"]);
        assert!(one_box(&theme("boxes"), &c).is_none(), "two boxes, as before");
        // a second language set bold (the first is not): bold in the shared box too
        let mut t = theme("together");
        for l in t["layers"].as_array_mut().unwrap() {
            if l["field"] == "second" {
                l["style"]["weight"] = serde_json::json!(700);
            }
        }
        assert_eq!(one_box(&t, &c).unwrap()[2], "\u{2063}***{#ffd166}Meenya ngyiramá{/}***");
        // a song in one language: just its lines, in the same box
        assert!(one_box(&theme("together"), &Content { second: vec![], ..slide() }).is_none());
        // older themes
        assert_eq!(two_languages(&serde_json::json!({ "pairLines": true })), "lines");
        assert_eq!(two_languages(&serde_json::json!({})), "boxes");
    }

    #[test]
    fn the_second_language_keeps_its_look_in_the_shared_box() {
        let spans = rich_spans("*{#ffd166}Me Pomfo{/}*");
        assert_eq!(spans.len(), 1);
        assert!(spans[0].italic);
        assert_eq!(spans[0].color, Some([0xff, 0xd1, 0x66]));
    }

    #[test]
    fn the_second_languages_size_and_font_are_drawn_in_the_shared_box() {
        // the same words in both languages: the second line's inked width shows its size
        let width_of_second = |paired: Option<i64>, font: Option<&str>| {
            let mut second = serde_json::json!({ "color": "#ff0000", "italic": false, "weight": 400 });
            if let Some(f) = font {
                second["font"] = f.into();
            }
            let mut t = serde_json::json!({ "twoLanguages": "together", "background": { "kind": "color", "color": "#000000" }, "layers": [
                { "kind": "text", "field": "lyrics", "x": 5, "y": 5, "w": 90, "h": 90, "style": { "font": "Noto Sans", "size": 6, "weight": 400, "color": "#ffffff", "align": "left" } },
                { "kind": "text", "field": "second", "x": 5, "y": 60, "w": 90, "h": 30, "style": second } ] });
            if let Some(p) = paired {
                t["pairedSize"] = p.into();
            }
            let c = Content { primary: vec!["Hallelujah Amen".into()], second: vec!["Hallelujah Amen".into()], ..Content::default() };
            let f = Renderer::new().render(&t, &c, 1280, 720, Path::new("."));
            // red = the second language, white = the first (BGRA)
            let span = |red: bool| {
                let xs: Vec<usize> = f.chunks(4).enumerate().filter(|(_, p)| p[2] > 200 && (p[1] > 200) != red).map(|(i, _)| i % 1280).collect();
                (xs.iter().max().unwrap() - xs.iter().min().unwrap()) as f32
            };
            span(true) / span(false)
        };
        let near = |a: f32, b: f32| (a - b).abs() < 0.03;
        assert!(near(width_of_second(Some(100), None), 1.0));
        assert!(near(width_of_second(Some(60), None), 0.6), "its own size");
        assert!(near(width_of_second(None, None), 0.86), "86 % when the theme does not say, as on the screens");
        // a wide font this computer has (none of them: the size alone is checked)
        let r = Renderer::new();
        let wide = ["DejaVu Sans Mono", "Courier New", "Consolas"].into_iter().find(|n| r.fonts.db().faces().any(|f| f.families.iter().any(|(x, _)| x == n)));
        if let Some(f) = wide {
            assert!(!near(width_of_second(Some(100), Some(f)), 1.0), "its own font ({f})");
        }
    }
}

#[cfg(test)]
mod compose_tests {
    use super::*;

    #[test]
    fn parts_stack_in_order_and_blend() {
        let red = vec![0u8, 0, 255, 255].repeat(4); // 2×2, BGRA
        let half_blue = vec![255u8, 0, 0, 255].repeat(4);
        let f = compose(4, 2, "#000000", &[Part { x: 0, y: 0, w: 2, h: 2, bgra: red, opacity: 1.0 }, Part { x: 1, y: 0, w: 2, h: 2, bgra: half_blue, opacity: 0.5 }]);
        let px = |x: usize, y: usize| &f[(y * 4 + x) * 4..][..4];
        assert_eq!(px(0, 0), &[0, 0, 255, 255], "red alone");
        let near = |a: &[u8], b: [u8; 4]| a.iter().zip(b).all(|(x, y)| (*x as i16 - y as i16).abs() <= 1);
        assert!(near(px(1, 0), [128, 0, 128, 255]), "half blue over red: {:?}", px(1, 0));
        assert!(near(px(2, 0), [128, 0, 0, 255]), "half blue over black: {:?}", px(2, 0));
        assert_eq!(px(3, 0), &[0, 0, 0, 255], "the background");
    }

    #[test]
    fn a_chorus_has_its_own_look() {
        let mut r = Renderer::new();
        let theme = serde_json::json!({ "background": { "kind": "color", "color": "#000000" },
            "sections": { "chorus": { "scale": 150, "color": "#ff0000", "indent": 40, "align": "left", "uppercase": true } },
            "layers": [{ "kind": "text", "field": "lyrics", "x": 5, "y": 30, "w": 90, "h": 40,
                "style": { "font": "Noto Sans", "size": 6, "minSize": 3, "weight": 400, "color": "#ffffff", "align": "left", "valign": "middle", "autoFit": false } }] });
        let mut draw = |section: &str| r.render(&theme, &Content { primary: vec!["my story".into()], section: Some(section.into()), ..Content::default() }, 960, 540, Path::new("/x"));
        // the inked area: leftmost column and height, and whether any of it is white
        let look = |f: &[u8]| {
            let (mut x0, mut y0, mut y1, mut white) = (960, 540, 0, false);
            for (i, p) in f.chunks_exact(4).enumerate() {
                if p[2] > 128 {
                    let (x, y) = (i % 960, i / 960);
                    x0 = x0.min(x);
                    y0 = y0.min(y);
                    y1 = y1.max(y);
                    white |= p[0] > 128;
                }
            }
            (x0, y1 - y0, white)
        };
        let (verse, chorus) = (look(&draw("Verse 1")), look(&draw("Chorus 2")));
        assert!(verse.2 && !chorus.2, "red in the chorus only");
        assert!(chorus.0 > verse.0 + 350, "set in: {verse:?} {chorus:?}");
        assert!(chorus.1 > verse.1, "larger: {verse:?} {chorus:?}");
        // one box: the chorus colours its second language too
        let both = serde_json::json!({ "twoLanguages": "together", "sections": { "chorus": { "color2": "#00ff00" } }, "layers": [] });
        let c = Content { primary: vec!["a".into()], second: vec!["b".into()], section: Some("Chorus".into()), ..Content::default() };
        assert!(one_box(&both, &c).unwrap()[1].contains("{#00ff00}"));
    }

    #[test]
    fn a_drawn_background_shows_its_picture_and_the_app_fonts_are_here() {
        // a small red PNG
        let red = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEUlEQVR4XmP8z4AATEhsPBwAM9EBB8XE3yEAAAAASUVORK5CYII=";
        let theme = serde_json::json!({ "background": { "kind": "art", "art": { "key": "glow", "colors": [], "pace": 1 }, "color": "#000000", "image": red, "fit": "cover", "dim": 0 }, "layers": [] });
        let mut r = Renderer::new();
        let px = r.render(&theme, &Content::default(), 16, 9, Path::new("."));
        assert_eq!(&px[..4], &[0, 0, 255, 255], "the picture, not black");
        for f in ["Fira Sans Condensed", "Noto Serif", "Montserrat", "EB Garamond", "Anton", "Great Vibes"] {
            assert!(r.fonts.db().faces().any(|x| x.families.iter().any(|(n, _)| n == f)), "{f}");
        }
    }
}

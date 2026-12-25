//! Lyric translation and romanization through Google Translate's public endpoint.
//!
//! Only used when the listener turns it on: the lines of the song are sent, nothing else.
//! The address is fixed, redirects are off, and nothing is stored.

use serde::Serialize;
use std::io::Read;
use std::time::Duration;

const ENDPOINT: &str = "https://translate.googleapis.com/translate_a/single";
const MAX_LINES: usize = 400;
const MAX_LINE: usize = 1000;
/// Characters per request; longer songs are sent in parts.
const PART: usize = 1500;
const MAX_BODY: u64 = 1024 * 1024;

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Translation {
    /// The song's language as detected, e.g. "ja".
    pub language: String,
    /// One per line asked for; empty where there is none.
    pub translated: Vec<String>,
    pub romanized: Vec<String>,
}

pub fn translate(lines: &[String], target: &str) -> Result<Translation, String> {
    let valid = (2..=8).contains(&target.len()) && target.bytes().all(|b| b.is_ascii_alphabetic() || b == b'-');
    if !valid || lines.is_empty() || lines.len() > MAX_LINES || lines.iter().any(|line| line.len() > MAX_LINE) {
        return Err("Invalid lyrics".into());
    }
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(10)).redirects(0).build();
    let mut out = Translation { language: String::new(), translated: Vec::new(), romanized: Vec::new() };
    for part in parts(lines) {
        let response = agent
            .post(ENDPOINT)
            .send_form(&[("client", "gtx"), ("sl", "auto"), ("tl", target), ("dt", "t"), ("dt", "rm"), ("q", &joined(part))])
            .map_err(|_| "Translation unavailable")?;
        let mut body = String::new();
        response.into_reader().take(MAX_BODY).read_to_string(&mut body).map_err(|_| "Translation unavailable")?;
        let root: serde_json::Value = serde_json::from_str(&body).map_err(|_| "Translation unavailable")?;
        let (language, translated, romanized) = parse(&root, part.len()).ok_or("Translation unavailable")?;
        if out.language.is_empty() {
            out.language = language;
        }
        out.translated.extend(translated);
        out.romanized.extend(romanized);
    }
    Ok(out)
}

/// Lines are separated by a bar on its own line: it comes back untouched in both the
/// translation and the romanization, where plain line breaks are lost.
fn joined(lines: &[String]) -> String {
    lines.iter().map(|line| line.replace(['|', '\n', '\r'], " ")).collect::<Vec<_>>().join("\n|\n")
}

fn parts(lines: &[String]) -> Vec<&[String]> {
    let mut out = Vec::new();
    let mut start = 0;
    let mut size = 0;
    for (at, line) in lines.iter().enumerate() {
        let length = line.chars().count() + 3;
        if at > start && size + length > PART {
            out.push(&lines[start..at]);
            start = at;
            size = 0;
        }
        size += length;
    }
    out.push(&lines[start..]);
    out
}

/// `[[[translated, original, …], …, [null, null, _, romanized]], _, language, …]`
fn parse(root: &serde_json::Value, count: usize) -> Option<(String, Vec<String>, Vec<String>)> {
    let sentences = root.get(0)?.as_array()?;
    let text: String = sentences.iter().filter_map(|s| s.get(0)?.as_str()).collect();
    let roman: String = sentences.iter().filter_map(|s| s.get(3)?.as_str()).collect();
    let language = root.get(2)?.as_str()?.to_owned();
    Some((language, split(&text, count), split(&roman, count)))
}

/// Text that no longer lines up with the song is dropped rather than shown on wrong lines.
fn split(text: &str, count: usize) -> Vec<String> {
    let lines: Vec<String> = text.split('|').map(|line| line.trim().to_owned()).collect();
    if lines.len() == count { lines } else { vec![String::new(); count] }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_translation_and_romanization_line_by_line() {
        let root = serde_json::json!([[
            ["An old pond\n|\n", "古池や\n|\n", null, null, 3], ["A frog jumps in", "蛙飛び込む", null, null, 3],
            [null, null, null, "Furuike ya\n|\nkaeru tobikomu"]
        ], null, "ja"]);
        let (language, translated, romanized) = parse(&root, 2).unwrap();
        assert_eq!(language, "ja");
        assert_eq!(translated, ["An old pond", "A frog jumps in"]);
        assert_eq!(romanized, ["Furuike ya", "kaeru tobikomu"]);
        let (_, shifted, _) = parse(&root, 3).unwrap();
        assert_eq!(shifted, ["", "", ""]);
        assert!(parse(&serde_json::json!({}), 1).is_none());
    }

    #[test]
    fn splits_long_songs_and_keeps_bars_out_of_lines() {
        let lines: Vec<String> = (0..40).map(|n| format!("{n} {}", "x".repeat(100))).collect();
        let found = parts(&lines);
        assert!(found.len() > 1);
        assert_eq!(found.iter().map(|part| part.len()).sum::<usize>(), 40);
        assert_eq!(joined(&["a|b".into(), "c\nd".into()]), "a b\n|\nc d");
        assert!(translate(&["x".into()], "en&q=1").is_err());
        assert!(translate(&[], "en").is_err());
    }

    #[test]
    #[ignore = "network"]
    fn live_translation() {
        let lines = ["古池や", "蛙飛び込む", "水の音"].map(String::from);
        let found = translate(&lines, "en").unwrap();
        assert_eq!(found.language, "ja");
        assert!(found.translated.iter().chain(&found.romanized).all(|line| !line.is_empty()));
    }
}

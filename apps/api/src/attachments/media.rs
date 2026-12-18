use std::{fmt::Write, ops::Range};

use axum::http::{HeaderMap, header};

use crate::error::{ApiError, Result};

pub(super) const BINARY: &str = "application/octet-stream";

pub(super) fn file_name(name: &str) -> Result<&str> {
    let name = name.trim();
    if !(1..=255).contains(&name.len())
        || matches!(name, "." | "..")
        || name.contains(['/', '\\'])
        || name.chars().any(|ch| {
            ch.is_control() || matches!(ch, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
    {
        return Err(ApiError::invalid(
            "Choose a valid file name of up to 255 bytes.",
        ));
    }
    Ok(name)
}

// Never echo a client-supplied MIME type. Only known passive media with a
// matching file signature can be served inline. SVG and documents must download.
pub(super) fn mime_type(headers: &HeaderMap, data: &[u8]) -> &'static str {
    let kind = headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    match kind.as_str() {
        "image/png" if data.starts_with(b"\x89PNG\r\n\x1a\n") => "image/png",
        "image/jpeg" | "image/jpg" if data.starts_with(b"\xff\xd8\xff") => "image/jpeg",
        "image/gif" if data.starts_with(b"GIF87a") || data.starts_with(b"GIF89a") => "image/gif",
        "image/webp" if data.starts_with(b"RIFF") && data.get(8..12) == Some(b"WEBP") => {
            "image/webp"
        }
        "image/avif" if data.get(4..12) == Some(b"ftypavif") => "image/avif",
        "audio/wav" | "audio/x-wav"
            if data.starts_with(b"RIFF") && data.get(8..12) == Some(b"WAVE") =>
        {
            "audio/wav"
        }
        "audio/mpeg" | "audio/mp3"
            if data.starts_with(b"ID3")
                || matches!(data, [0xff, second, ..] if second & 0xe0 == 0xe0) =>
        {
            "audio/mpeg"
        }
        "audio/ogg" if data.starts_with(b"OggS") => "audio/ogg",
        "video/ogg" if data.starts_with(b"OggS") => "video/ogg",
        "audio/webm" if data.starts_with(b"\x1a\x45\xdf\xa3") => "audio/webm",
        "video/webm" if data.starts_with(b"\x1a\x45\xdf\xa3") => "video/webm",
        "audio/mp4" | "audio/x-m4a" if data.get(4..8) == Some(b"ftyp") => "audio/mp4",
        "video/mp4" if data.get(4..8) == Some(b"ftyp") => "video/mp4",
        "video/quicktime" if data.get(4..8) == Some(b"ftyp") => "video/quicktime",
        _ => BINARY,
    }
}

pub(super) fn disposition(name: &str, inline: bool) -> String {
    let mode = if inline { "inline" } else { "attachment" };
    let mut fallback = String::new();
    let mut encoded = String::new();
    for byte in name.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            fallback.push(byte as char);
            encoded.push(byte as char);
        } else {
            fallback.push(if byte == b' ' { ' ' } else { '_' });
            let _ = write!(encoded, "%{byte:02X}");
        }
    }
    format!("{mode}; filename=\"{fallback}\"; filename*=UTF-8''{encoded}")
}

// A single HTTP byte range is enough for native audio and video seeking.
pub(super) fn byte_range(value: &str, size: usize) -> Option<Range<usize>> {
    let (start, end) = value.strip_prefix("bytes=")?.trim().split_once('-')?;
    if start.is_empty() {
        let suffix = end.parse::<usize>().ok()?;
        return (suffix > 0).then(|| size.saturating_sub(suffix)..size);
    }
    let start = start.parse::<usize>().ok()?;
    let end = if end.is_empty() {
        size
    } else {
        end.parse::<usize>().ok()?.saturating_add(1).min(size)
    };
    (start < end).then_some(start..end)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preview_types_require_a_known_signature() {
        for (kind, sample, expected) in [
            (
                "video/webm;codecs=vp9",
                &b"\x1a\x45\xdf\xa3"[..],
                "video/webm",
            ),
            ("audio/webm; codecs=opus", b"\x1a\x45\xdf\xa3", "audio/webm"),
            ("video/mp4", b"\0\0\0\x18ftypisom", "video/mp4"),
            ("audio/mp4", b"\0\0\0\x18ftypM4A ", "audio/mp4"),
            ("audio/mpeg", b"ID3", "audio/mpeg"),
            ("audio/wav", b"RIFF1234WAVE", "audio/wav"),
            ("image/webp", b"RIFF1234WEBP", "image/webp"),
            ("image/jpeg", b"\xff\xd8\xff", "image/jpeg"),
            ("image/svg+xml", b"<svg/>", BINARY),
            ("image/png", b"<html></html>", BINARY),
            ("video/mp4", b"video", BINARY),
        ] {
            let mut headers = HeaderMap::new();
            headers.insert(header::CONTENT_TYPE, kind.parse().unwrap());
            assert_eq!(mime_type(&headers, sample), expected);
        }
    }

    #[test]
    fn seek_ranges_are_bounded_and_inclusive() {
        assert_eq!(byte_range("bytes=0-0", 5), Some(0..1));
        assert_eq!(byte_range("bytes=2-100", 5), Some(2..5));
        assert_eq!(byte_range("bytes=3-", 5), Some(3..5));
        assert_eq!(byte_range("bytes=-8", 5), Some(0..5));
        for invalid in [
            "bytes=-0",
            "bytes=3-1",
            "bytes=1-2,4-5",
            "bytes=5-",
            "bytes=-",
            "units=3-4",
        ] {
            assert!(byte_range(invalid, 5).is_none());
        }
    }
}

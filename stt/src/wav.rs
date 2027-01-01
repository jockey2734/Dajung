//! WAV reading: the browser sends 16 kHz mono 16-bit PCM WAV and nothing else (ADR-046).
//!
//! WAV 읽기: 브라우저는 16kHz 모노 16비트 PCM WAV만 보낸다 (ADR-046).

pub const SAMPLE_RATE: u32 = 16_000;

#[derive(Debug, PartialEq)]
pub enum WavError {
    NotWav,
    Format(String),
    NoData,
    TooLong { seconds: f32, max: f32 },
}

impl std::fmt::Display for WavError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            WavError::NotWav => write!(f, "not a WAV file"),
            WavError::Format(s) => write!(f, "unsupported WAV format: {s} (need 16 kHz mono 16-bit PCM)"),
            WavError::NoData => write!(f, "WAV has no audio data"),
            WavError::TooLong { seconds, max } => write!(f, "audio is {seconds:.1} s, the limit is {max:.0} s"),
        }
    }
}

fn u16_at(b: &[u8], i: usize) -> Option<u16> {
    b.get(i..i + 2).map(|s| u16::from_le_bytes([s[0], s[1]]))
}

fn u32_at(b: &[u8], i: usize) -> Option<u32> {
    b.get(i..i + 4).map(|s| u32::from_le_bytes([s[0], s[1], s[2], s[3]]))
}

/// Samples in [-1, 1] from a 16 kHz mono 16-bit PCM WAV, refusing anything longer than `max_seconds`.
///
/// 16kHz 모노 16비트 PCM WAV를 [-1, 1] 샘플로 바꾼다. `max_seconds`보다 길면 거절한다.
pub fn read_pcm16_mono(b: &[u8], max_seconds: f32) -> Result<Vec<f32>, WavError> {
    if b.len() < 12 || &b[0..4] != b"RIFF" || &b[8..12] != b"WAVE" {
        return Err(WavError::NotWav);
    }
    let mut fmt_ok = false;
    let mut i = 12;
    while i + 8 <= b.len() {
        let id = &b[i..i + 4];
        let n = u32_at(b, i + 4).ok_or(WavError::NotWav)? as usize;
        let body = i + 8;
        if id == b"fmt " {
            let tag = u16_at(b, body).ok_or(WavError::NotWav)?;
            let channels = u16_at(b, body + 2).ok_or(WavError::NotWav)?;
            let rate = u32_at(b, body + 4).ok_or(WavError::NotWav)?;
            let bits = u16_at(b, body + 14).ok_or(WavError::NotWav)?;
            if tag != 1 || channels != 1 || rate != SAMPLE_RATE || bits != 16 {
                return Err(WavError::Format(format!("tag {tag}, {channels} ch, {rate} Hz, {bits} bit")));
            }
            fmt_ok = true;
        } else if id == b"data" {
            if !fmt_ok {
                return Err(WavError::Format("data before fmt".into()));
            }
            // A streamed WAV may give a data size past the end: read what is there.
            // 스트리밍으로 만든 WAV는 data 크기가 파일 끝을 넘을 수 있다: 있는 만큼 읽는다.
            let end = body.saturating_add(n).min(b.len());
            let samples = (end - body) / 2;
            if samples == 0 {
                return Err(WavError::NoData);
            }
            let seconds = samples as f32 / SAMPLE_RATE as f32;
            if seconds > max_seconds {
                return Err(WavError::TooLong { seconds, max: max_seconds });
            }
            return Ok(b[body..body + samples * 2]
                .chunks_exact(2)
                .map(|c| i16::from_le_bytes([c[0], c[1]]) as f32 / 32768.0)
                .collect());
        }
        i = body.saturating_add(n).saturating_add(n & 1);
    }
    Err(WavError::NoData)
}

#[cfg(test)]
pub fn make_wav(samples: &[i16], rate: u32, channels: u16) -> Vec<u8> {
    let data_len = (samples.len() * 2) as u32;
    let mut v = Vec::new();
    v.extend_from_slice(b"RIFF");
    v.extend_from_slice(&(36 + data_len).to_le_bytes());
    v.extend_from_slice(b"WAVEfmt ");
    v.extend_from_slice(&16u32.to_le_bytes());
    v.extend_from_slice(&1u16.to_le_bytes());
    v.extend_from_slice(&channels.to_le_bytes());
    v.extend_from_slice(&rate.to_le_bytes());
    v.extend_from_slice(&(rate * 2 * channels as u32).to_le_bytes());
    v.extend_from_slice(&(2 * channels).to_le_bytes());
    v.extend_from_slice(&16u16.to_le_bytes());
    v.extend_from_slice(b"data");
    v.extend_from_slice(&data_len.to_le_bytes());
    for s in samples {
        v.extend_from_slice(&s.to_le_bytes());
    }
    v
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_valid_wav() {
        let w = make_wav(&[0, 16384, -32768], 16_000, 1);
        assert_eq!(read_pcm16_mono(&w, 60.0).unwrap(), vec![0.0, 0.5, -1.0]);
    }

    #[test]
    fn refuses_other_formats() {
        assert_eq!(read_pcm16_mono(b"not audio at all", 60.0), Err(WavError::NotWav));
        assert!(matches!(read_pcm16_mono(&make_wav(&[0; 10], 44_100, 1), 60.0), Err(WavError::Format(_))));
        assert!(matches!(read_pcm16_mono(&make_wav(&[0; 10], 16_000, 2), 60.0), Err(WavError::Format(_))));
    }

    #[test]
    fn refuses_empty_and_too_long() {
        assert_eq!(read_pcm16_mono(&make_wav(&[], 16_000, 1), 60.0), Err(WavError::NoData));
        let two_s = vec![0i16; 32_000];
        assert!(matches!(read_pcm16_mono(&make_wav(&two_s, 16_000, 1), 1.0), Err(WavError::TooLong { .. })));
    }

    #[test]
    fn tolerates_data_size_past_end() {
        let mut w = make_wav(&[100, 200], 16_000, 1);
        let n = w.len();
        w[n - 8..n - 4].copy_from_slice(&u32::MAX.to_le_bytes());
        assert_eq!(read_pcm16_mono(&w, 60.0).unwrap().len(), 2);
    }
}

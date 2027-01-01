// Recorded audio → the one format the stt service takes: 16 kHz mono 16-bit PCM WAV
// (ADR-046). Browsers record at their own rate (usually 48 kHz) and iPhone Safari may not
// honour a 16 kHz AudioContext, so the rate is lowered here, by hand.
// 녹음 → stt 서비스가 받는 단 하나의 형식: 16kHz 모노 16비트 PCM WAV (ADR-046). 브라우저는
// 제 빈도(보통 48kHz)로 녹음하고 아이폰 Safari는 16kHz AudioContext를 따르지 않을 수 있어
// 빈도는 여기서 직접 낮춘다.

export const STT_SAMPLE_RATE = 16_000;

// Joins the chunks the recorder collected into one buffer.
// 녹음기가 모은 조각을 한 버퍼로 잇는다.
export function joinChunks(chunks: Float32Array[]): Float32Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

// Lowers the sample rate by averaging each output sample's span of input samples: a box
// filter, enough to keep speech clear of the worst aliasing without a DSP library.
// 출력 표본마다 그 구간의 입력 표본을 평균해 빈도를 낮춘다(상자 필터). DSP 라이브러리 없이
// 말소리가 심하게 겹쳐 들리는 것은 막는다.
export function downsample(input: Float32Array, fromRate: number, toRate = STT_SAMPLE_RATE): Float32Array {
  if (fromRate === toRate) return input;
  if (fromRate < toRate) throw new Error(`cannot raise ${fromRate} Hz to ${toRate} Hz`);
  const ratio = fromRate / toRate;
  const length = Math.floor(input.length / ratio);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    out[i] = end > start ? sum / (end - start) : 0;
  }
  return out;
}

// 16-bit PCM WAV bytes of mono samples in [-1, 1] (values outside are clipped).
// [-1, 1] 모노 표본의 16비트 PCM WAV 바이트 (범위 밖은 잘라 낸다).
export function encodeWav(samples: Float32Array, rate = STT_SAMPLE_RATE): ArrayBuffer {
  const dataBytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const text = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits
  text(36, "data");
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

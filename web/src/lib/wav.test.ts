import { describe, expect, it } from "vitest";
import { downsample, encodeWav, joinChunks, STT_SAMPLE_RATE } from "./wav";

describe("wav", () => {
  it("joins chunks in order", () => {
    const out = joinChunks([new Float32Array([1, 2]), new Float32Array([3])]);
    expect(Array.from(out)).toEqual([1, 2, 3]);
  });

  it("averages 48 kHz down to 16 kHz (3 → 1)", () => {
    const out = downsample(new Float32Array([0.3, 0.3, 0.3, -0.6, 0, 0]), 48_000);
    expect(out.length).toBe(2);
    expect(out[0]).toBeCloseTo(0.3);
    expect(out[1]).toBeCloseTo(-0.2);
  });

  it("keeps 16 kHz as is and refuses to raise the rate", () => {
    const same = new Float32Array([0.1, 0.2]);
    expect(downsample(same, STT_SAMPLE_RATE)).toBe(same);
    expect(() => downsample(same, 8_000)).toThrow();
  });

  it("handles 44.1 kHz (not a whole ratio)", () => {
    const out = downsample(new Float32Array(44_100).fill(0.5), 44_100);
    expect(out.length).toBe(16_000);
    expect(out[15_999]).toBeCloseTo(0.5);
  });

  it("writes a 16 kHz mono 16-bit WAV header the stt service accepts", () => {
    const buffer = encodeWav(new Float32Array([0, 1, -1, 2]));
    const view = new DataView(buffer);
    const tag = (at: number) => String.fromCharCode(...new Uint8Array(buffer, at, 4));
    expect(tag(0)).toBe("RIFF");
    expect(tag(8)).toBe("WAVE");
    expect(tag(12)).toBe("fmt ");
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(tag(36)).toBe("data");
    expect(view.getUint32(40, true)).toBe(8);
    expect(buffer.byteLength).toBe(52);
    expect(view.getInt16(44, true)).toBe(0);
    expect(view.getInt16(46, true)).toBe(32767);
    expect(view.getInt16(48, true)).toBe(-32768);
    expect(view.getInt16(50, true)).toBe(32767); // clipped
  });
});

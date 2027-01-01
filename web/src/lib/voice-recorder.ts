// Microphone recording for voice input (ADR-046): getUserMedia → AudioWorklet → a 16 kHz
// mono WAV. Nothing is kept after `stop` or `cancel`: the microphone is released at once
// (the browser's recording mark goes away) and the samples live only in the returned Blob.
// 음성 입력용 마이크 녹음 (ADR-046): getUserMedia → AudioWorklet → 16kHz 모노 WAV.
// `stop`·`cancel` 뒤에는 아무것도 남지 않는다: 마이크를 바로 놓아 브라우저의 녹음 표시가
// 꺼지고, 표본은 돌려준 Blob 안에만 있다.

import { downsample, encodeWav, joinChunks } from "@/lib/wav";

export const WORKLET_URL = "/worklets/pcm-capture.js";

export type RecorderErrorKind = "unsupported" | "denied" | "no-device" | "failed";

export class RecorderError extends Error {
  constructor(
    readonly kind: RecorderErrorKind,
    message: string,
  ) {
    super(message);
  }
}

export type Recording = {
  // Ends the recording and returns the WAV.
  // 녹음을 끝내고 WAV를 돌려준다.
  stop: () => Promise<Blob>;
  // Ends the recording and throws the audio away.
  // 녹음을 끝내고 소리를 버린다.
  cancel: () => void;
};

function errorKind(error: unknown): RecorderErrorKind {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "no-device";
  return "failed";
}

export async function startRecording(): Promise<Recording> {
  if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
    throw new RecorderError("unsupported", "이 브라우저는 음성 입력을 지원하지 않습니다.");
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (error) {
    throw new RecorderError(errorKind(error), String(error));
  }

  const context = new AudioContext();
  const release = () => {
    stream.getTracks().forEach((track) => track.stop());
    void context.close().catch(() => {});
  };
  const chunks: Float32Array[] = [];
  let node: AudioWorkletNode;
  try {
    await context.audioWorklet.addModule(WORKLET_URL);
    const source = context.createMediaStreamSource(stream);
    node = new AudioWorkletNode(context, "pcm-capture");
    node.port.onmessage = (event: MessageEvent<Float32Array>) => chunks.push(event.data);
    source.connect(node);
    // Some browsers only run a worklet that reaches the output; it outputs silence.
    // 출력에 닿아야 처리기를 돌리는 브라우저가 있다. 처리기는 무음을 내보낸다.
    node.connect(context.destination);
    if (context.state === "suspended") await context.resume();
  } catch (error) {
    release();
    throw new RecorderError("failed", String(error));
  }

  let done = false;
  const finish = () => {
    done = true;
    node.port.onmessage = null;
    node.disconnect();
    release();
  };
  return {
    stop: async () => {
      if (done) throw new RecorderError("failed", "recording already ended");
      const rate = context.sampleRate;
      finish();
      const wav = encodeWav(downsample(joinChunks(chunks), rate));
      return new Blob([wav], { type: "audio/wav" });
    },
    cancel: () => {
      if (!done) finish();
      chunks.length = 0;
    },
  };
}

// AudioWorklet processor for voice input (ADR-046): hands each block of microphone samples
// (first channel) to the page. It runs on the browser's audio thread, so recording never
// stutters while the page is busy. Plain JS: the browser loads this file by URL.
// 음성 입력용 AudioWorklet 처리기 (ADR-046): 마이크 표본 묶음(첫 채널)을 페이지로 넘긴다.
// 브라우저의 오디오 스레드에서 돌아 페이지가 바빠도 녹음이 끊기지 않는다. 브라우저가 주소로
// 읽는 파일이라 일반 JS다.
class PcmCapture extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel && channel.length > 0) {
      // Copy: the engine reuses the input buffer for the next block.
      // 복사한다: 엔진이 다음 묶음에 같은 버퍼를 다시 쓴다.
      this.port.postMessage(channel.slice(0));
    }
    return true;
  }
}

registerProcessor("pcm-capture", PcmCapture);

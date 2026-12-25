/** What the speech model reads: 16 kHz mono. */
export const SAMPLE_RATE = 16_000;

/** Averages a recording down to 16 kHz. Browsers record at 44.1 or 48 kHz whatever they are asked for. */
export function downsample(chunks: Float32Array[], rate: number): Float32Array {
  const step = rate / SAMPLE_RATE;
  const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const input = new Float32Array(length);
  let at = 0;
  for (const chunk of chunks) {
    input.set(chunk, at);
    at += chunk.length;
  }
  if (step <= 1) return input;
  return Float32Array.from({ length: Math.floor(length / step) }, (_, i) => {
    const from = Math.floor(i * step);
    const to = Math.floor((i + 1) * step);
    let sum = 0;
    for (let j = from; j < to; j++) sum += input[j]!;
    return sum / (to - from);
  });
}

/** 16-bit mono WAV, the one format the voice server reads. */
export function encodeWav(samples: Float32Array): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => {
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample)) * 0x7fff, true);
  });
  return new Blob([view], { type: "audio/wav" });
}

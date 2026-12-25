import assert from "node:assert/strict";
import test from "node:test";
import { MELS, decode, melSpectrogram, readWav, vocabularyTree } from "./voice-ears.mjs";

const RATE = 16_000;
const tone = (hz, seconds) =>
  Float32Array.from({ length: RATE * seconds }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / RATE));

test("a spectrogram has a frame every 10 ms and peaks where the tone is", () => {
  const loudest = (hz) => {
    const { data, frames } = melSpectrogram(tone(hz, 0.5));
    assert.equal(frames, 49);
    assert.equal(data.length, MELS * frames);
    const column = Array.from({ length: MELS }, (_, m) => data[m * frames + 20]);
    return column.indexOf(Math.max(...column));
  };
  assert.ok(loudest(300) < loudest(1000));
  assert.ok(loudest(1000) < loudest(4000));
});

test("the fast transform agrees with the definition", () => {
  const samples = Float32Array.from({ length: 320 }, (_, i) => Math.sin(i * i * 0.013));
  const windowed = samples.map((x, n) => x * (0.5 - 0.5 * Math.cos((2 * Math.PI * n) / 320)));
  let energy = 0;
  const [top, mel] = [8000, MELS - 1];
  const hz = (i) => 700 * (10 ** ((2595 * Math.log10(1 + top / 700) * i) / (MELS + 1) / 2595) - 1);
  for (let k = 0; k <= 160; k++) {
    let [re, im] = [0, 0];
    for (let n = 0; n < 320; n++) {
      re += windowed[n] * Math.cos((2 * Math.PI * k * n) / 320);
      im -= windowed[n] * Math.sin((2 * Math.PI * k * n) / 320);
    }
    const rise = (k * 50 - hz(mel)) / (hz(mel + 1) - hz(mel));
    const fall = (hz(mel + 2) - k * 50) / (hz(mel + 2) - hz(mel + 1));
    energy += Math.max(0, Math.min(rise, fall)) * (re * re + im * im);
  }
  assert.ok(Math.abs(melSpectrogram(samples).data[mel] - Math.log(energy)) < 1e-4);
});

test("silence shorter than a window is no frames", () => {
  assert.equal(melSpectrogram(new Float32Array(100)).frames, 0);
});

test("only the WAV the page sends is read", () => {
  assert.throws(() => readWav(new ArrayBuffer(10)), /WAV/);
  assert.throws(() => readWav(new ArrayBuffer(100)), /WAV/);
});

const LETTERS = ["▁", "a", "e", "l", "i", "n", "o", "<blk>"];
/** Frames of log-likelihoods: each names the letters it could be, the rest are next to impossible. */
const frames = (...heard) =>
  Float32Array.from(heard.flatMap((could) => LETTERS.map((letter) => Math.log(could[letter] ?? 1e-6))));
const none = { "<blk>": 0.99 };

test("repeats collapse unless a blank parts them", () => {
  const scores = frames({ l: 0.9 }, { l: 0.9 }, none, { l: 0.9 }, { "▁": 0.9 }, { a: 0.9 });
  assert.equal(decode(scores, 6, LETTERS, vocabularyTree([])), "ll a");
});

test("a known word wins where the sound allows both", () => {
  const scores = frames({ l: 0.9 }, { e: 0.6, i: 0.4 }, { n: 0.9 }, { a: 0.9 });
  assert.equal(decode(scores, 4, LETTERS, vocabularyTree([])), "lena");
  assert.equal(decode(scores, 4, LETTERS, vocabularyTree(["lina"])), "lina");
});

test("a known word does not win against the sound", () => {
  const scores = frames({ l: 0.9 }, { o: 0.99 }, { n: 0.9 }, { a: 0.9 });
  assert.equal(decode(scores, 4, LETTERS, vocabularyTree(["lina"])), "lona");
});

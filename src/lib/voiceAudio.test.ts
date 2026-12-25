import assert from "node:assert/strict";
import test from "node:test";
import { readWav } from "../../scripts/voice-ears.mjs";
import { SAMPLE_RATE, downsample, encodeWav } from "./voiceAudio";

test("sound is brought down to the rate the server reads", () => {
  const chunks = [new Float32Array(24_000).fill(0.5), new Float32Array(24_000).fill(0.5)];
  const samples = downsample(chunks, 48_000);
  assert.ok(Math.abs(samples.length - SAMPLE_RATE) <= 1);
  assert.ok(Math.abs(samples[8000]! - 0.5) < 0.01);
});

test("the server reads back what the page encodes", async () => {
  const wav = encodeWav(Float32Array.from([0, 0.5, -0.5, 1, -1]));
  const back = readWav(await wav.arrayBuffer());
  assert.equal(back.length, 5);
  assert.ok(Math.abs(back[1]! - 0.5) < 0.001);
  assert.ok(Math.abs(back[4]! + 1) < 0.001);
});

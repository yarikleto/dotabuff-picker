/**
 * The arithmetic around the speech model: sound into the picture it reads, and
 * its answer into words.
 *
 * GigaAM gives, for every 40 ms, how likely each letter is. Taking the likeliest
 * letter each time writes hero names the way they sound: "in voka", "litch".
 * So the words are found by a search that also knows the vocabulary of a draft
 * and leans towards it where the sound allows both.
 *
 * Pure; scripts/voice.mjs owns the model itself.
 */

const RATE = 16_000;
const WINDOW = 320;
const HOP = 160;
const BINS = WINDOW / 2 + 1;
export const MELS = 64;

const table = (fn) => Float64Array.from({ length: WINDOW }, (_, i) => fn((2 * Math.PI * i) / WINDOW));
const COS = table(Math.cos);
const SIN = table(Math.sin);
const HANN = table((angle) => 0.5 - 0.5 * Math.cos(angle));

/**
 * The spectrum of one window, by splitting it into even and odd samples until
 * five are left (320 is five times a power of two). Writes `size` complex
 * numbers from `at`; `step` is how far apart its samples lie in the window.
 */
function transform(input, from, step, size, re, im, at) {
  if (size === 5) {
    for (let k = 0; k < 5; k++) {
      let real = 0;
      let imaginary = 0;
      for (let n = 0; n < 5; n++) {
        const angle = ((n * k) % 5) * (WINDOW / 5);
        real += input[from + n * step] * COS[angle];
        imaginary -= input[from + n * step] * SIN[angle];
      }
      re[at + k] = real;
      im[at + k] = imaginary;
    }
    return;
  }
  const half = size / 2;
  transform(input, from, step * 2, half, re, im, at);
  transform(input, from + step, step * 2, half, re, im, at + half);
  for (let k = 0; k < half; k++) {
    const [even, odd, angle] = [at + k, at + k + half, k * step];
    const real = re[odd] * COS[angle] + im[odd] * SIN[angle];
    const imaginary = im[odd] * COS[angle] - re[odd] * SIN[angle];
    re[odd] = re[even] - real;
    im[odd] = im[even] - imaginary;
    re[even] += real;
    im[even] += imaginary;
  }
}

/** Triangular filters evenly spaced on the HTK mel scale, as the model was trained on. */
const FILTERS = (() => {
  const toMel = (hz) => 2595 * Math.log10(1 + hz / 700);
  const toHz = (mel) => 700 * (10 ** (mel / 2595) - 1);
  const edges = Array.from({ length: MELS + 2 }, (_, i) => toHz((toMel(RATE / 2) * i) / (MELS + 1)));
  return Array.from({ length: MELS }, (_, m) =>
    Float64Array.from({ length: BINS }, (_, k) => {
      const hz = (k * RATE) / WINDOW;
      const rise = (hz - edges[m]) / (edges[m + 1] - edges[m]);
      const fall = (edges[m + 2] - hz) / (edges[m + 2] - edges[m + 1]);
      return Math.max(0, Math.min(rise, fall));
    }),
  );
})();

/** Samples as a log-mel spectrogram, mel by mel, the layout the model takes. */
export function melSpectrogram(samples) {
  const frames = Math.max(0, Math.floor((samples.length - WINDOW) / HOP) + 1);
  const data = new Float32Array(MELS * frames);
  const windowed = new Float64Array(WINDOW);
  const re = new Float64Array(WINDOW);
  const im = new Float64Array(WINDOW);
  for (let t = 0; t < frames; t++) {
    for (let n = 0; n < WINDOW; n++) windowed[n] = samples[t * HOP + n] * HANN[n];
    transform(windowed, 0, 1, WINDOW, re, im, 0);
    for (let m = 0; m < MELS; m++) {
      let energy = 0;
      const filter = FILTERS[m];
      for (let k = 0; k < BINS; k++) energy += filter[k] * (re[k] * re[k] + im[k] * im[k]);
      data[m * frames + t] = Math.log(Math.min(1e9, Math.max(1e-9, energy)));
    }
  }
  return { data, frames };
}

/** The samples of a 16 kHz mono 16-bit WAV, which is the only kind the page sends. */
export function readWav(bytes) {
  const view = new DataView(bytes);
  const tag = (at) => String.fromCharCode(...new Uint8Array(bytes, at, 4));
  if (bytes.byteLength < 44 || tag(0) !== "RIFF" || tag(36) !== "data" || view.getUint32(24, true) !== RATE) {
    throw new Error("not a 16 kHz mono WAV");
  }
  const count = Math.min(view.getUint32(40, true), bytes.byteLength - 44) >> 1;
  return Float32Array.from({ length: count }, (_, i) => view.getInt16(44 + i * 2, true) / 32768);
}

/** Letters a known word may grow by, for endings: "pudge" is also "pudges". */
const ENDING = 3;

/** The words to lean towards, as a tree of letters. They come spelled the way the model spells: lower case, no signs. */
export function vocabularyTree(words) {
  const root = { next: new Map(), ends: false };
  for (const word of words) {
    let node = root;
    for (const letter of word) {
      if (!node.next.has(letter)) node.next.set(letter, { next: new Map(), ends: false });
      node = node.next.get(letter);
    }
    node.ends = true;
  }
  return root;
}

/**
 * What each letter along a known word is worth, against the log-likelihood of
 * the sound. The first one is worth nothing, or every "a" would grow into "am".
 */
const LEAN = 2;
const WIDTH = 16;
const UNLIKELY = -9;

const either = (a, b) => {
  if (a === -Infinity) return b;
  if (b === -Infinity) return a;
  return Math.max(a, b) + Math.log1p(Math.exp(-Math.abs(a - b)));
};

/**
 * Follows one more letter through the tree. `owed` is what the word has been
 * credited so far; it is taken back if the word turns out to be another one.
 */
function follow({ node, owed, ending }, letter, root) {
  if (letter === " ") {
    const next = node?.next.get(" ");
    if (next) return { node: next, owed: (node.ends ? 0 : owed) + LEAN, ending: 0, gain: LEAN };
    return { node: root, owed: 0, ending: 0, gain: node?.ends ? 0 : -owed };
  }
  if (!node) {
    return { node: null, owed: 0, ending: ending > 0 && ending < ENDING ? ending + 1 : 0, gain: 0 };
  }
  const next = node.next.get(letter);
  const gain = node === root ? 0 : LEAN;
  if (next) return { node: next, owed: next.ends ? 0 : owed + gain, ending: 0, gain };
  return { node: null, owed: 0, ending: node.ends ? 1 : 0, gain: node.ends ? 0 : -owed };
}

/**
 * CTC prefix beam search. `scores` holds a row of log-likelihoods per frame, in
 * the order of `letters`, whose last entry is the blank.
 */
export function decode(scores, frames, letters, tree) {
  const size = letters.length;
  const blank = size - 1;
  const alphabet = letters.map((letter) => (letter === "▁" ? " " : letter));
  const total = (beam) => either(beam.blank, beam.letter) + beam.bonus;

  let beams = new Map([
    ["", { blank: 0, letter: -Infinity, bonus: 0, place: { node: tree, owed: 0, ending: 0 } }],
  ]);
  for (let frame = 0; frame < frames; frame++) {
    const row = frame * size;
    const heard = [];
    for (let i = 0; i < size; i++) if (scores[row + i] > UNLIKELY) heard.push(i);
    const next = new Map();
    const add = (text, place, bonus, asBlank, asLetter) => {
      const known = next.get(text);
      if (known) {
        known.blank = either(known.blank, asBlank);
        known.letter = either(known.letter, asLetter);
      } else {
        next.set(text, { blank: asBlank, letter: asLetter, bonus, place });
      }
    };
    for (const [text, beam] of beams) {
      const both = either(beam.blank, beam.letter);
      for (const i of heard) {
        const score = scores[row + i];
        if (i === blank) {
          add(text, beam.place, beam.bonus, both + score, -Infinity);
          continue;
        }
        const letter = alphabet[i];
        const repeated = text.endsWith(letter);
        if (repeated) add(text, beam.place, beam.bonus, -Infinity, beam.letter + score);
        // The same letter twice needs a blank between the two.
        const from = repeated ? beam.blank : both;
        if (from === -Infinity) continue;
        const place = follow(beam.place, letter, tree);
        add(text + letter, place, beam.bonus + place.gain, -Infinity, from + score);
      }
    }
    beams = new Map([...next].sort((a, b) => total(b[1]) - total(a[1])).slice(0, WIDTH));
  }

  let best = "";
  let bestScore = -Infinity;
  for (const [text, beam] of beams) {
    const score = total(beam) - (beam.place.node?.ends ? 0 : beam.place.owed);
    if (score > bestScore) [best, bestScore] = [text, score];
  }
  return best.replace(/\s+/g, " ").trim();
}

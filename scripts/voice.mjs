/**
 * npm run voice: the picker with ears.
 *
 * Serves the picker's voice build and one endpoint, /voice: GET names the languages
 * it understands, POST takes a whole speech and answers with draft commands. Two models run behind it, both
 * on this machine: GigaAM writes down what was said, inside this process, and a
 * small language model under llama.cpp turns that into commands.
 * `--brain=claude` or `--brain=codex` gives the second step to that agent
 * through harness-bridge instead, which is slower and uses the subscription it
 * is signed in to.
 *
 * It listens on localhost only. See docs/voice.md.
 */
import { fork, spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rename, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { HOST as BUNDLE, SCHEME, contentType, resolveRequest } from "./app-scheme.mjs";
import { MELS, decode, melSpectrogram, readWav, vocabularyTree } from "./voice-ears.mjs";
import { commandGrammar, originAllowed, parseLine, readContext, speaker, userPrompt } from "./voice-prompt.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist-voice");
const MODELS = join(homedir(), ".cache", "dotabuff-picker");
const HUGGING_FACE = "https://huggingface.co";

const SPEECH_MODEL = {
  file: "v4_ctc.int8.onnx",
  url: `${HUGGING_FACE}/istupakov/gigaam-v4-onnx/resolve/main/v4_ctc.int8.onnx`,
};
const SPEECH_LETTERS = {
  file: "v4_ctc_vocab.txt",
  url: `${HUGGING_FACE}/istupakov/gigaam-v4-onnx/resolve/main/v4_ctc_vocab.txt`,
};
const LANGUAGE_MODEL = {
  file: "gemma-4-E4B_q4_0-it.gguf",
  url: `${HUGGING_FACE}/google/gemma-4-E4B-it-qat-q4_0-gguf/resolve/main/gemma-4-E4B_q4_0-it.gguf`,
};

/** Two minutes of 16 kHz mono. The page stops a little earlier. */
const MAX_BODY = 4 * 1024 * 1024;
const TIMEOUT_MS = 30_000;

const BRAINS = ["local", "claude", "codex"];

const { values: options } = parseArgs({
  options: {
    port: { type: "string", default: "5190" },
    brain: { type: "string", default: "local" },
    model: { type: "string" },
  },
});

const children = new Set();

function fail(message) {
  console.error(`\n${message}\n`);
  stop(1);
}

function stop(code) {
  for (const child of children) child.kill();
  process.exit(code);
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
process.on("SIGHUP", () => stop(0));

/** Fetches a model once. curl, for its progress bar and for picking up a broken download. */
async function model({ file, url }) {
  const path = join(MODELS, file);
  if (await stat(path).catch(() => null)) return path;
  await mkdir(MODELS, { recursive: true });
  console.log(`Downloading ${file} (once) into ${MODELS}`);
  const partial = `${path}.part`;
  await new Promise((resolve, reject) => {
    const curl = spawn("curl", ["-fL", "--progress-bar", "-C", "-", "-o", partial, url], {
      stdio: ["ignore", "ignore", "inherit"],
    });
    children.add(curl);
    curl.on("error", reject);
    curl.on("exit", (code) => {
      children.delete(curl);
      if (code === 0) resolve();
      else reject(new Error(`curl stopped with code ${code} on ${url}; run again to continue`));
    });
  });
  await rename(partial, path);
  return path;
}

async function freePort() {
  const probe = createServer();
  await new Promise((resolve, reject) => probe.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/** Starts a model server and waits for it to answer. It lives as long as this process. */
async function engine(command, args, health) {
  const port = await freePort();
  // Exiting closes IPC, which tells the supervisor to stop its model.
  const child = fork(
    new URL("./voice-engine.mjs", import.meta.url),
    [command, ...args, "--host", "127.0.0.1", "--port", String(port)],
    { cwd: tmpdir(), detached: true, stdio: ["ignore", "ignore", "pipe", "ipc"] },
  );
  let log = "";
  child.stderr.on("data", (chunk) => (log = (log + chunk).slice(-4000)));
  let gone = null;
  child.on("error", (error) => {
    gone = String(error);
  });
  child.on("close", (code) => {
    gone ??= `${command} stopped with code ${code}:\n${log}`;
    if (ready) fail(gone);
  });
  let ready = false;
  const base = `http://127.0.0.1:${port}`;
  for (let waited = 0; waited < 120_000; waited += 200) {
    if (gone) throw new Error(gone);
    const ok = await fetch(base + health).then((r) => r.ok, () => false);
    if (ok) {
      ready = true;
      return base;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`${command} did not start within two minutes:\n${log}`);
}

/** The speech model, in this process: it takes tens of milliseconds and needs no server. */
async function startEars() {
  const [path, spelling] = [await model(SPEECH_MODEL), await model(SPEECH_LETTERS)];
  const { InferenceSession, Tensor } = (await import("onnxruntime-node")).default;
  const letters = (await readFile(spelling, "utf8"))
    .trim()
    .split("\n")
    .map((line) => line.split(" ")[0]);
  const session = await InferenceSession.create(path);
  return async (wav, tree) => {
    const { data, frames } = melSpectrogram(readWav(wav));
    const { raw_log_probs: scores } = await session.run({
      features: new Tensor("float32", data, [1, MELS, frames]),
      feature_lengths: new Tensor("int64", BigInt64Array.from([BigInt(frames)]), [1]),
    });
    return decode(scores.data, scores.dims[1], letters, tree);
  };
}

/** Every speech is asked through a brain: (language, question, signal) => the lines it answers with. */

/** The local model. The grammar holds it to the command language, so nothing it writes needs guessing at. */
async function localBrain(languages, heroes) {
  const path = options.model ?? (await model(LANGUAGE_MODEL));
  // The answer repeats hero ids from the question, so guessing ahead from the text saves about a fifth of the time.
  const guess = ["--spec-type", "ngram-map-k", "--spec-ngram-map-k-size-n", "2", "--spec-ngram-map-k-size-m", "5"];
  const base = await engine(
    "llama-server",
    ["-m", path, "-c", String(8192 * languages.length), "-np", String(languages.length), "-ngl", "99", "--reasoning", "off", ...guess],
    "/health",
  );
  const grammar = commandGrammar(heroes);
  const think = async (language, user, signal) => {
    const response = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      signal,
      body: JSON.stringify({
        messages: [...language.messages, { role: "user", content: user }],
        temperature: 0,
        max_tokens: 700,
        cache_prompt: true,
        // Each language keeps its own slot, so switching does not read the rules in again.
        id_slot: languages.indexOf(language),
        grammar,
      }),
    });
    if (!response.ok) throw new Error(`llama: ${(await response.text()).slice(0, 300)}`);
    return (await response.json()).choices[0].message.content;
  };
  // Reads the rules and the hero list into the prompt cache, so the first real speech is as quick as the rest.
  for (const language of languages) await think(language, "Speech: test");
  return think;
}

/**
 * Claude Code or Codex through harness-bridge's JSONL protocol
 * (https://github.com/yarikleto/harness-bridge). On the host rather than in its
 * container, which would add a container start to every speech; from an
 * empty directory, with nothing to read there but the speech.
 */
async function bridgeBrain(harness) {
  const bin = process.env.HBRIDGE_BIN ?? "hbridge";
  const cwd = join(MODELS, "bridge-workspace");
  await mkdir(cwd, { recursive: true });
  const chosen = options.model ?? (harness === "claude" ? "haiku" : undefined);
  await new Promise((resolve, reject) => {
    const probe = spawn(bin, ["--version"], { stdio: "ignore" });
    probe.on("error", () =>
      reject(
        new Error(
          `${bin} is not installed. Run: cargo install --git https://github.com/yarikleto/harness-bridge --locked harness-bridge-core`,
        ),
      ),
    );
    probe.on("exit", resolve);
  });
  return async (language, user, signal) => {
    const child = spawn(bin, ["rpc"], { cwd, stdio: ["pipe", "pipe", "ignore"] });
    children.add(child);
    child.on("exit", () => children.delete(child));
    // Closing stdin is the protocol's way to cancel a run and clean up after it.
    signal.addEventListener("abort", () => child.stdin.end(), { once: true });
    child.stdin.on("error", () => {});
    const spec = {
      harness,
      prompt: user,
      systemPrompt: `${language.instructions}\n\nAnswer with the command lines and nothing else. Do not use tools.`,
      effort: "low",
      ephemeral: true,
      sandbox: false,
      cwd,
      timeoutMs: TIMEOUT_MS,
      ...(chosen ? { model: chosen } : {}),
    };
    child.stdin.write(
      `${JSON.stringify({ version: 1, id: "speech", method: "run", params: { stream: true, spec } })}\n`,
    );
    let answer = null;
    for await (const line of createInterface({ input: child.stdout })) {
      const { event, error } = JSON.parse(line);
      if (error) throw new Error(`harness-bridge: ${error.message}`);
      // The answer is a message of its own, about a second before the run has finished cleaning up.
      if (event?.type === "text") answer = event.text;
      if (event?.type === "done" && !event.result.ok && answer === null) {
        child.stdin.end();
        throw new Error(`harness-bridge: ${event.result.error?.message ?? "the run failed"}`);
      }
      if (answer !== null) {
        child.stdin.end();
        return answer;
      }
    }
    throw new Error("harness-bridge stopped without an answer");
  };
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error("The speech is too long"), { status: 413 });
    chunks.push(chunk);
  }
  return new Response(Buffer.concat(chunks), {
    headers: { "content-type": request.headers["content-type"] ?? "" },
  }).formData();
}

function serveApp(request, response) {
  const { file } = resolveRequest(`${SCHEME}://${BUNDLE}${request.url}`, DIST);
  if (!file) return response.writeHead(404).end();
  const stream = createReadStream(file);
  stream.on("open", () => {
    response.writeHead(200, { "content-type": contentType(file), "cache-control": "no-cache" });
    stream.pipe(response);
  });
  stream.on("error", () => response.writeHead(404).end());
}

/** English, and the language this copy of the picker has of its own, which then goes first. */
async function loadLanguages(heroes) {
  const own = join(ROOT, "scripts", "voice-language.local.mjs");
  const files = [...((await stat(own).catch(() => null)) ? [pathToFileURL(own).href] : []), "./voice-language.mjs"];
  const packs = await Promise.all(files.map(async (file) => (await import(file)).default));
  return packs.map((pack) => {
    const language = speaker(pack, heroes);
    return { ...language, code: pack.code, label: pack.label, tree: vocabularyTree(language.vocabulary) };
  });
}

async function main() {
  const port = Number(options.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail(`--port is not a port: ${options.port}`);
  if (!BRAINS.includes(options.brain)) fail(`--brain is one of ${BRAINS.join(", ")}, not ${options.brain}`);

  const { heroes } = JSON.parse(await readFile(join(ROOT, "public", "data", "matchups.json"), "utf8"));
  const slugs = new Set(heroes.map((hero) => hero.slug));
  const languages = await loadLanguages(heroes);

  console.log("Starting the speech and language models…");
  const listen = await startEars();
  const think =
    options.brain === "local" ? await localBrain(languages, heroes) : await bridgeBrain(options.brain);

  async function answerSpeech(request) {
    const started = performance.now();
    const form = await readBody(request);
    const audio = form.get("audio");
    if (!audio || typeof audio === "string") throw Object.assign(new Error("No sound came with the request"), { status: 400 });
    const { board, role: known, language: code } = readContext(form.get("context"), slugs);
    const language = languages.find((l) => l.code === code) ?? languages[0];
    const text = await listen(await audio.arrayBuffer(), language.tree);
    const heard = performance.now();

    const said = language.mark(text);
    const role = said.role ?? known;
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const answer = said.text
      ? await think(language, userPrompt({ text: said.text, board, role }), signal).catch((error) => {
          throw signal.aborted ? new Error("The language model took too long") : error;
        })
      : "";
    const lines = answer.split("\n").map((line) => line.trim()).filter(Boolean);
    const commands = language.check(lines.map((line) => parseLine(line, slugs)).filter(Boolean), said.text, role, board);
    if (said.role) commands.unshift({ do: "role", position: said.role });

    const [speech, thought] = [heard - started, performance.now() - heard].map(Math.round);
    if (text) console.log(`“${text}” → ${[said.role && `role ${said.role}`, ...lines].filter(Boolean).join("; ")}  (${speech} + ${thought} ms)`);
    return { text, commands };
  }

  const server = createServer(async (request, response) => {
    const path = request.url.split("?")[0];
    if (path !== "/voice") {
      return request.method === "GET" ? serveApp(request, response) : response.writeHead(405).end();
    }
    if (!originAllowed(request.headers.origin)) return response.writeHead(403).end();
    if (request.method !== "POST" && request.method !== "GET") return response.writeHead(405).end();
    const send = (status, record) =>
      response
        .writeHead(status, { "content-type": "application/json", "cache-control": "no-store" })
        .end(JSON.stringify(record));
    if (request.method === "GET") return send(200, { languages: languages.map(({ code, label }) => ({ code, label })) });
    try {
      send(200, await answerSpeech(request));
    } catch (error) {
      console.error(error.message);
      send(error.status ?? 500, { error: error.message });
    }
  });
  server.on("error", (error) =>
    fail(error.code === "EADDRINUSE" ? `Port ${port} is taken. Stop the other server or pass --port=…` : String(error)),
  );
  server.listen(port, "127.0.0.1", () => {
    const brain = options.brain === "local" ? "the local model" : `${options.brain} through harness-bridge`;
    console.log(`\nVoice is ready, thinking with ${brain}: http://localhost:${port}\n`);
  });
}

main().catch((error) => fail(error.message));

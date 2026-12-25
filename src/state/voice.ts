import { useCallback, useEffect, useRef, useState } from "react";
import type { DraftState } from "../lib/draftState";
import type { HeroQuestion } from "../lib/heroQuestion";
import { playSpeech, type VoiceCommand, type VoiceContext, type VoiceOutcome } from "../lib/voiceCommands";
import type { Position } from "../types";
import { Recorder } from "./microphone";

const ENDPOINT = `${import.meta.env.BASE_URL}voice`;
/** Shorter than this is a stray tap, not a speech. */
const MIN_HOLD_MS = 250;
/** The server takes two minutes of sound; nobody holds a key that long on purpose. */
const MAX_HOLD_MS = 110_000;

/** `opening` is the moment before the microphone is on, when words would be lost. */
export type VoicePhase = "idle" | "opening" | "listening" | "thinking";

interface Answer {
  text: string;
  commands: VoiceCommand[];
}

function microphoneProblem(error: unknown): string {
  const name = (error as Error)?.name;
  if (name === "NotAllowedError") return "The browser blocked the microphone. Allow it for this page and try again.";
  if (name === "NotFoundError") return "No microphone found.";
  return `The microphone did not start: ${(error as Error)?.message ?? error}`;
}

async function askServer(wav: Blob, board: DraftState, role: Position | null, language: string | null): Promise<Answer> {
  const form = new FormData();
  form.set("audio", wav, "speech.wav");
  form.set("context", JSON.stringify({ board, role, language }));
  const response = await fetch(ENDPOINT, { method: "POST", body: form }).catch(() => null);
  const answer = (await response?.json().catch(() => null)) as (Answer & { error?: string }) | null;
  if (!response || !answer) throw new Error("The voice server is not answering. Is “npm run voice” still running?");
  if (!response.ok) throw new Error(answer.error ?? "The voice server failed");
  return answer;
}

export interface VoiceLanguage {
  code: string;
  label: string;
}

const LANGUAGE_KEY = "dotabuff-picker.voice-language";

/** The languages the voice server understands, its own first, and the one that is spoken. */
function useLanguages() {
  const [languages, setLanguages] = useState<VoiceLanguage[]>([]);
  const [chosen, setChosen] = useState(() => {
    try {
      return localStorage.getItem(LANGUAGE_KEY);
    } catch {
      return null;
    }
  });
  useEffect(() => {
    const controller = new AbortController();
    fetch(ENDPOINT, { signal: controller.signal })
      .then((response) => response.json())
      .then((answer: { languages: VoiceLanguage[] }) => setLanguages(answer.languages))
      // No server: the first speech says so.
      .catch(() => {});
    return () => controller.abort();
  }, []);
  const choose = useCallback((code: string) => {
    setChosen(code);
    try {
      localStorage.setItem(LANGUAGE_KEY, code);
    } catch {
      /* private mode, or storage is full */
    }
  }, []);
  const language = languages.find((l) => l.code === chosen)?.code ?? languages[0]?.code ?? null;
  return { languages, language, choose };
}

interface Options extends Omit<VoiceContext, "before"> {
  draft: DraftState;
  replace: (next: DraftState) => void;
  onRole: (position: Position | null) => void;
  /** Null when a speech asked nothing, or nothing that has an answer: the one on screen is then over. */
  onQuestion: (question: HeroQuestion | null) => void;
}

/**
 * Push to talk. Nothing touches the board while the key is held; the whole
 * speech is read at once after it is released, corrections included, and lands
 * as one change that undoes as one.
 */
export function useVoice(options: Options) {
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [heard, setHeard] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<VoiceOutcome[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [change, setChange] = useState<{ before: DraftState; after: DraftState } | null>(null);

  const { languages, language, choose } = useLanguages();

  // Only while the board is still what voice left: later clicks are not voice's to take back.
  const before = change && change.after === options.draft ? change.before : null;

  /** The answer comes about a second after the question and has to be played on the board as it is then. */
  const latest = useRef({ ...options, before, language });
  latest.current = { ...options, before, language };

  const recorder = useRef<Recorder | null>(null);
  const held = useRef(false);
  const busy = useRef(false);

  const listen = useCallback(async () => {
    setProblem(null);
    setPhase("opening");
    const microphone = (recorder.current ??= new Recorder());
    await microphone.start().catch((error) => {
      throw new Error(microphoneProblem(error));
    });
    setPhase("listening");
    const started = performance.now();
    while (held.current && performance.now() - started < MAX_HOLD_MS) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const length = performance.now() - started;
    setPhase("thinking");
    const wav = await microphone.stop();
    if (length < MIN_HOLD_MS) return;

    const answer = await askServer(wav, latest.current.draft, latest.current.role, latest.current.language);
    const now = latest.current;
    const result = playSpeech(now.draft, answer.commands, now);
    if (result.next !== now.draft) {
      now.replace(result.next);
      setChange({ before: now.draft, after: result.next });
    }
    if (result.role !== now.role) now.onRole(result.role);
    if (result.movedOn) now.onQuestion(result.question);
    setHeard(answer.text);
    setOutcomes(result.outcomes);
  }, []);

  const press = useCallback(() => {
    held.current = true;
    if (busy.current) return;
    busy.current = true;
    void listen()
      .catch((error: Error) => setProblem(error.message))
      .finally(() => {
        busy.current = false;
        setPhase("idle");
      });
  }, [listen]);

  const release = useCallback(() => {
    held.current = false;
  }, []);

  useEffect(
    () => () => {
      held.current = false;
      recorder.current?.close();
      recorder.current = null;
    },
    [],
  );

  const undo = useCallback(() => {
    const now = latest.current;
    if (!now.before) return;
    now.replace(now.before);
    setChange(null);
    setOutcomes([{ text: "Undone", tone: "plain" }]);
  }, []);

  const dismiss = useCallback(() => {
    setHeard(null);
    setProblem(null);
  }, []);

  return { languages, language, choose, phase, heard, outcomes, problem, canUndo: before !== null, press, release, undo, dismiss };
}

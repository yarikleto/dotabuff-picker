import { useEffect } from "react";
import { createPortal } from "react-dom";
import type { DraftState } from "../lib/draftState";
import type { HeroQuestion } from "../lib/heroQuestion";
import type { VoiceContext } from "../lib/voiceCommands";
import { useVoice, type VoicePhase } from "../state/voice";
import type { Position } from "../types";
import { MicIcon } from "./MicIcon";

interface Props extends Omit<VoiceContext, "before"> {
  draft: DraftState;
  replace: (next: DraftState) => void;
  onRole: (position: Position | null) => void;
  onQuestion: (question: HeroQuestion | null) => void;
}

const STATUS: Record<Exclude<VoicePhase, "idle">, string> = {
  opening: "Opening the microphone…",
  listening: "Listening. Let go when you are done",
  thinking: "Working it out…",
};

/** Where Space already means something. An empty search box is not such a place: no hero starts with a space. */
function spaceIsTaken(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return target.type !== "search" || target.value !== "";
  return target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement || target.isContentEditable;
}

/** The Talk button, the Space bar that does the same, and the strip that shows what was heard and done. */
export function VoiceControl(props: Props) {
  const { languages, language, choose, phase, heard, outcomes, problem, canUndo, press, release, undo, dismiss } =
    useVoice(props);

  useEffect(() => {
    let talking = false;
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      if (talking) return e.preventDefault();
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || spaceIsTaken(e.target)) return;
      // Space would also click the focused button, usually the hero picked last. Enter still does.
      e.preventDefault();
      talking = true;
      press();
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== "Space" || !talking) return;
      e.preventDefault();
      talking = false;
      release();
    };
    // Alt+Tab mid-sentence: the key comes up in another window and is never seen here.
    const away = () => {
      talking = false;
      release();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", away);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", away);
    };
  }, [press, release]);

  const open = phase !== "idle" || heard !== null || problem !== null;

  return (
    <>
      <button
        type="button"
        className="btn voice-talk"
        aria-pressed={phase === "opening" || phase === "listening"}
        title="Hold to say the picks and bans or to ask for a hero, or hold Space"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          press();
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onContextMenu={(e) => e.preventDefault()}
      >
        <MicIcon />
        Talk
        <kbd>Space</kbd>
      </button>
      {languages.length > 1 && (
        <div className="seg" role="group" aria-label="Language you speak">
          {languages.map(({ code, label }) => (
            <button
              key={code}
              type="button"
              className="seg-btn"
              aria-pressed={code === language}
              title={label}
              onClick={() => choose(code)}
            >
              {code.toUpperCase()}
            </button>
          ))}
        </div>
      )}
      {open &&
        createPortal(
          <section className="voice-bar" aria-label="Voice">
            <span className={`voice-dot is-${phase}`} aria-hidden />
            <div className="voice-words" aria-live="polite">
              {phase !== "idle" ? (
                <p>{STATUS[phase]}</p>
              ) : problem ? (
                <p className="voice-problem">{problem}</p>
              ) : (
                <>
                  <p className="muted">{heard ? `“${heard}”` : "Heard nothing"}</p>
                  {heard && (
                    <div className="voice-outcomes">
                      {outcomes.map((outcome, i) => (
                        <span key={i} className={`tag voice-${outcome.tone}`}>
                          {outcome.text}
                        </span>
                      ))}
                      {!outcomes.length && <span className="tag voice-refused">Did not understand, so nothing was changed. Say it another way</span>}
                    </div>
                  )}
                </>
              )}
            </div>
            {phase === "idle" && (
              <div className="voice-actions">
                {canUndo && (
                  <button type="button" className="btn" onClick={undo}>
                    Undo
                  </button>
                )}
                <button type="button" className="btn" onClick={dismiss}>
                  Close
                </button>
              </div>
            )}
          </section>,
          document.body,
        )}
    </>
  );
}

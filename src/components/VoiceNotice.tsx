import { MicIcon } from "./MicIcon";

const GUIDE = "https://github.com/yarikleto/dotabuff-picker/blob/main/docs/voice.md";

/*
 * The popover attributes are spread in lower case because React 18 has neither
 * their types nor their camel-case names; it passes them to the page as they are.
 */

/** The Talk button where there is no voice server, as on the published site: it says why, and what to do. */
export function VoiceNotice() {
  return (
    <>
      <button
        type="button"
        className="btn"
        aria-disabled
        {...{ popovertarget: "voice-notice" }}
        title="Voice works only when the picker runs on your own computer"
      >
        <MicIcon />
        Talk
      </button>
      <div id="voice-notice" className="voice-notice" {...{ popover: "auto" }}>
        <strong>Voice needs the picker running on your computer</strong>
        <p>
          The speech and language models run there, and this website has no server to run them on. Clone the
          repository, then:
        </p>
        <code>npm run voice</code>
        <p>
          <a href={GUIDE}>How to set it up</a>
        </p>
      </div>
    </>
  );
}

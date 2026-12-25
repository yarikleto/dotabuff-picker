import { downsample, encodeWav } from "../lib/voiceAudio";
import workletUrl from "./voiceWorklet.js?url&no-inline";

/** The end of the last word comes after the finger has already lifted. */
const TAIL_MS = 250;
/** Opening the microphone takes a moment, so between two speeches of one draft it stays open. */
const KEEP_OPEN_MS = 60_000;

/**
 * Records while a key is held. The microphone opens on the first press and is
 * let go a minute after the last one.
 */
export class Recorder {
  private audio: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private opening: Promise<void> | null = null;
  private chunks: Float32Array[] | null = null;
  private idle = 0;

  /** Resolves once sound is being recorded. */
  async start(): Promise<void> {
    window.clearTimeout(this.idle);
    this.opening ??= this.open();
    try {
      await this.opening;
    } catch (error) {
      this.close();
      throw error;
    }
    this.chunks = [];
  }

  async stop(): Promise<Blob> {
    await new Promise((resolve) => setTimeout(resolve, TAIL_MS));
    const chunks = this.chunks ?? [];
    this.chunks = null;
    this.idle = window.setTimeout(() => this.close(), KEEP_OPEN_MS);
    return encodeWav(downsample(chunks, this.audio?.sampleRate ?? 0));
  }

  close(): void {
    window.clearTimeout(this.idle);
    this.stream?.getTracks().forEach((track) => track.stop());
    void this.audio?.close();
    this.audio = null;
    this.stream = null;
    this.opening = null;
    this.chunks = null;
  }

  private async open(): Promise<void> {
    const audio = new AudioContext();
    this.audio = audio;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    this.stream = stream;
    // Unplugged or taken away: the next press opens whatever is there by then.
    stream.getAudioTracks()[0]?.addEventListener("ended", () => this.close());
    await audio.audioWorklet.addModule(workletUrl);
    await audio.resume();
    const capture = new AudioWorkletNode(audio, "capture", { numberOfOutputs: 0 });
    capture.port.onmessage = ({ data }: MessageEvent<Float32Array>) => this.chunks?.push(data);
    audio.createMediaStreamSource(stream).connect(capture);
  }
}

export const SOUNDS = ["Quiet", "Rain", "Wind", "Coffee shop", "Bell", "Slow chords"] as const;
export type Sound = (typeof SOUNDS)[number];
export const KEYS = ["Off", "Soft", "Crisp", "Clicky", "Typewriter"] as const;
export type Keys = (typeof KEYS)[number];

/** Recordings (credits in public/sounds/CREDITS.md). Each repeats every `period` seconds, with a little extra at the end so the join is never heard. */
const RECORDINGS: Partial<Record<Sound, { file: string; period: number; volume: number }>> = {
  Rain: { file: "rain.mp3", period: 60, volume: 0.5 },
  Wind: { file: "wind.mp3", period: 13.34, volume: 0.5 },
  "Coffee shop": { file: "coffee-shop.mp3", period: 15.1627, volume: 0.4 },
};

let shared: AudioContext | null = null;
let background: GainNode | null = null;
let clicks: { buffer: AudioBuffer; out: GainNode } | null = null;
let chosenKeys: Keys = "Off";

/** Browsers only allow sound after a tap or a key press, and phones stop it when the app is left. */
function wake(): AudioContext {
  shared ??= new AudioContext({ latencyHint: "interactive" });
  if (shared.state !== "running") void shared.resume().catch(() => {});
  return shared;
}

async function fetchSound(context: AudioContext, file: string): Promise<AudioBuffer> {
  const response = await fetch(`/sounds/${file}`);
  if (!response.ok) throw new Error(`No sound: ${response.status}`);
  return context.decodeAudioData(await response.arrayBuffer());
}

function repeat(context: AudioContext, buffer: AudioBuffer, out: AudioNode, options: { rate?: number; from?: number; period?: number } = {}): void {
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.playbackRate.value = options.rate ?? 1;
  if (options.period) {
    source.loopStart = 0.2;
    source.loopEnd = 0.2 + options.period;
  }
  source.connect(out);
  source.start(0, options.from ?? 0);
}

/** A singing bowl, struck once every half minute. Real bowls ring in close pairs of tones, which is what makes them waver. */
function bell(context: AudioContext): AudioBuffer {
  const rate = 22050;
  const seconds = 30;
  const buffer = context.createBuffer(1, rate * seconds, rate);
  const samples = buffer.getChannelData(0);
  const tones = [
    [262, 0.5, 8],
    [262.7, 0.35, 8],
    [723, 0.3, 5],
    [724.3, 0.2, 5],
    [1375, 0.12, 2.5],
    [2190, 0.05, 1.2],
  ] as const;
  for (const [pitch, volume, fade] of tones) {
    for (let i = 0; i < samples.length; i++) {
      const at = i / rate;
      samples[i] += volume * Math.min(1, at / 0.012) * Math.min(1, (seconds - at) / 3) * Math.exp(-at / fade) * Math.sin(2 * Math.PI * pitch * at);
    }
  }
  return buffer;
}

function chords(context: AudioContext, out: AudioNode): void {
  [130.8, 196, 246.9, 329.6, 392].forEach((pitch, index) => {
    const tone = context.createOscillator();
    const volume = context.createGain();
    const wave = context.createOscillator();
    const amount = context.createGain();
    tone.frequency.value = pitch;
    volume.gain.value = 0.14;
    wave.frequency.value = 0.03 + index * 0.017;
    amount.gain.value = 0.13;
    wave.connect(amount).connect(volume.gain);
    tone.connect(volume).connect(out);
    wave.start();
    tone.start();
  });
}

/** Changes the background sound. Resolves to false when it couldn't be loaded. */
export async function play(sound: Sound): Promise<boolean> {
  const before = background;
  background = null;
  if (before && shared) {
    before.gain.cancelScheduledValues(shared.currentTime);
    before.gain.setTargetAtTime(0, shared.currentTime, 0.15);
    setTimeout(() => before.disconnect(), 1000);
  }
  if (sound === "Quiet") return true;

  const context = wake();
  const out = (background = context.createGain());
  const recording = RECORDINGS[sound];
  const rise = (volume: number, seconds: number) => {
    out.gain.setValueAtTime(0, context.currentTime);
    out.gain.linearRampToValueAtTime(volume, context.currentTime + seconds);
  };
  out.connect(context.destination);
  if (sound === "Bell") {
    rise(0.25, 0.01);
    repeat(context, bell(context), out);
  } else if (!recording) {
    rise(0.1, 3);
    chords(context, out);
  } else {
    try {
      const buffer = await fetchSound(context, recording.file);
      if (background !== out) return true;
      rise(recording.volume, 2);
      repeat(context, buffer, out, { period: recording.period });
      // A second, slightly slower copy, so that the ear doesn't learn the loop.
      repeat(context, buffer, out, { period: recording.period, rate: 0.93, from: recording.period / 2 });
    } catch {
      if (background !== out) return true;
      background = null;
      return false;
    }
  }
  return true;
}

/** Chooses what typing sounds like. Loaded ahead, so that a key never waits for it. Resolves to false when it couldn't be loaded. */
export async function chooseKeys(keys: Keys): Promise<boolean> {
  chosenKeys = keys;
  clicks = null;
  if (keys === "Off") return true;
  const context = wake();
  try {
    const buffer = await fetchSound(context, `keys-${keys.toLowerCase()}.wav`);
    if (chosenKeys !== keys) return true;
    const out = context.createGain();
    out.gain.value = 0.5;
    out.connect(context.destination);
    clicks = { buffer, out };
    return true;
  } catch {
    return chosenKeys !== keys;
  }
}

/** Every keys file holds eleven presses of 0.15 seconds: eight letters, then space, enter and delete. */
const PRESS = 0.15;
type Press = "letter" | "space" | "enter" | "delete";
let last = -1;

function press(kind: Press): void {
  if (!clicks) return;
  const context = wake();
  // Presses made while the browser holds sound back would all come out at once later.
  if (context.state !== "running") return;
  let slot = { letter: -1, space: 8, enter: 9, delete: 10 }[kind];
  if (slot < 0) {
    slot = Math.floor(Math.random() * 7);
    if (slot >= last) slot++;
    last = slot;
  }
  const source = context.createBufferSource();
  source.buffer = clicks.buffer;
  source.playbackRate.value = 0.97 + Math.random() * 0.06;
  source.connect(clicks.out);
  source.start(0, slot * PRESS, PRESS);
}

/**
 * Sounds a key for each character typed into any text box. It listens for text rather than keys,
 * because on-screen keyboards on phones and tablets often don't say which key was pressed.
 */
export function listenForTyping(): () => void {
  let held = false;
  const wakeUp = () => void (chosenKeys !== "Off" && wake());
  const down = (event: KeyboardEvent) => {
    wakeUp();
    held = event.repeat;
    const box = event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement;
    if (box && event.key === "Enter" && !held && !event.isComposing) press("enter");
  };
  const typed = (event: InputEvent) => {
    if (held) return;
    if (event.inputType.startsWith("delete")) press("delete");
    else if (event.inputType === "insertText" || event.inputType === "insertCompositionText") press(event.data?.endsWith(" ") ? "space" : "letter");
  };
  document.addEventListener("pointerdown", wakeUp, true);
  document.addEventListener("keydown", down, true);
  document.addEventListener("beforeinput", typed, true);
  return () => {
    document.removeEventListener("pointerdown", wakeUp, true);
    document.removeEventListener("keydown", down, true);
    document.removeEventListener("beforeinput", typed, true);
  };
}

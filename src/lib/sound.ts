export const SOUNDS = ["Quiet", "Rain", "Wind", "Slow chords"] as const;
export type Sound = (typeof SOUNDS)[number];

let playing: AudioContext | null = null;

/** Makes a soft sound in the browser, so there is no audio to download. */
export function play(sound: Sound): void {
  void playing?.close().catch(() => {});
  playing = null;
  if (sound === "Quiet") return;
  const context = (playing = new AudioContext());
  const out = context.createGain();
  out.gain.setValueAtTime(0, context.currentTime);
  out.gain.linearRampToValueAtTime(sound === "Slow chords" ? 0.1 : 0.16, context.currentTime + 3);
  out.connect(context.destination);

  const sway = (hertz: number, depth: number, target: AudioParam) => {
    const wave = context.createOscillator();
    const amount = context.createGain();
    wave.frequency.value = hertz;
    amount.gain.value = depth;
    wave.connect(amount).connect(target);
    wave.start();
  };

  if (sound === "Slow chords") {
    [130.8, 196, 246.9, 329.6, 392].forEach((pitch, index) => {
      const tone = context.createOscillator();
      const volume = context.createGain();
      tone.frequency.value = pitch;
      volume.gain.value = 0.14;
      sway(0.03 + index * 0.017, 0.13, volume.gain);
      tone.connect(volume).connect(out);
      tone.start();
    });
    return;
  }

  const buffer = context.createBuffer(1, context.sampleRate * 6, context.sampleRate);
  const samples = buffer.getChannelData(0);
  let drift = 0;
  for (let i = 0; i < samples.length; i++) {
    const noise = Math.random() * 2 - 1;
    drift = (drift + 0.02 * noise) / 1.02;
    samples[i] = sound === "Wind" ? drift * 3.5 : noise * 0.35;
  }
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  source.buffer = buffer;
  source.loop = true;
  filter.type = sound === "Wind" ? "lowpass" : "bandpass";
  filter.frequency.value = sound === "Wind" ? 420 : 2600;
  filter.Q.value = 0.4;
  if (sound === "Wind") sway(0.07, 220, filter.frequency);
  source.connect(filter).connect(out);
  source.start();
}

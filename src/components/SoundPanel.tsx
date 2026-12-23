"use client";

import { useEffect, useState } from "react";
import { chooseKeys, KEYS, listenForTyping, play, setKeysVolume, setVolume, SOUNDS, stop, USUAL, type Keys, type Sound } from "@/lib/sound";

const KEYS_CHOICE = "getrdone-keys";
const VOLUMES = "getrdone-volumes";
type Volumes = Partial<Record<Sound | "Typing", number>>;

/** What is playing and how loud. The typing sound and the volumes are kept on this device. */
export function useSound() {
  const [on, setOn] = useState<Sound[]>([]);
  const [keys, setKeys] = useState<Keys>("Off");
  const [volumes, setVolumes] = useState<Volumes>({});
  const volume = (name: Sound | "Typing") => volumes[name] ?? USUAL;

  useEffect(() => {
    let kept: Volumes = {};
    try {
      kept = (JSON.parse(localStorage.getItem(VOLUMES) ?? "{}") as Volumes | null) ?? {};
    } catch {
      localStorage.removeItem(VOLUMES);
    }
    setVolumes(kept);
    const stopListening = listenForTyping();
    const choice = KEYS.find((name) => name === localStorage.getItem(KEYS_CHOICE));
    if (choice && choice !== "Off") void chooseKeys(choice, kept.Typing ?? USUAL).then((loaded) => loaded && setKeys(choice));
    return () => {
      stopListening();
      SOUNDS.forEach(stop);
    };
  }, []);

  return {
    on,
    keys,
    volume,
    toggle(name: Sound) {
      const off = () => setOn((names) => names.filter((n) => n !== name));
      if (on.includes(name)) {
        stop(name);
        return off();
      }
      setOn((names) => [...names, name]);
      void play(name, volume(name)).then((loaded) => loaded || off());
    },
    quiet() {
      SOUNDS.forEach(stop);
      setOn([]);
    },
    changeKeys(name: Keys) {
      setKeys(name);
      localStorage.setItem(KEYS_CHOICE, name);
      void chooseKeys(name, volume("Typing")).then((loaded) => loaded || setKeys("Off"));
    },
    changeVolume(name: Sound | "Typing", value: number) {
      const next = { ...volumes, [name]: value };
      setVolumes(next);
      localStorage.setItem(VOLUMES, JSON.stringify(next));
      if (name === "Typing") setKeysVolume(value);
      else setVolume(name, value);
    },
  };
}
type SoundState = ReturnType<typeof useSound>;

export const soundName = ({ on, keys }: SoundState) => (on.length > 1 ? `${on.length} sounds` : (on[0] ?? (keys !== "Off" ? "Keys" : "Sound off")));

export function SoundPanel({ sound }: { sound: SoundState }) {
  const slider = (name: Sound | "Typing") => (
    <input type="range" min={5} max={100} value={sound.volume(name)} aria-label={`${name} volume`} onChange={(e) => sound.changeVolume(name, Number(e.target.value))} />
  );
  return (
    <section className="bar" aria-label="Sound">
      <div className="looks">
        <div>
          <h2>Background, one or several together</h2>
          <div className="sounds">
            {SOUNDS.map((name) => (
              <div key={name}>
                <button aria-pressed={sound.on.includes(name)} onClick={() => sound.toggle(name)}>
                  {name}
                </button>
                {sound.on.includes(name) && slider(name)}
              </div>
            ))}
            <div>
              <button aria-pressed={!sound.on.length} onClick={sound.quiet}>
                Quiet
              </button>
            </div>
          </div>
        </div>
        <div>
          <h2>Typing</h2>
          <div className="faces">
            {KEYS.map((name) => (
              <button key={name} aria-pressed={name === sound.keys} onClick={() => sound.changeKeys(name)}>
                {name}
              </button>
            ))}
          </div>
          {sound.keys !== "Off" && slider("Typing")}
        </div>
      </div>
    </section>
  );
}

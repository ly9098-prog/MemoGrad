import type { IRafDriver, ISequence } from "@theatre/core";

export type Reactions = { reaction: ISequence; laughter: ISequence; desk: ISequence; power: ISequence; trip: ISequence };

export function bindReactions({ reaction, laughter, desk, power, trip }: Reactions, rafDriver: IRafDriver, voice: HTMLAudioElement) {
  let lastTap = -Infinity;
  let previewTimer: ReturnType<typeof setTimeout> | undefined;
  const active = new Set<ISequence>();

  function stop() {
    clearTimeout(previewTimer);
    previewTimer = undefined;
    lastTap = -Infinity;
    if (active.has(laughter)) voice.pause();
    for (const sequence of active) {
      sequence.pause();
      sequence.position = 0;
    }
    active.clear();
  }

  function play(sequence: ISequence) {
    if (active.has(sequence)) return;
    active.add(sequence);
    sequence.position = 0;
    void sequence.play({ rafDriver }).then((complete) => {
      if (!complete || !active.delete(sequence)) return;
      sequence.position = 0;
      if (sequence === laughter) voice.pause();
    });
  }

  function greet(now: number, canLaugh = true) {
    if (active.has(laughter)) return;
    if (canLaugh && now - lastTap <= 800) {
      if (!voice.muted) {
        voice.currentTime = 0;
        void voice.play().catch(() => {});
      }
      play(laughter);
    } else {
      if (!voice.muted && voice.readyState === 0) voice.load();
      play(reaction);
    }
    lastTap = now;
  }

  function tapRunner(preview: () => void) {
    if (active.has(trip)) return false;
    if (previewTimer !== undefined) {
      clearTimeout(previewTimer);
      previewTimer = undefined;
      play(trip);
      return true;
    }
    previewTimer = setTimeout(() => {
      previewTimer = undefined;
      preview();
    }, 420);
    return false;
  }

  return { greet, tapRunner, launch: () => play(desk), pressPower: () => play(power), stop, busy: () => active.size > 0 };
}

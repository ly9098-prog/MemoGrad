import type { IRafDriver, ISequence } from "@theatre/core";
import { bindReactions, type Reactions } from "./reactions";
import type { LoadState } from "./resources";
import { chapterTimes, duration, endTime, introEnd, nextStop, playbackRange, scrollPosition } from "./timeline";

export function createRunPace() {
  const stridesPerTile = 4;
  const extraStridesPerSecond = 1.6;
  let held = false;
  let level = 0;
  let offset = 0;

  function stop() {
    held = false;
    level = 0;
  }

  function advance(seconds: number) {
    const previous = level;
    level = held ? Math.min(1, level + seconds / 2.4) : Math.max(0, level - seconds / .8);
    offset = (offset + (previous + level) * .5 * seconds * extraStridesPerSecond) % stridesPerTile;
  }

  return {
    advance, stop,
    hold(pressed: boolean) { held = pressed; },
    get level() { return level; },
    get offset() { return offset; },
  };
}

function bindSwipe(
  element: HTMLElement, signal: AbortSignal,
  destination: (direction: number) => number | undefined, goTo: (end: number) => void,
) {
  let start: Touch | undefined;
  let target: number | undefined;
  const reset = () => { start = undefined; target = undefined; };

  element.addEventListener("touchstart", (event) => {
    reset();
    if (event.touches.length !== 1 || (window.visualViewport?.scale ?? 1) > 1) return;
    if (event.target instanceof Element && event.target.closest("a, [data-controls] button, [data-boost]")) return;
    start = event.touches[0];
  }, { passive: true, signal });
  element.addEventListener("touchmove", (event) => {
    if (!start) return;
    if (!event.cancelable || event.touches.length !== 1) return reset();
    const touch = event.touches[0];
    const vertical = start.clientY - touch.clientY;
    if (Math.abs(vertical) <= Math.abs(start.clientX - touch.clientX)) return reset();
    const end = destination(Math.sign(vertical));
    if (end === undefined) return reset();
    event.preventDefault();
    target = Math.abs(vertical) >= 28 ? end : undefined;
  }, { passive: false, signal });
  element.addEventListener("touchend", () => {
    if (target !== undefined) goTo(target);
    reset();
  }, { signal });
  element.addEventListener("touchcancel", reset, { signal });
}

export function bindPlayback(
  element: HTMLElement, surface: HTMLCanvasElement,
  score: Reactions & { sequence: ISequence; ambient: ISequence; showcase: ISequence }, rafDriver: IRafDriver, voice: HTMLAudioElement,
  onPlaying: (playing: boolean) => void, signal: AbortSignal, wake: () => void,
  poses: { readonly state: LoadState },
) {
  const { sequence, ambient, showcase } = score;
  const reactions = bindReactions(score, rafDriver, voice);
  const pace = createRunPace();
  const ipad = /iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  let run: { end: number; tour: boolean } | null = null;
  let idle = false;
  let posing = false;
  let frozen = false;
  let lastWheel = -Infinity;
  let direction = 0;
  let expectedScroll = -Infinity;
  let seek: number | null = null;
  const travel = () => element.offsetHeight - surface.clientHeight;
  const entering = () => run?.tour && run.end === introEnd;
  const scrollTime = () => scrollPosition(-element.getBoundingClientRect().top, travel());

  function pause() {
    if (!run) return;
    run = null;
    sequence.pause();
    onPlaying(false);
  }

  function setPosing(enabled: boolean) {
    if (enabled === posing) return;
    posing = enabled;
    if (enabled) void showcase.play({ iterationCount: Infinity, rafDriver });
    else showcase.pause();
  }

  function setIdle(enabled: boolean) {
    if (idle === enabled) return;
    idle = enabled;
    if (enabled) void ambient.play({ iterationCount: Infinity, rafDriver });
    else {
      ambient.pause();
      setPosing(false);
      pace.stop();
    }
  }

  function setVisible(visible: boolean) {
    if (!visible) {
      pause();
      reactions.stop();
    }
    setIdle(visible && !frozen);
  }

  function syncScroll() {
    const progress = Math.max(0, (sequence.position - introEnd) / duration);
    const top = scrollY + element.getBoundingClientRect().top + travel() * progress;
    if (Math.abs(scrollY - top) < .5) return;
    window.scrollTo({ top, behavior: "instant" });
    expectedScroll = ipad ? top : scrollY;
  }

  function goTo(end: number, tour = false) {
    pause();
    pace.stop();
    reactions.stop();
    frozen = false;
    setIdle(true);
    seek = null;
    const options = playbackRange(sequence.position, end, tour);
    if (!options) return syncScroll();
    const current = { end, tour };
    run = current;
    onPlaying(!entering());
    wake();
    void sequence.play({ ...options, rafDriver }).then((complete) => {
      if (signal.aborted || run !== current) return;
      if (complete) syncScroll();
      run = null;
      onPlaying(false);
    });
  }

  function toggle() {
    if (run && !entering()) {
      frozen = true;
      setIdle(false);
      return pause();
    }
    if (sequence.position >= endTime - .01) sequence.position = 0;
    goTo(endTime, true);
  }

  function wheel(event: WheelEvent) {
    if (!event.cancelable || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey
      || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    if (!(event.target instanceof Element) || (!element.contains(event.target) && !event.target.closest("header"))) return;
    const { top } = element.getBoundingClientRect();
    if (top > 1 || top < -travel() - 1) return;
    const sign = Math.sign(event.deltaY);
    const tail = direction === sign && event.timeStamp - lastWheel < 350;
    lastWheel = event.timeStamp;
    if (tail || (run && !run.tour && Math.sign(run.end - sequence.position) === sign)) {
      event.preventDefault();
      return;
    }
    const end = nextStop(Math.max(introEnd, sequence.position), sign);
    if (end === undefined) {
      direction = 0;
      if (sequence.position >= introEnd) pause();
      return;
    }
    event.preventDefault();
    direction = sign;
    goTo(end);
  }

  function tick(now: number, delta: number) {
    rafDriver.tick(now);
    setPosing(poses.state === "ready" && idle && !run && Math.abs(sequence.position - chapterTimes[1]) < .4 && !reactions.busy());
    if (showcase.position && (sequence.position <= chapterTimes[0] || sequence.position >= chapterTimes[2])) showcase.position = 0;
    if (idle && !run && !reactions.busy() && Math.abs(sequence.position - chapterTimes[2]) < .5) pace.advance(delta);
    else pace.stop();
    if (run) syncScroll();
    else if (seek !== null) {
      const remaining = seek - sequence.position;
      if (Math.abs(remaining) < .003) {
        sequence.position = seek;
        seek = null;
      } else {
        sequence.position += remaining * (1 - Math.exp(-delta * 14));
      }
    }
  }

  if (ipad) {
    bindSwipe(element, signal, (direction) => {
      const { top } = element.getBoundingClientRect();
      if (top > 1 || top < -travel() - 1) return;
      return nextStop(Math.max(introEnd, sequence.position), direction);
    }, goTo);
  }
  window.addEventListener("scroll", () => {
    if (ipad && run && !entering()) return;
    if (Math.abs(scrollY - expectedScroll) < (ipad ? 1.5 : .5)) return;
    const position = scrollTime();
    if (position === null) return;
    expectedScroll = -Infinity;
    pause();
    reactions.stop();
    seek = position;
    wake();
  }, { passive: true, signal });
  window.addEventListener("wheel", wheel, { passive: false, signal });
  for (const type of ["touchstart", "keydown", "pointerdown"]) {
    window.addEventListener(type, (event) => {
      if (entering() || (event.target instanceof Element && event.target.closest("[data-controls]"))) return;
      pause();
    }, { passive: true, signal });
  }
  window.addEventListener("blur", pace.stop, { signal });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      pace.stop();
      reactions.stop();
    }
  }, { signal });
  signal.addEventListener("abort", () => setVisible(false));
  const anchor = location.hash === "#subjects" ? chapterTimes[1] : location.hash === "#features" ? chapterTimes[3] : undefined;
  sequence.position = anchor ?? 0;
  rafDriver.tick(performance.now());
  if (!sequence.position) goTo(introEnd, true);
  return {
    tick, toggle, goTo, setVisible, syncScroll, pace,
    tapRunner: () => !run && seek === null && reactions.tapRunner(() => goTo(chapterTimes[3])),
    greet: () => { if (!run) reactions.greet(performance.now(), poses.state === "ready"); },
    launch: () => { if (!run) reactions.launch(); },
    pressPower: () => { if (!run) reactions.pressPower(); },
    moving: () => Boolean(run || seek !== null || reactions.busy()),
  };
}

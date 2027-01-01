import type { IRafDriver, ISequence } from "@theatre/core";
import { bindReactions, type Reactions } from "./reactions";
import type { LoadState } from "./resources";
import {
  chapterTimes, duration, endTime, introEnd, nearestStop, nextStop, playbackRange, screenTimes, scrollPosition, snapTime,
  usesTouchNavigation,
} from "./timeline";

const tourStops = [chapterTimes[1], chapterTimes[2], ...screenTimes];
const touchRunwayWait = 1200;
const assetWait = 8000;
const segmentDurationScale = 1.35;
const snapDelay = 380;
const snapRadius = .35;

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
  let verticalLocked = false;
  const reset = () => { start = undefined; target = undefined; verticalLocked = false; };

  element.addEventListener("touchstart", (event) => {
    reset();
    if (event.touches.length !== 1 || (window.visualViewport?.scale ?? 1) > 1) return;
    if (event.target instanceof Element && event.target.closest("[data-boost], input, textarea, select, [contenteditable]")) return;
    start = event.touches[0];
  }, { passive: true, signal });
  element.addEventListener("touchmove", (event) => {
    if (!start) return;
    if (!event.cancelable || event.touches.length !== 1) return reset();
    const touch = event.touches[0];
    const vertical = start.clientY - touch.clientY;
    const horizontal = Math.abs(start.clientX - touch.clientX);
    if (!verticalLocked && horizontal >= 28 && horizontal >= Math.abs(vertical)) return reset();
    const end = destination(Math.sign(vertical) || 1);
    if (end === undefined) return reset();
    event.preventDefault();
    if (Math.abs(vertical) >= 28) verticalLocked = true;
    target = Math.abs(vertical) >= 28 ? end : undefined;
  }, { passive: false, signal });
  element.addEventListener("touchend", (event) => {
    if (target !== undefined) {
      event.preventDefault();
      goTo(target);
    }
    reset();
  }, { passive: false, signal });
  element.addEventListener("touchcancel", reset, { signal });
}

export function bindPlayback(
  element: HTMLElement, surface: HTMLCanvasElement,
  score: Reactions & { sequence: ISequence; ambient: ISequence; showcase: ISequence }, rafDriver: IRafDriver, voice: HTMLAudioElement,
  onPlaying: (playing: boolean) => void, signal: AbortSignal, wake: () => void,
  poses: { readonly state: LoadState },
  readiness: (time: number) => LoadState = () => "ready", initialPosition?: number,
) {
  const { sequence, ambient, showcase } = score;
  const reactions = bindReactions(score, rafDriver, voice);
  const pace = createRunPace();
  const touch = usesTouchNavigation();
  type Run = {
    end: number;
    stop: number;
    tour: boolean;
    waiting?: { target: number; deadline: number };
    anim?: { from: number; to: number; start: number; span: number };
  };
  let run: Run | null = null;
  let hiddenAt = document.hidden ? performance.now() : undefined;
  let inView = true;
  let idle = false;
  let posing = false;
  let frozen = false;
  let expectedScroll = -Infinity;
  let seek: number | null = null;
  let snapTimer: ReturnType<typeof setTimeout> | undefined;
  let waitTimer: ReturnType<typeof setTimeout> | undefined;
  // 钉住区间按 sticky 舞台高度计算：画布在第四幕会缩到 100svh-134px，
  // 若用画布高度换算，滚动位置与场景会互相反馈并在切换点来回跳变。
  // 舞台通过 data-welcome-stage 显式标记，避免依赖「canvas.parentElement 恰好是舞台」的隐式结构。
  const stage = () => surface.closest?.("[data-welcome-stage]") ?? null;
  const travel = () => element.offsetHeight - (stage()?.clientHeight ?? surface.clientHeight);
  const pinned = () => {
    const top = element.getBoundingClientRect().top;
    return top <= 1 && top >= -travel() - 1;
  };
  const entering = () => run?.tour && run.end === introEnd;
  const scrollTime = () => scrollPosition(-element.getBoundingClientRect().top, travel());

  function pause() {
    clearTimeout(waitTimer);
    if (!run) return;
    run = null;
    sequence.pause();
    onPlaying(false);
  }

  function waitFor(current: Run, target: number) {
    const budget = touch && target === chapterTimes[2] ? touchRunwayWait : assetWait;
    current.waiting = { target, deadline: performance.now() + budget };
    clearTimeout(waitTimer);
    waitTimer = setTimeout(wake, budget);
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
    inView = visible;
    if (!visible) {
      clearTimeout(snapTimer);
      pause();
      reactions.stop();
    }
    setIdle(visible && hiddenAt === undefined && !frozen);
  }

  function syncScroll() {
    const progress = Math.max(0, (sequence.position - introEnd) / duration);
    const top = scrollY + element.getBoundingClientRect().top + travel() * progress;
    if (Math.abs(scrollY - top) < .5) return;
    window.scrollTo({ top, behavior: "instant" });
    expectedScroll = touch ? top : scrollY;
  }

  function playSegment(current: Run) {
    if (hiddenAt !== undefined) return;
    const { tour, stop } = current;
    const from = sequence.position;
    const options = playbackRange(from, stop, tour);
    if (!options) {
      run = null;
      onPlaying(false);
      return syncScroll();
    }
    const span = Math.max(1, Math.abs(stop - from) / options.rate * 1000 * segmentDurationScale);
    current.anim = { from, to: stop, start: performance.now(), span };
    wake();
  }

  function goTo(end: number, tour = false) {
    pause();
    pace.stop();
    reactions.stop();
    frozen = false;
    setIdle(hiddenAt === undefined);
    seek = null;
    if (tour) sequence.position = snapTime(sequence.position);
    if (Math.abs(sequence.position - end) < .001) return syncScroll();
    const stop = tour && end === endTime ? nextStop(sequence.position, 1) ?? end : end;
    const current = { end, stop, tour };
    run = current;
    onPlaying(!entering());
    wake();
    if (tour && end === endTime && tourStops.includes(sequence.position)) {
      waitFor(current, stop);
      return;
    }
    playSegment(current);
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

  function tick(now: number, delta: number) {
    if (document.hidden) return;
    if (hiddenAt !== undefined) {
      const elapsed = now - hiddenAt;
      hiddenAt = undefined;
      setIdle(inView && !frozen);
      if (run?.waiting) run.waiting.deadline += elapsed;
      else if (run?.anim) run.anim.start += elapsed;
      else if (run) playSegment(run);
    }
    if (run) setIdle(!run.waiting || sequence.position < screenTimes[0] - .015);
    rafDriver.tick(now);
    if (run?.waiting) {
      const { target, deadline } = run.waiting;
      if (readiness(target) !== "loading" || now >= deadline) {
        clearTimeout(waitTimer);
        run.waiting = undefined;
        playSegment(run);
      } else {
        clearTimeout(waitTimer);
        waitTimer = setTimeout(wake, Math.max(1, deadline - now));
      }
    }
    setPosing(poses.state === "ready" && idle && !run && Math.abs(sequence.position - chapterTimes[1]) < .4 && !reactions.busy());
    if (showcase.position && (sequence.position <= chapterTimes[0] || sequence.position >= chapterTimes[2])) showcase.position = 0;
    if (idle && !run && !reactions.busy() && Math.abs(sequence.position - chapterTimes[2]) < .5) pace.advance(delta);
    else pace.stop();
    if (run?.waiting) return syncScroll();
    if (run?.anim) {
      const { from, to, start, span } = run.anim;
      const progress = Math.max(0, Math.min(1, (now - start) / span));
      const eased = progress < .5 ? 4 * progress ** 3 : 1 - 4 * (1 - progress) ** 3;
      sequence.position = progress === 1 ? to : from + (to - from) * eased;
      if (progress === 1) {
        run.anim = undefined;
        if (run.stop < run.end) {
          run.stop = nextStop(run.stop, 1) ?? run.end;
          waitFor(run, run.stop);
          wake();
        } else {
          run = null;
          onPlaying(false);
        }
      }
      return syncScroll();
    }
    if (seek !== null) {
      const remaining = seek - sequence.position;
      if (Math.abs(remaining) < .003) {
        sequence.position = seek;
        seek = null;
        // 连续跟随滚动；停稳后仅在已临近分幕落点时轻吸附，中段停留保持不动
        clearTimeout(snapTimer);
        snapTimer = setTimeout(() => {
          if (run || seek !== null || !pinned()) return;
          const target = nearestStop(sequence.position);
          if (Math.abs(target - sequence.position) <= snapRadius) goTo(target);
        }, snapDelay);
      } else {
        sequence.position += remaining * (1 - Math.exp(-delta * 5.5));
      }
    }
  }

  if (touch) {
    bindSwipe(element, signal, (direction) => {
      const { top } = element.getBoundingClientRect();
      if (top > 1 || top < -travel() - 1) return;
      const position = run && !run.tour ? run.end : Math.max(introEnd, sequence.position);
      return nextStop(position, direction) ?? (run && !run.tour ? run.end : undefined);
    }, goTo);
  }
  window.addEventListener("scroll", () => {
    if (touch && run && !entering()) return;
    if (Math.abs(scrollY - expectedScroll) < (touch ? 1.5 : .5)) return;
    clearTimeout(snapTimer);
    // 用户滚动优先：先中断程序运镜与反馈动画，再决定是否接管时间轴
    pause();
    reactions.stop();
    if (!pinned()) return;
    const position = scrollTime();
    if (position === null) return;
    expectedScroll = -Infinity;
    seek = position;
    wake();
  }, { passive: true, signal });
  for (const type of ["touchstart", "keydown", "pointerdown"]) {
    window.addEventListener(type, (event) => {
      if (entering() || (event.target instanceof Element && event.target.closest("[data-controls]"))) return;
      if (touch && run && !run.tour && (event.type === "touchstart" || (event as PointerEvent).pointerType === "touch")) return;
      pause();
    }, { passive: true, signal });
  }
  window.addEventListener("blur", pace.stop, { signal });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden || hiddenAt !== undefined) return;
    hiddenAt = performance.now();
    clearTimeout(waitTimer);
    setIdle(false);
    reactions.stop();
  }, { signal });
  signal.addEventListener("abort", () => setVisible(false));
  const anchor = location.hash === "#subjects" ? chapterTimes[1] : location.hash === "#features" ? chapterTimes[3] : undefined;
  sequence.position = initialPosition ?? anchor ?? 0;
  rafDriver.tick(performance.now());
  if (!sequence.position) goTo(introEnd, true);
  return {
    tick, toggle, goTo, setVisible, syncScroll, pace,
    touring: () => run?.tour === true && run.end === endTime,
    destination() {
      if (!run) return seek ?? sequence.position;
      if (run.waiting) return run.waiting.target;
      if (!run.tour) return run.end;
      return sequence.position > introEnd ? run.stop : sequence.position;
    },
    current() { return run?.waiting ? sequence.position : undefined; },
    tapRunner: () => !run && seek === null && reactions.tapRunner(() => goTo(chapterTimes[3])),
    greet: () => { if (!run) reactions.greet(performance.now(), poses.state === "ready"); },
    launch: () => { if (!run) reactions.launch(); },
    pressPower: () => { if (!run) reactions.pressPower(); },
    moving: () => Boolean(run && !run.waiting || seek !== null || reactions.busy()),
  };
}

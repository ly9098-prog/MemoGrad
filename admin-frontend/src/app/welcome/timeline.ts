import state from "./welcome.theatre.json";

export const chapters = ["考研 408", "专项练习", "错题复盘", "小程序一览"];
export const studyUrl = "/welcome/study.glb";
export const deskFrogUrl = "/models/frog-desk.glb?v=3";
export const previewSize = { width: 1137, height: 2184 };
export const previewUrl = (key: string) => "/welcome/" + key + ".webp?v=9a3f3b408";
export const screens = [
  { label: "今日学习", key: "desk", copy: "先看看今天有哪些题该复习，安排好练习量。" },
  { label: "专项刷题", key: "practice", copy: "选一个薄弱考点，集中练习同一类题。" },
  { label: "真题套卷", key: "exam", copy: "用 75 分钟做完 40 道选择题，练好考场节奏。" },
  { label: "错题复盘", key: "report", copy: "回看错题和跳过的题，找出下一轮复习的重点。" },
];

export const chapterTimes = [2, 6, 10, 14];
export const screenTimes = [14, 16, 18, 20];
const stops = [...chapterTimes, ...screenTimes.slice(1)];
export const introEnd = chapterTimes[0];
export const endTime = state.sheetsById.Welcome.sequence.length;
export const duration = endTime - introEnd;

export function usesTouchNavigation() {
  return window.matchMedia?.("(pointer: coarse)").matches === true || /iPad/.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function sceneDestination(time: number) {
  if (time >= (chapterTimes[2] + chapterTimes[3]) / 2) return "phone";
  if (time >= (chapterTimes[1] + chapterTimes[2]) / 2) return "runner";
  return time >= (chapterTimes[0] + chapterTimes[1]) / 2 ? "poses" : "desk";
}

export function scrollPosition(offset: number, travel: number) {
  if (travel <= 0) return null;
  return introEnd + duration * Math.min(1, Math.max(0, offset / travel));
}

export function nextStop(time: number, direction: number) {
  const position = snapTime(time);
  return direction > 0
    ? stops.find((stop) => stop > position)
    : stops.findLast((stop) => stop < position);
}

export function snapTime(time: number) {
  return stops.find(stop => Math.abs(stop - time) <= .015) ?? time;
}

export function nearestStop(time: number) {
  return stops.reduce((nearest, stop) => Math.abs(stop - time) < Math.abs(nearest - time) ? stop : nearest);
}

export function playbackRange(from: number, to: number, tour: boolean) {
  const distance = Math.abs(from - to);
  if (distance < .001) return null;
  const range: [number, number] = [Math.min(from, to), Math.max(from, to)];
  const direction = to > from ? "normal" : "reverse";
  const tourRate = to === introEnd ? 1.8 : 1;
  const rate = tour ? tourRate : Math.max(4 / 1.7, distance / 3.6);
  return { range, direction, rate } as const;
}

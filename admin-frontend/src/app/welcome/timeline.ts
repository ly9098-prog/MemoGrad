import state from "./welcome.theatre.json";

export const chapters = ["考研 408", "专项练习", "错题复盘", "小程序一览"];
export const studyUrl = "/welcome/study.glb";
export const deskFrogUrl = "/models/frog-desk.glb";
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

export function scrollPosition(offset: number, travel: number) {
  if (travel <= 0) return null;
  return introEnd + duration * Math.min(1, Math.max(0, offset / travel));
}

export function nextStop(time: number, direction: number) {
  return direction > 0
    ? stops.find((stop) => stop > time + .015)
    : stops.findLast((stop) => stop < time - .015);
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

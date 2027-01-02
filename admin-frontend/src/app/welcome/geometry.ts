/** 画布局部像素坐标（0..clientWidth / clientHeight），由 world.ts 的投影包围盒给出。 */
export type CanvasArea = { left: number; top: number; width: number; height: number };

/** 视口坐标下的盒模型，来自 getBoundingClientRect。 */
export type ViewportBox = { left: number; top: number; width: number; height: number };

/**
 * 把画布局部坐标映射到舞台坐标系。
 *
 * 第四幕给画布加了 `margin-top` 与 `translateY(...) scale(...)`，热点若直接使用画布局部坐标
 * 会与画面错位（1280×800 下实测偏上约 124px、偏左约 32px）。这里用真实渲染盒（已含 margin 与
 * transform）换算偏移与缩放，后续 CSS 位移或缩放都会被自动吸收，不再需要手工同步常量。
 */
export function mapCanvasArea(
  area: CanvasArea,
  canvasBox: ViewportBox,
  stageBox: ViewportBox,
  canvasSize: { width: number; height: number },
): CanvasArea {
  const scaleX = canvasSize.width > 0 ? canvasBox.width / canvasSize.width : 1;
  const scaleY = canvasSize.height > 0 ? canvasBox.height / canvasSize.height : 1;
  return {
    left: canvasBox.left - stageBox.left + area.left * scaleX,
    top: canvasBox.top - stageBox.top + area.top * scaleY,
    width: area.width * scaleX,
    height: area.height * scaleY,
  };
}

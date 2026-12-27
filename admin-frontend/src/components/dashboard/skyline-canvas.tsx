"use client";

import { useEffect, useRef, useState } from "react";
import { SKYLINE_PALETTE, type SkylineCell } from "@/lib/skyline";

/**
 * Shared isometric activity canvas.
 *
 * Extracted from the admin dashboard's 3D activity relief so the learner
 * workbench renders the exact same geometry, palette and interactions. The
 * owning panel supplies the model (cells/weeks/peak), the view toggle and the
 * readout; this component only draws and reports hover/selection dates.
 */

type Point = [number, number];
type Face = { points: Point[]; cell: number; shade: number };
type SkylineView = "2d" | "3d";
type Engine = { reset: () => void; redraw: () => void; setView: (view: SkylineView) => void };

const MORPH_DURATION_MS = 760;
const MORPH_FRAME_MS = 30;
const ENTRANCE_DURATION_MS = 520;
const ease = (value: number) => value < 0.5 ? 4 * value ** 3 : 1 - (-2 * value + 2) ** 3 / 2;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function SkylineCanvas({
  cells,
  weeks,
  peak,
  view = "3d",
  selectedDate = null,
  onPreview,
  onSelect,
  onClear,
  resetSignal = 0,
  ariaLabel,
  fallbackText = "当前浏览器无法显示活动图，请查看下方记录",
  className = "",
}: {
  cells: SkylineCell[];
  weeks: number;
  peak: number;
  view?: SkylineView;
  selectedDate?: string | null;
  onPreview?: (date: string | null) => void;
  onSelect?: (date: string) => void;
  onClear?: () => void;
  resetSignal?: number;
  ariaLabel: string;
  fallbackText?: string;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const selectedRef = useRef<string | null>(selectedDate);
  const lastViewRef = useRef<SkylineView>(view);
  const callbacksRef = useRef({ onPreview, onSelect, onClear });
  const [unavailable, setUnavailable] = useState(false);
  const hasData = cells.some((cell) => cell.inRange);

  useEffect(() => {
    callbacksRef.current = { onPreview, onSelect, onClear };
  }, [onPreview, onSelect, onClear]);

  useEffect(() => {
    selectedRef.current = selectedDate;
    engineRef.current?.redraw();
  }, [selectedDate]);

  useEffect(() => {
    lastViewRef.current = view;
    engineRef.current?.setView(view);
  }, [view]);

  useEffect(() => {
    engineRef.current?.reset();
  }, [resetSignal]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !hasData) return;
    const context = canvas.getContext("2d");
    if (!context) {
      const frame = requestAnimationFrame(() => setUnavailable(true));
      return () => cancelAnimationFrame(frame);
    }
    setUnavailable(false);

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const activeCells = cells.flatMap((cell, index) => cell.inRange ? [{ cell, index }] : []);
    let target = lastViewRef.current === "3d" ? 1 : 0;
    let progress = target;
    let entrancePlayed = reduce.matches || target === 0;
    let entranceAnimation: Animation | null = null;
    let width = 0;
    let height = 0;
    let pixelRatio = 1;
    let sized = false;
    let yaw = 0;
    let elevation = 0;
    let yawGoal = 0;
    let elevationGoal = 0;
    let hoverIndex: number | null = null;
    let faces: Face[] = [];
    let frame = 0;
    let lastTime = 0;
    let lastDrawAt = 0;
    let visible = false;
    let previewTimer: ReturnType<typeof setTimeout> | undefined;
    let previewIndex: number | null = null;
    let drag: { id: number; x: number; y: number; yaw: number; elevation: number; moved: boolean } | null = null;
    // Hover/selection only changes the outline. Cache the projected terrain
    // until its geometry or backing size changes.
    const terrain = document.createElement("canvas");
    const terrainContext = terrain.getContext("2d");
    let geometryKey = "";
    let facesByCell = new Map<number, Face[]>();

    const selectedIndex = () => cells.findIndex((cell) => cell.date === selectedRef.current);

    const drawTerrain = () => {
      if (!width || !height) return;
      const morph = ease(progress);
      const angle = (Math.PI / 5.5 + yaw) * morph;
      const tilt = Math.PI / 2 + ((Math.PI / 5.4 + elevation) - Math.PI / 2) * morph;
      const sinAngle = Math.sin(angle);
      const cosAngle = Math.cos(angle);
      const sinTilt = Math.sin(tilt);
      const cosTilt = Math.cos(tilt);
      const project = (worldX: number, worldY: number, altitude: number): Point => [
        worldX * cosAngle - worldY * sinAngle,
        (worldX * sinAngle + worldY * cosAngle) * sinTilt - altitude * cosTilt,
      ];
      const raw: Face[] = [];
      activeCells.sort((first, second) =>
        (first.cell.week - second.cell.week) * sinAngle
        + (first.cell.day - second.cell.day) * cosAngle);
      for (const { cell, index } of activeCells) {
        const offset = 0.1 - morph * 0.04;
        const left = cell.week + offset;
        const top = cell.day + offset;
        const right = cell.week + 1 - offset;
        const bottom = cell.day + 1 - offset;
        const wave = clamp((progress - cell.week / Math.max(1, weeks - 1) * 0.32 - cell.day / 6 * 0.06) / 0.62, 0, 1);
        const rise = 1 - (1 - wave) ** 3;
        const high = cell.count && peak > 0 ? 0.2 + (cell.count / peak) ** 0.72 * 6.5 : 0.12;
        const altitude = high * rise;
        const backLeft = project(left, top, altitude);
        const backRight = project(right, top, altitude);
        const frontRight = project(right, bottom, altitude);
        const frontLeft = project(left, bottom, altitude);
        if (morph > 0.005) {
          raw.push({ cell: index, shade: 0.18, points: [project(left, bottom, 0), project(right, bottom, 0), frontRight, frontLeft] });
          raw.push({ cell: index, shade: 0.32, points: [project(right, top, 0), project(right, bottom, 0), frontRight, backRight] });
        }
        raw.push({ cell: index, shade: 0, points: [backLeft, backRight, frontRight, frontLeft] });
      }
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const face of raw) {
        for (const [horizontal, vertical] of face.points) {
          minX = Math.min(minX, horizontal);
          maxX = Math.max(maxX, horizontal);
          minY = Math.min(minY, vertical);
          maxY = Math.max(maxY, vertical);
        }
      }
      const scale = Math.min((width - 28) / Math.max(1, maxX - minX), (height - 44) / Math.max(1, maxY - minY));
      const offsetX = (width - (maxX - minX) * scale) / 2 - minX * scale;
      const offsetY = (height - (maxY - minY) * scale) / 2 - minY * scale;
      const toScreen = ([horizontal, vertical]: Point): Point => [offsetX + horizontal * scale, offsetY + vertical * scale];
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      context.clearRect(0, 0, width, height);
      faces = raw.map((face) => ({ ...face, points: face.points.map(toScreen) }));
      facesByCell = new Map();
      for (const face of faces) {
        const cellFaces = facesByCell.get(face.cell);
        if (cellFaces) cellFaces.push(face);
        else facesByCell.set(face.cell, [face]);
        const cell = cells[face.cell];
        context.beginPath();
        face.points.forEach(([horizontal, vertical], index) => index === 0 ? context.moveTo(horizontal, vertical) : context.lineTo(horizontal, vertical));
        context.closePath();
        context.fillStyle = cell.count == null ? "#f2f4f6" : SKYLINE_PALETTE[cell.level];
        context.fill();
        if (face.shade > 0) {
          context.fillStyle = `rgba(18, 48, 64, ${face.shade})`;
          context.fill();
        }
      }
      context.fillStyle = "#536b7b";
      context.font = `11px ${getComputedStyle(canvas).fontFamily}`;
      context.textAlign = "left";
      const months = new Set<string>();
      let previousEdge = -Infinity;
      for (const cell of cells) {
        if (!cell.inRange || months.has(cell.date.slice(0, 7))) continue;
        months.add(cell.date.slice(0, 7));
        const [labelX, labelY] = toScreen(project(cell.week, 7.8, 0));
        const label = `${Number(cell.date.slice(5, 7))}月`;
        const labelWidth = context.measureText(label).width;
        if (labelX < previousEdge || labelX + labelWidth > width - 4) continue;
        context.fillText(label, labelX, Math.min(height - 4, labelY + 12));
        previousEdge = labelX + labelWidth + 8;
      }
    };

    const draw = () => {
      if (!width || !height) return;
      const nextKey = [width, height, pixelRatio, progress, yaw, elevation].join(":");
      if (!terrainContext || nextKey !== geometryKey) {
        drawTerrain();
        if (terrainContext) {
          if (terrain.width !== canvas.width) terrain.width = canvas.width;
          if (terrain.height !== canvas.height) terrain.height = canvas.height;
          terrainContext.clearRect(0, 0, terrain.width, terrain.height);
          terrainContext.drawImage(canvas, 0, 0);
          geometryKey = nextKey;
        }
      } else {
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(terrain, 0, 0);
      }
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      const highlighted = hoverIndex ?? selectedIndex();
      for (const face of facesByCell.get(highlighted) ?? []) {
        context.beginPath();
        face.points.forEach(([x, y], index) => index === 0 ? context.moveTo(x, y) : context.lineTo(x, y));
        context.closePath();
        context.strokeStyle = "#173f56";
        context.lineWidth = 1.5;
        context.stroke();
      }
    };

    const tick = (now: number) => {
      frame = 0;
      if (lastDrawAt && now - lastDrawAt < MORPH_FRAME_MS) {
        frame = requestAnimationFrame(tick);
        return;
      }
      const elapsed = Math.min(50, now - lastTime);
      lastTime = now;
      lastDrawAt = now;
      progress = reduce.matches ? target : progress + clamp(target - progress, -elapsed / MORPH_DURATION_MS, elapsed / MORPH_DURATION_MS);
      const smoothing = reduce.matches ? 1 : 1 - Math.exp(-elapsed / 90);
      yaw += (yawGoal - yaw) * smoothing;
      elevation += (elevationGoal - elevation) * smoothing;
      if (Math.abs(yawGoal - yaw) < 0.0001) yaw = yawGoal;
      if (Math.abs(elevationGoal - elevation) < 0.0001) elevation = elevationGoal;
      draw();
      if (visible && (progress !== target || yaw !== yawGoal || elevation !== elevationGoal)) frame = requestAnimationFrame(tick);
    };
    const hasMotion = () =>
      progress !== target || yaw !== yawGoal || elevation !== elevationGoal;
    const kick = () => {
      if (frame || !visible || !hasMotion()) return;
      lastTime = performance.now();
      frame = requestAnimationFrame(tick);
    };
    const playEntrance = () => {
      canvas.style.opacity = "";
      if (typeof canvas.animate !== "function") return;
      const animation = canvas.animate(
        [
          { opacity: 0, transform: "translate3d(0, 10px, 0) scale(0.985)" },
          { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
        ],
        { duration: ENTRANCE_DURATION_MS, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "both" },
      );
      entranceAnimation = animation;
      animation.onfinish = () => {
        if (entranceAnimation !== animation) return;
        entranceAnimation = null;
        canvas.style.opacity = "";
        animation.cancel();
      };
    };
    const resize = () => {
      const nextWidth = canvas.clientWidth;
      const nextHeight = canvas.clientHeight;
      const nextRatio = Math.min(2, window.devicePixelRatio || 1);
      if (sized && width === nextWidth && height === nextHeight && pixelRatio === nextRatio) return;
      width = nextWidth;
      height = nextHeight;
      pixelRatio = nextRatio;
      sized = true;
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      draw();
    };
    const inspect = (index: number | null, commit = false) => {
      if (index == null) return;
      if (hoverIndex !== index) {
        hoverIndex = index;
        draw();
      }
      const date = cells[index].date;
      if (commit) {
        clearTimeout(previewTimer);
        previewIndex = null;
        callbacksRef.current.onSelect?.(date);
      } else if (previewIndex !== index) {
        clearTimeout(previewTimer);
        previewIndex = index;
        previewTimer = setTimeout(() => {
          callbacksRef.current.onPreview?.(date);
        }, 100);
      }
    };
    const clearPreview = () => {
      clearTimeout(previewTimer);
      previewIndex = null;
      const hadHover = hoverIndex !== null;
      hoverIndex = null;
      callbacksRef.current.onPreview?.(null);
      if (hadHover) draw();
    };
    const hit = (event: PointerEvent) => {
      const bounds = canvas.getBoundingClientRect();
      const x = event.clientX - bounds.left;
      const y = event.clientY - bounds.top;
      for (let index = faces.length - 1; index >= 0; index -= 1) {
        if (contains(faces[index].points, x, y)) return faces[index].cell;
      }
      return null;
    };
    const pointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      canvas.focus({ preventScroll: true });
      if (target === 1 && event.pointerType === "mouse") {
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY, yaw: yawGoal, elevation: elevationGoal, moved: false };
        canvas.setPointerCapture(event.pointerId);
      }
    };
    const pointerMove = (event: PointerEvent) => {
      if (drag && event.pointerId === drag.id && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 4) {
        drag.moved = true;
        yawGoal = clamp(drag.yaw + (event.clientX - drag.x) * 0.005, -0.35, 0.65);
        elevationGoal = clamp(drag.elevation + (event.clientY - drag.y) * 0.003, -0.22, 0.4);
        clearPreview();
        kick();
      } else if (!drag?.moved && event.pointerType === "mouse") {
        const index = hit(event);
        if (index == null) {
          clearTimeout(previewTimer);
          previewIndex = null;
          if (hoverIndex != null) {
            hoverIndex = null;
            draw();
          }
        } else inspect(index);
      }
    };
    const pointerUp = (event: PointerEvent) => {
      if (event.button !== 0) return;
      if (!drag?.moved) inspect(hit(event), true);
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      drag = null;
    };
    const pointerLeave = () => { if (!drag) clearPreview(); };
    const pointerCancel = () => { drag = null; clearPreview(); };
    const reset = () => { yawGoal = 0; elevationGoal = 0; kick(); };
    const keyDown = (event: KeyboardEvent) => {
      const first = cells.findIndex((cell) => cell.inRange);
      const last = cells.length - 1;
      const moves: Record<string, number> = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };
      if (event.key === "Escape") { callbacksRef.current.onClear?.(); return; }
      if (event.key === "Home" || event.key === "End" || event.key in moves) {
        event.preventDefault();
        const base = hoverIndex ?? (selectedIndex() >= 0 ? selectedIndex() : null);
        const next = event.key === "Home" ? first : event.key === "End" ? last : base == null ? last : base + moves[event.key];
        inspect(clamp(next, first, last), true);
      } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        const selected = selectedIndex();
        const next = selected >= first ? selected : last;
        inspect(next, true);
      }
    };
    engineRef.current = {
      reset,
      redraw: draw,
      setView(next) {
        target = next === "3d" ? 1 : 0;
        if (target === 0) reset();
        kick();
      },
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const visibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) {
        if (!entrancePlayed && target === 1) {
          entrancePlayed = true;
          playEntrance();
        }
        kick();
      }
      else { cancelAnimationFrame(frame); frame = 0; }
    });
    visibility.observe(canvas);
    if (!entrancePlayed) canvas.style.opacity = "0";
    resize();
    reduce.addEventListener("change", kick);
    canvas.addEventListener("pointerdown", pointerDown);
    canvas.addEventListener("pointermove", pointerMove);
    canvas.addEventListener("pointerup", pointerUp);
    canvas.addEventListener("pointerleave", pointerLeave);
    canvas.addEventListener("pointercancel", pointerCancel);
    canvas.addEventListener("keydown", keyDown);
    canvas.addEventListener("blur", pointerLeave);
    canvas.addEventListener("dblclick", reset);
    return () => {
      cancelAnimationFrame(frame);
      entranceAnimation?.cancel();
      canvas.style.opacity = "";
      clearTimeout(previewTimer);
      observer.disconnect();
      visibility.disconnect();
      reduce.removeEventListener("change", kick);
      canvas.removeEventListener("pointerdown", pointerDown);
      canvas.removeEventListener("pointermove", pointerMove);
      canvas.removeEventListener("pointerup", pointerUp);
      canvas.removeEventListener("pointerleave", pointerLeave);
      canvas.removeEventListener("pointercancel", pointerCancel);
      canvas.removeEventListener("keydown", keyDown);
      canvas.removeEventListener("blur", pointerLeave);
      canvas.removeEventListener("dblclick", reset);
      engineRef.current = null;
      terrain.width = 0;
      terrain.height = 0;
    };
  }, [cells, weeks, peak, hasData]);

  if (!hasData) return null;

  return (
    <>
      <canvas
        ref={canvasRef}
        className={className}
        tabIndex={0}
        role="img"
        aria-label={ariaLabel}
      />
      {unavailable ? <p className="absolute inset-x-3 top-[40%] text-center text-[13px] text-muted-foreground">{fallbackText}</p> : null}
    </>
  );
}

function contains(points: Point[], pointerX: number, pointerY: number) {
  let inside = false;
  for (let index = 0, previous = points.length - 1; index < points.length; previous = index++) {
    const [currentX, currentY] = points[index];
    const [previousX, previousY] = points[previous];
    if ((currentY > pointerY) !== (previousY > pointerY) && pointerX < (previousX - currentX) * (pointerY - currentY) / (previousY - currentY) + currentX) inside = !inside;
  }
  return inside;
}

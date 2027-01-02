"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUp, ArrowUpRight, ChevronsRight, Mouse, MousePointerClick, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { loadTheatre } from "@/components/motion/theatre-studio-dev";
import { ProductTour, SubjectPractice } from "./interactive";
import { bindScore } from "./score";
import { bindPlayback } from "./playback";
import { fetchModel, type loadAsset, type LoadState } from "./resources";
import { chapters, chapterTimes, deskFrogUrl, introEnd, screenTimes, studyUrl } from "./timeline";
import state from "./welcome.theatre.json";
import styles from "./welcome.module.css";
import { mapCanvasArea } from "./geometry";

const motionMedia = "(prefers-reduced-motion: no-preference) and (min-height: 511px)";
const startupTimeout = 10000;

export function HeroScene({ children, web, repository }: { children: ReactNode; web: string; repository: string }) {
  const section = useRef<HTMLElement>(null);
  const headerBar = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const copyEdge = useRef(0);
  const hotspot = useRef<HTMLButtonElement>(null);
  const boost = useRef<HTMLButtonElement>(null);
  const keyboard = useRef<HTMLButtonElement>(null);
  const mouse = useRef<HTMLButtonElement>(null);
  const power = useRef<HTMLButtonElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const [muted, setMuted] = useState(false);
  const playback = useRef<ReturnType<typeof bindPlayback> | null>(null);
  const [screen, setScreen] = useState(0);
  const pendingPosition = useRef<number | undefined>(undefined);
  const scrollIntent = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [chapter, setChapter] = useState(0);
  const [runnerHint, setRunnerHint] = useState<"new" | "seen" | "found">("new");
  const [mode, setMode] = useState<"pending" | "static" | "animated">("pending");
  const [headerOnDark, setHeaderOnDark] = useState(false);
  const ready = mode === "animated";
  const [assetState, setAssetState] = useState<LoadState>("ready");
  const activeAsset = useRef<ReturnType<typeof loadAsset> | undefined>(undefined);

  useEffect(() => {
    const stage = section.current;
    if (!stage || !ready || (chapter !== 1 && chapter !== 2)) return;
    const caption = stage.querySelector<HTMLElement>(`.${styles.hero} > div:not([inert])`);
    if (!caption) return;
    const measure = () => {
      const range = document.createRange();
      let edge = 0;
      caption.querySelectorAll("h2, p, button").forEach(item => {
        range.selectNodeContents(item);
        edge = Math.max(edge, range.getBoundingClientRect().right);
      });
      copyEdge.current = edge - stage.getBoundingClientRect().left;
      stage.style.setProperty("--copy-edge", copyEdge.current + "px");
    };
    const observer = new ResizeObserver(measure);
    observer.observe(caption);
    observer.observe(stage);
    return () => {
      observer.disconnect();
      copyEdge.current = 0;
      stage.style.removeProperty("--copy-edge");
    };
  }, [chapter, ready]);

  useLayoutEffect(() => {
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (navigation?.type !== "reload" || !matchMedia(motionMedia).matches) return;
    const restoration = history.scrollRestoration;
    history.scrollRestoration = "manual";
    if (location.hash === "#features" || location.hash === "#subjects") {
      history.replaceState(history.state, "", location.pathname + location.search);
    }
    window.scrollTo({ top: 0, behavior: "instant" });
    return () => { history.scrollRestoration = restoration; };
  }, []);

  useLayoutEffect(() => {
    if (ready) playback.current?.syncScroll();
  }, [ready]);

  useEffect(() => {
    const stage = section.current;
    const surface = canvas.current;
    const touchpoint = hotspot.current;
    const keys = keyboard.current;
    const deviceMouse = mouse.current;
    const powerSwitch = power.current;
    const voice = audio.current;
    if (!stage || !surface) return;
    const preference = matchMedia(motionMedia);
    let controller: AbortController;

    async function start(element: HTMLElement, target: HTMLCanvasElement, button: HTMLButtonElement, signal: AbortSignal) {
      if (!keys || !deviceMouse || !powerSwitch || !voice) return;
      const context = target.getContext("webgl2", { alpha: true, antialias: true, stencil: true });
      if (!context?.getContextAttributes()?.stencil) {
        setMode("static");
        return;
      }
      let dirty = true;
      let frame = 0;
      let visible = false;
      function wake() {
        if (visible && !frame && !signal.aborted) frame = requestAnimationFrame(draw);
      }
      function invalidate() {
        dirty = true;
        wake();
      }
      const [{ project, createRafDriver, types }, world] = await Promise.all([
        loadTheatre().then(async ({ getProject, createRafDriver, types }) => {
          const project = getProject("MemoGrad Milk Frog", { state });
          await project.ready;
          return { project, createRafDriver, types };
        }),
        Promise.all([
          import("./world"),
          fetchModel(studyUrl, signal),
          fetchModel(deskFrogUrl, signal),
        ]).then(async ([{ createWorld }, study, frog]) => {
          if (signal.aborted) return;
          const scene = await createWorld(target, context, signal, invalidate, study, frog);
          if (scene) signal.addEventListener("abort", scene.dispose, { once: true });
          return scene;
        }),
      ]);
      if (signal.aborted || !world) return;
      let previousState: LoadState | undefined;
      keys.addEventListener("click", (event) => {
        const rect = keys.getBoundingClientRect();
        world.strike(event.detail ? (event.clientX - rect.left) / rect.width : .5,
          event.detail ? (event.clientY - rect.top) / rect.height : .5);
        invalidate();
      }, { signal });
      const score = bindScore(project, types);
      const driver = createRafDriver({ name: "MemoGrad" });
      const initial = pendingPosition.current;
      pendingPosition.current = undefined;
      const controls = bindPlayback(element, target, score, driver, voice, setPlaying, signal, wake, world.poses,
        world.readiness, initial);
      playback.current = controls;
      let pointer = 0;
      let look = 0;
      const aim = { horizontal: .5, vertical: .5, amount: 0 };
      const focus = { ...aim };
      const approach = (current: number, end: number, speed: number) =>
        Math.abs(end - current) < .0001 ? end : current + (end - current) * speed;
      let previous = -1;
      let previousScreen = -1;
      const unsubscribe = score.subscribe(driver, invalidate);
      const startTime = performance.now();
      let last = startTime;
      let painted = -Infinity;
      // 第四幕画布带 margin-top 与 translate/scale，热点必须按真实渲染盒换算，否则会与画面错位。
      let frameRects: { canvas: DOMRect; stage: DOMRect; size: { width: number; height: number } } | undefined;
      const boxes = () => {
        if (!frameRects) {
          const stageBox = element.querySelector("[data-welcome-stage]") ?? element;
          frameRects = {
            canvas: target.getBoundingClientRect(),
            stage: stageBox.getBoundingClientRect(),
            size: { width: target.clientWidth, height: target.clientHeight },
          };
        }
        return frameRects;
      };
      function align(control: HTMLButtonElement, area: { left: number; top: number; width: number; height: number }, shown: boolean) {
        if (control.hidden === shown) control.hidden = !shown;
        if (!shown) return;
        const { canvas, stage, size } = boxes();
        const mapped = mapCanvasArea(area, canvas, stage, size);
        control.dataset.canvasArea = JSON.stringify(area);
        const position = `translate(${mapped.left}px, ${mapped.top}px)`;
        if (control.style.transform !== position) control.style.transform = position;
        if (control.style.width !== mapped.width + "px") control.style.width = mapped.width + "px";
        if (control.style.height !== mapped.height + "px") control.style.height = mapped.height + "px";
      }
      const draw = (now: number) => {
        frame = 0;
        frameRects = undefined;
        if (!visible || document.hidden || signal.aborted) return;
        const delta = Math.min(Math.max(0, now - last) / 1000, .14);
        world.sampleFrame(now - last);
        last = now;
        controls.tick(now, delta);
        world.prepare(controls.destination(), score.sequence.position >= introEnd, controls.current(), controls.touring());
        const moving = controls.moving() || world.waving(now) || pointer !== look || focus.amount !== aim.amount
          || focus.horizontal !== aim.horizontal || focus.vertical !== aim.vertical;
        if (previous !== 3 || moving || dirty || process.env.NODE_ENV === "development") wake();
        if (!moving && (!dirty || (previous !== 1 && previous !== 2 && now - painted < 32))) return;
        painted = now;
        dirty = false;
        look = approach(look, pointer, 1 - Math.exp(-delta * 5));
        const speed = 1 - Math.exp(-delta * 12);
        focus.horizontal = approach(focus.horizontal, aim.horizontal, speed);
        focus.vertical = approach(focus.vertical, aim.vertical, speed);
        focus.amount = approach(focus.amount, aim.amount, speed);
        const pose = score.read(controls.pace.offset, controls.pace.level);
        const { scenery: scene, phone: device } = pose;
        const current = Math.max(0, Math.min(chapters.length - 1, Math.round(scene.chapter)));
        if (boost.current && (current === 2 || previous === 2)) {
          const progress = pose.boost.toFixed(3);
          if (boost.current.style.getPropertyValue("--boost") !== progress) boost.current.style.setProperty("--boost", progress);
        }
        world.render(pose, now, look, focus, copyEdge.current);
        const active = Math.max(0, Math.min(screenTimes.length - 1, Math.round(device.screen)));
        if (current === 1) activeAsset.current = world.poses;
        else if (current === 2) activeAsset.current = world.runnerAsset;
        else activeAsset.current = current === 3 ? world.screen(active) : undefined;
        const status = activeAsset.current?.state ?? (current === 2 ? "loading" : "ready");
        if (previousState !== status) {
          previousState = status;
          setAssetState(status);
        }
        const interactive = scene.caption > .99 && score.sequence.position >= 1.8 && (current !== 2 || status === "ready");
        align(button, world.bounds, interactive);
        align(keys, world.keysArea, interactive && !current);
        align(deviceMouse, world.mouseArea, interactive && !current);
        align(powerSwitch, world.powerArea, interactive && !current);
        if (previousScreen !== active) {
          previousScreen = active;
          setScreen(active);
        }
        if (previous !== current) {
          previous = current;
          setChapter(current);
        }
        if (element.style.getPropertyValue("--depth") !== String(scene.depth)) {
          element.style.setProperty("--depth", String(scene.depth));
        }
        if (element.style.getPropertyValue("--caption") !== String(scene.caption)) {
          element.style.setProperty("--caption", String(scene.caption));
          element.toggleAttribute("data-flying", scene.caption < .01);
        }
        if (element.style.getPropertyValue("--sunlight") !== String(scene.sunlight)) {
          element.style.setProperty("--sunlight", String(scene.sunlight));
        }
        if (element.style.getPropertyValue("--haze") !== String(scene.haze)) {
          element.style.setProperty("--haze", String(scene.haze));
        }
      };
      const syncVisibility = () => {
        cancelAnimationFrame(frame);
        frame = 0;
        if (!visible || document.hidden) world.prepare(null);
        else invalidate();
      };
      const observer = new IntersectionObserver((entries) => {
        const entry = entries.reduce((latest, next) => next.time >= latest.time ? next : latest);
        visible = entry.isIntersecting;
        controls.setVisible(visible);
        syncVisibility();
      });
      const size = new ResizeObserver(world.resize);
      observer.observe(element);
      document.addEventListener("visibilitychange", syncVisibility, { signal });
      size.observe(target);
      const release = () => {
        pointer = 0;
        wake();
      };
      window.addEventListener("pointermove", (event) => {
        if (event.pointerType !== "mouse") return release();
        pointer = event.clientX / innerWidth - .5;
        wake();
      }, { signal });
      document.documentElement.addEventListener("pointerleave", release, { signal });
      window.addEventListener("blur", release, { signal });
      button.addEventListener("pointermove", (event) => {
        if (event.pointerType === "touch") return;
        const rect = button.getBoundingClientRect();
        aim.horizontal = (event.clientX - rect.left) / rect.width;
        aim.vertical = 1 - (event.clientY - rect.top) / rect.height;
        aim.amount = 1;
      }, { signal });
      button.addEventListener("pointerleave", () => { aim.amount = 0; wake(); }, { signal });
      signal.addEventListener("abort", () => {
        cancelAnimationFrame(frame);
        unsubscribe();
        observer.disconnect();
        size.disconnect();
        playback.current = null;
        activeAsset.current = undefined;
        element.style.removeProperty("--sunlight");
        element.style.removeProperty("--haze");
        element.style.removeProperty("--caption");
        element.style.removeProperty("--depth");
        element.removeAttribute("data-flying");
      });
      visible = true;
      draw(startTime);
      setMode("animated");
    }

    function sync() {
      controller?.abort();
      controller = new AbortController();
      setMode(preference.matches ? "pending" : "static");
      setChapter(0);
      if (!preference.matches || !stage || !surface || !touchpoint) return;
      const { signal } = controller;
      const timeout = setTimeout(() => {
        controller.abort();
        setMode("static");
      }, startupTimeout);
      signal.addEventListener("abort", () => clearTimeout(timeout), { once: true });
      surface.addEventListener("webglcontextlost", () => {
        controller.abort();
        setMode("static");
        setChapter(0);
      }, { signal });
      void start(stage, surface, touchpoint, signal).catch((error) => {
        if (signal.aborted) return;
        controller.abort();
        setMode("static");
        setChapter(0);
        console.error("MemoGrad 3D preview unavailable", error);
      }).finally(() => clearTimeout(timeout));
    }

    const navigateHistory = (event: Event) => {
      if (playback.current) return;
      if (event.type === "hashchange" && location.hash === "#features"
        && pendingPosition.current !== undefined && pendingPosition.current >= chapterTimes[3]) return;
      pendingPosition.current = location.hash === "#features" ? chapterTimes[3]
        : location.hash === "#subjects" ? chapterTimes[1] : chapterTimes[0];
    };
    const scrollBeforeReady = () => {
      if (scrollIntent.current && !playback.current && stage && stage.getBoundingClientRect().bottom > 0) {
        pendingPosition.current = chapterTimes[0];
      }
    };
    const scrollInput = (event: Event) => {
      if (event instanceof KeyboardEvent && !["Home", "End", "ArrowUp", "ArrowDown", "PageUp", "PageDown", " "].includes(event.key)) return;
      scrollIntent.current = true;
    };
    sync();
    const navigate = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const anchor = event.target.closest<HTMLAnchorElement>('a[href="#top"], a[href="#subjects"], a[href="#features"]');
      if (!anchor || event.defaultPrevented) return;
      pendingPosition.current = anchor.hash === "#features" ? chapterTimes[3]
        : anchor.hash === "#subjects" ? chapterTimes[1] : chapterTimes[0];
    };
    document.addEventListener("click", navigate);
    window.addEventListener("popstate", navigateHistory);
    window.addEventListener("hashchange", navigateHistory);
    window.addEventListener("scroll", scrollBeforeReady, { passive: true });
    for (const type of ["wheel", "touchmove", "keydown"]) window.addEventListener(type, scrollInput, { passive: true });
    preference.addEventListener("change", sync);
    return () => {
      controller.abort();
      document.removeEventListener("click", navigate);
      window.removeEventListener("popstate", navigateHistory);
      window.removeEventListener("hashchange", navigateHistory);
      window.removeEventListener("scroll", scrollBeforeReady);
      for (const type of ["wheel", "touchmove", "keydown"]) window.removeEventListener(type, scrollInput);
      preference.removeEventListener("change", sync);
    };
  }, []);

  function goTo(index: number) {
    playback.current?.goTo(chapterTimes[index]);
  }

  const nextScreen = (screen + 1) % screenTimes.length;
  const phoneStatus = chapter === 3 && assetState !== "ready"
    ? assetState === "failed" ? "预览加载失败，点击重试" : "预览加载中…"
    : undefined;
  const poseHint = assetState === "failed" ? "点击重试动作" : assetState === "loading" ? "点按打招呼" : "连点逗我笑";
  const greeting = assetState === "ready" ? "点按打招呼，连点逗笑奶蛙" : poseHint;
  const action = ["进入书房", greeting, "打开小程序预览", nextScreen ? "切换下一页" : "返回第一页"][chapter];
  const teaseRunner = chapter === 2 && runnerHint !== "found";
  const hint = chapter === 1 ? poseHint : teaseRunner ? "连点奶蛙试试" : action;
  const releaseBoost = () => playback.current?.pace.hold(false);
  function interact() {
    if (phoneStatus || (chapter === 1 && assetState === "failed")) activeAsset.current?.retry();
    else if (chapter === 1) playback.current?.greet();
    else if (chapter === 2) {
      if (playback.current?.tapRunner()) setRunnerHint("found");
    } else if (chapter === 3) playback.current?.goTo(screenTimes[nextScreen]);
    else goTo(chapter + 1);
  }

  // 顶栏保持全透明；只有当深色区块滑到 76px 顶栏下方时才切换前景色，保证导航与字标可读。
  useEffect(() => {
    const bar = headerBar.current;
    if (!bar) return;
    let observer: IntersectionObserver | undefined;
    let frame = 0;
    const watch = () => {
      observer?.disconnect();
      if (typeof IntersectionObserver === "undefined") return setHeaderOnDark(false);
      const bands = Array.from(document.querySelectorAll<HTMLElement>("[data-header-contrast]"));
      const height = bar.offsetHeight;
      if (!bands.length || !height) return setHeaderOnDark(false);
      const hits = new Set<Element>();
      observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) hits.add(entry.target);
          else hits.delete(entry.target);
        }
        setHeaderOnDark(hits.size > 0);
      }, { rootMargin: `0px 0px -${Math.max(0, Math.round(window.innerHeight - height))}px 0px`, threshold: 0 });
      for (const band of bands) observer.observe(band);
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(watch); };
    schedule();
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, []);

  const practice = <SubjectPractice />;
  return (
    <>
      <link rel="preload" as="image" href="/welcome/desk-preview.webp" fetchPriority="high" media={motionMedia} />
      <header className={styles.header} ref={headerBar} data-on-dark={headerOnDark ? "true" : undefined}>
        <a className={styles.brand} href="#top" aria-label="MemoGrad 首页" onClick={() => { pendingPosition.current = chapterTimes[0]; }}>
          <Image src="/welcome/memograd-mark.svg" width={36} height={36} unoptimized alt="" />
          <span>Memo<em>Grad</em></span>
        </a>
        <nav aria-label="页面导航" className={styles.navigation}>
          <a href="#subjects" onClick={(event) => { pendingPosition.current = chapterTimes[1]; if (ready) { event.preventDefault(); goTo(1); } }}>四科试练</a>
          <a href="#features" onClick={(event) => { if (ready) { event.preventDefault(); goTo(3); } }}>产品功能</a>
          <a href="/welcome/help">常见问题</a>
          <a href={repository} target="_blank" rel="noreferrer">GitHub <ArrowUpRight size={16} aria-hidden /></a>
        </nav>
        <Link className={styles.login} href={web + "/account/login"}>登录 / 注册 <ArrowUpRight size={18} aria-hidden /></Link>
      </header>
      <main>
        <section className={styles.journey} ref={section} data-ready={ready} data-pending={mode === "pending"} data-scene={chapter} aria-label="MemoGrad 产品介绍">
          <div className={styles.stage} data-welcome-stage>
            <div className={styles.landscape} aria-hidden="true"><div className={styles.sun} /></div>
            <canvas ref={canvas} aria-hidden="true" />
            {chapter === 2 && assetState !== "ready" && (
              <Image className={styles.runPoster} src="/welcome/run-poster.webp" alt="" width={880} height={960} unoptimized />
            )}
            <audio ref={audio} preload="none" muted={muted} src="/welcome/laugh.mp3" />
            <button ref={keyboard} data-controls className={styles.prop} aria-label="敲键盘，点亮键帽"
              disabled={!ready || playing || chapter !== 0}><span>敲敲键盘</span></button>
            <button ref={mouse} data-controls className={styles.prop} aria-label="点鼠标，发射星星"
              onClick={() => playback.current?.launch()} disabled={!ready || playing || chapter !== 0}><span>发射星星</span></button>
            <button ref={hotspot} className={styles.hotspot} data-controls data-hotspot disabled={!ready || playing}
              style={phoneStatus ? { "--preview-offset": screen * 100 / (screenTimes.length - 1) + "%" } as CSSProperties : undefined}
              data-preview-poster={phoneStatus ? "" : undefined}
              aria-label={chapter === 2 ? "单击打开小程序预览，连点两下奶蛙试试" : phoneStatus ?? action} onClick={interact}
              aria-disabled={phoneStatus && assetState === "loading" ? true : undefined}
              data-run-hint={chapter === 2 && runnerHint === "new" ? "" : undefined}>
              {phoneStatus ? (
                <span className={styles.phoneStatus} role="status">
                  {assetState === "failed" ? <>预览加载失败<br />点击重试</> : phoneStatus}
                </span>
              ) : (
                <span aria-hidden><MousePointerClick size={19} /><span onAnimationEnd={() => {
                  if (teaseRunner) setRunnerHint("seen");
                }}>{hint}</span></span>
              )}
            </button>
            <button ref={power} data-controls className={`${styles.prop} ${styles.power}`} aria-label="按下电脑开关，看看奶蛙的反应"
              onClick={() => playback.current?.pressPower()} disabled={!ready || playing || chapter !== 0}><span>按下开关</span></button>
            <div className={styles.hero}>
              <div inert={chapter !== 0}>{children}</div>
              {ready && (
                <>
                  <div inert={chapter !== 1}>
                    <div className={styles.copy}>
                      <h2>从一个考点<br />开始练。</h2>
                      <p>选一门课，试做一题。答完就能看解析。</p>
                      {practice}
                    </div>
                  </div>
                  <div inert={chapter !== 2}>
                    <div className={styles.copy}>
                      <h2>让错题，<br />变成得分点。</h2>
                      <p>跟着复习计划，重做上次卡住的题。<br />对照解析，看看这次思路哪里变了。</p>
                      <div className={styles.actions}>
                        <button className={styles.primary} onClick={() => goTo(3)}>查看小程序 <ArrowRight size={21} aria-hidden /></button>
                        {assetState === "failed" ? (
                          <button className={styles.secondary} disabled={playing} onClick={() => activeAsset.current?.retry()}>
                            重新加载跑道
                          </button>
                        ) : <button ref={boost} data-boost className={`${styles.secondary} ${styles.boost}`} disabled={playing || assetState !== "ready"}
                          onPointerDown={(event) => {
                            if (!event.isPrimary || event.button !== 0) return;
                            event.currentTarget.setPointerCapture(event.pointerId);
                            playback.current?.pace.hold(true);
                          }}
                          onPointerUp={releaseBoost} onPointerCancel={releaseBoost} onLostPointerCapture={releaseBoost}
                          onBlur={releaseBoost} onContextMenu={(event) => event.preventDefault()}
                          onKeyDown={(event) => {
                            if (event.key === " " || event.key === "Enter") {
                              event.preventDefault();
                              if (!event.repeat) playback.current?.pace.hold(true);
                            }
                          }}
                          onKeyUp={(event) => { if (event.key === " " || event.key === "Enter") releaseBoost(); }}>
                          <ChevronsRight size={21} aria-hidden />{assetState === "ready" ? "按住加速" : "加载跑道中…"}
                        </button>}
                      </div>
                    </div>
                  </div>
                  <div inert={chapter !== 3}>
                    <ProductTour web={web} screen={screen} onSelect={(index) => playback.current?.goTo(screenTimes[index])} />
                  </div>
                </>
              )}
            </div>
            {ready && (
              <div className={styles.controls} data-controls>
                {chapter < 3 ? (
                  <button onClick={() => goTo(chapter + 1)}><Mouse size={19} />{chapter ? "继续向下" : "滚动探索"}<ArrowDown size={16} /></button>
                ) : screen < screenTimes.length - 1 ? (
                  <button onClick={() => playback.current?.goTo(screenTimes[screen + 1])}>下一页 <ArrowDown size={16} /></button>
                ) : (
                  <button onClick={() => goTo(0)}>回到开头 <ArrowUp size={16} /></button>
                )}
                {chapter === 1 && (
                  <button className={styles.sound} aria-label={muted ? "开启笑声" : "关闭笑声"} onClick={() => setMuted(!muted)}>
                    {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
                  </button>
                )}
                <nav aria-label="场景切换" style={{ "--chapter": chapter } as CSSProperties}>
                  <button data-playback aria-label={playing ? "暂停动画" : "播放动画"} onClick={() => playback.current?.toggle()}>
                    {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
                  </button>
                  {chapters.map((title, index) => (
                    <button key={title} aria-label={title} aria-current={index === chapter ? "step" : undefined} onClick={() => goTo(index)}>
                      0{index + 1}
                    </button>
                  ))}
                </nav>
              </div>
            )}
          </div>
        </section>
        {!ready && (
          <div className={styles.staticTour}>
            {practice}
            <ProductTour web={web} screen={screen} staticPreview onSelect={index => {
              scrollIntent.current = false;
              pendingPosition.current = screenTimes[index];
              setScreen(index);
            }} />
          </div>
        )}
      </main>
    </>
  );
}

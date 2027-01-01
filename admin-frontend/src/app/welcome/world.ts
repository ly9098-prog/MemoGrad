import {
  AlwaysStencilFunc, DirectionalLight, EqualStencilFunc, Group, HemisphereLight, LoadingManager, type Material, MathUtils, Mesh,
  MeshBasicMaterial, PerspectiveCamera, PlaneGeometry,
  ReplaceStencilOp, Scene, type SkinnedMesh, Vector3, WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

import { optimizeFrogSkin } from "./clay";
import { handWeights, laughPose, stanceWeights, type PointerFocus } from "./frog";
import { createDeskWipe, createDissolve, createKeycaps, createLens, createReflection } from "./optics";
import { createPhone, phoneFrame } from "./phone";
import { createPreparation, drawClipped } from "./preparation";
import { clay, studio } from "./quality.json";
import { fetchModel, loadAsset } from "./resources";
import { createRoomCache } from "./room-cache";
import { createRunner } from "./runner";
import { chapterTimes, sceneDestination, screenTimes, usesTouchNavigation } from "./timeline";
import type { Frame } from "./score";

type Model = Awaited<ReturnType<typeof fetchModel>>;

export async function createWorld(
  canvas: HTMLCanvasElement, context: WebGL2RenderingContext, signal: AbortSignal, invalidate: () => void,
  study: Model, deskFrog: Model,
) {
  const manager = new LoadingManager();
  signal.addEventListener("abort", () => manager.abort(), { once: true });
  const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
  const parse = ({ bytes, directory }: Model) => loader.parseAsync(bytes, directory);
  const [{ scene: model }, { scene: character, parser }] = await Promise.all([
    parse(study), parse(deskFrog),
  ]);
  if (signal.aborted) return;

  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true, stencil: true });
  renderer.autoClear = false;
  const preparation = createPreparation(signal, invalidate);
  const touch = usesTouchNavigation();
  let phone: ReturnType<typeof createPhone> | undefined;
  let targetScreen = 0;
  const desk = new Scene();
  const rooms = new Scene();
  const keyLight = new DirectionalLight(studio.key.color, studio.key.intensity / (1 + clay.wrap));
  keyLight.position.fromArray(studio.key.position);
  const fillLight = new HemisphereLight(studio.sky, studio.bounce, studio.fill);
  fillLight.groundColor.lerp(keyLight.color, clay.wrap);
  // 暖色轮廓光：从右后方勾出奶蛙与电脑边缘，补足平面光影层次（不启用实时阴影）
  const rimLight = new DirectionalLight(studio.rim.color, studio.rim.intensity);
  rimLight.position.fromArray(studio.rim.position);
  rooms.add(keyLight, fillLight, rimLight);
  let track: ReturnType<typeof createRunner> | undefined;
  let runnerAsset: ReturnType<typeof loadAsset> | undefined;
  function loadRunner(priority: RequestPriority) {
    runnerAsset ??= loadAsset(async () => {
      const [stride] = await Promise.all([
        fetchModel("/models/run.glb", signal, priority).then(async model => {
          if (await preparation.waitForScene("runner")) return parse(model);
        }),
        preparation.enqueue(() => {
          track ??= createRunner(renderer, keyLight, fillLight, preparation);
        }, 30, "runner"),
      ]);
      if (signal.aborted || !track || !stride) return;
      await track.attach(stride);
    }, signal, invalidate, { waitForScene: retrying => preparation.waitForScene("runner", retrying) });
  }
  const foreground = new Scene();
  const dissolve = createDissolve();
  const deskWipe = createDeskWipe();
  void preparation.enqueue(() => renderer.compileAsync(deskWipe.plane, deskWipe.camera), 30, "runner")
    .catch(error => console.warn("Desk transition preparation failed", error));
  const lens = createLens();
  const reflection = new Mesh(new PlaneGeometry(6, 4.45), createReflection(studio.glass, 6 / 4.45, lens));
  const deskCamera = new PerspectiveCamera();
  reflection.position.set(0, 3.86, .227);
  reflection.material.depthTest = false;
  reflection.material.stencilWrite = true;
  reflection.material.stencilFunc = EqualStencilFunc;
  reflection.material.stencilRef = 1;
  const landing = new Vector3();
  const camera = new PerspectiveCamera(38, 1, .05, 100);
  const screen = new Vector3();
  const solid = new MeshBasicMaterial({ vertexColors: true, color: clay.tint });
  const shadow = new MeshBasicMaterial({ vertexColors: true, transparent: true });
  const portal = new MeshBasicMaterial({
    colorWrite: false, stencilWrite: true, stencilRef: 1, stencilZPass: ReplaceStencilOp,
  });
  const interior = solid.clone();
  interior.stencilWrite = true;
  interior.stencilRef = 1;

  const characterMaterials = new Set<Material>();
  character.position.set(.1, 1.84, -5.22);

  function pivotAt(scene: Scene, object: Mesh, origin: [number, number, number]) {
    const pivot = new Group();
    scene.add(pivot);
    pivot.position.set(...origin);
    pivot.attach(object);
    return pivot;
  }

  function place(name: string, scene: Scene, material: MeshBasicMaterial, ...origin: [number, number, number]) {
    const object = model.getObjectByName(name) as Mesh;
    (object.material as Material).dispose();
    object.material = material;
    return pivotAt(scene, object, origin);
  }

  function placeFrog(name: string, ...origin: [number, number, number]) {
    const object = character.getObjectByName(name) as Mesh;
    object.position.set(0, 0, 0);
    object.quaternion.identity();
    object.scale.setScalar(1);
    const material = object.material as Material;
    material.stencilWrite = true;
    material.stencilRef = 1;
    characterMaterials.add(material);
    return pivotAt(rooms, object, origin);
  }

  place("Console", desk, solid, 0, 0, 0);
  const power = place("Power", desk, solid, 2.656, .891, .219);
  const indicator = solid.clone();
  place("Indicator", desk, indicator, 1.891, .884, .183);
  place("Ground", desk, shadow, 0, 0, 0);
  place("Window", desk, portal, 0, 0, 0).renderOrder = 1;
  const keyboard = createKeycaps(model.getObjectByName("Keys")!.scale.y, solid.clone());
  place("Keys", desk, keyboard.material, 0, .58, 1.81);
  const mouse = place("Mouse", desk, solid, 4.44, .12, 1.98);
  const glint = place("Glint", desk, solid, -4.39, 5.44, -.2);
  const star = place("Twinkle", desk, solid, -4.9, 4.57, -.37);
  const pencil = place("Pencil", desk, solid, 4.66, 3.31, -.03);
  const check = place("Check", desk, solid, 3.37, 6.32, .58);
  const backdrop = interior.clone();
  backdrop.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <colorspace_fragment>",
      "gl_FragColor = sRGBTransferOETF(gl_FragColor);");
  };
  const studyProps = place("Study", rooms, backdrop, 0, 0, 0);
  const books = place("Books", rooms, backdrop, 0, 0, 0);
  const roomCache = createRoomCache(renderer, rooms, camera, [studyProps, books]);
  let frogMesh = character.getObjectByName("Frog") as SkinnedMesh;
  optimizeFrogSkin(frogMesh);
  const frog = placeFrog("Frog", .1, 3.17, -5.22);
  frogMesh.frustumCulled = false;
  const feet = frogMesh.skeleton.getBoneByName("Soles")!;
  frogMesh.add(frogMesh.skeleton.getBoneByName("Torso")!);
  rooms.add(feet);
  feet.position.copy(character.position);
  const contact = interior.clone();
  contact.transparent = true;
  contact.depthWrite = false;
  feet.attach(place("Contact", rooms, contact, .1, 1.84, -5.22));
  const smile = placeFrog("Smile", .1, 2.91, -5.22);
  const mouth = placeFrog("Laughter", .1, 2.91, -5.22);
  let firstAttempt = true;
  const poses = loadAsset(async () => {
    const usePoseBuffer = firstAttempt;
    firstAttempt = false;
    let full;
    if (usePoseBuffer) {
      const buffer = parser.json.buffers.findIndex(({ uri }: { uri?: string }) => uri?.startsWith("frog-poses.bin"));
      if (buffer < 0) throw new Error("Missing frog pose buffer");
      const loadBuffer = parser.loadBuffer.bind(parser);
      parser.loadBuffer = index => index === buffer
        ? fetchModel(deskFrog.directory + parser.json.buffers[index].uri, signal).then(model => model.bytes)
        : loadBuffer(index);
      await parser.getDependency("buffer", buffer);
      if (!await preparation.waitForScene("poses")) return;
      full = await parser.loadMesh(frogMesh.userData.fullMesh);
    } else {
      const fallback = await fetchModel("/models/frog.glb", signal);
      if (!await preparation.waitForScene("poses")) return;
      full = (await parse(fallback)).scene.getObjectByName("Frog");
    }
    if (signal.aborted) return;
    if (!(full instanceof Mesh) || !full.morphTargetDictionary || !full.morphTargetInfluences) {
      throw new Error("Missing frog poses");
    }
    const next = frogMesh.clone(false);
    next.geometry = full.geometry;
    next.morphTargetDictionary = full.morphTargetDictionary;
    next.morphTargetInfluences = full.morphTargetInfluences;
    optimizeFrogSkin(next);
    const staging = new Scene();
    staging.add(next, keyLight.clone(), fillLight.clone(), rimLight.clone());
    try {
      if (!await preparation.enqueue(() => renderer.compileAsync(staging, camera), 15, "poses")) return;
      if (!await preparation.enqueue(() => drawClipped(renderer, staging, camera), 15, "poses") || signal.aborted) return;
      next.add(...frogMesh.children);
      frog.remove(frogMesh);
      frog.add(next);
      characterMaterials.delete(frogMesh.material as Material);
      characterMaterials.add(next.material as Material);
      frogMesh.geometry.dispose();
      (frogMesh.material as Material).dispose();
      frogMesh = next;
    } finally {
      if (frogMesh !== next) {
        next.geometry.dispose();
        (next.material as Material).dispose();
      }
    }
  }, signal, invalidate, { deferred: true, waitForScene: () => preparation.waitForScene("poses") });
  const jaw = (mouth.children[0] as Mesh).morphTargetInfluences!;
  const frown = (smile.children[0] as Mesh).morphTargetInfluences!;
  const face = new Group();
  const neck = new Vector3(0, 1.95, .17);
  face.position.copy(neck);
  frog.add(face);
  face.attach(smile);
  face.attach(mouth);
  const lids = placeFrog("Lids", .1, 5.591, -4.763);
  face.attach(lids);
  const eyes = placeFrog("Eyes", .1, 5.591, -4.763);
  const eyelids = placeFrog("Droop", .1, 5.591, -4.763);
  const droop = (eyelids.children[0] as Mesh).morphTargetInfluences!;
  eyes.attach(eyelids);
  const tear = placeFrog("Tear", .419, 5.518, -4.636);
  face.attach(tear);
  const smileHeight = smile.position.y;
  const leftPupil = placeFrog("LeftPupil", -.115, 5.591, -4.763);
  const rightPupil = placeFrog("RightPupil", .315, 5.591, -4.763);
  eyes.attach(leftPupil);
  eyes.attach(rightPupil);
  const eyeShapes = [eyes, leftPupil, rightPupil].map((part) => (part.children[0] as Mesh).morphTargetInfluences!);
  face.attach(eyes);
  const hand = place("Minute", rooms, interior, 3.018, 2.72, -5.918);
  const archive = place("Archive", rooms, interior, 0, 0, 0);
  const tray = place("Tray", rooms, interior, 0, 0, 0);
  const card = place("Card", foreground, solid, .4, -3.147, -4.436);
  const correct = place("Correct", foreground, solid, .408, -2.987, -4.083);
  const wrong = place("Wrong", foreground, solid, .408, -2.987, -4.083);
  card.attach(correct);
  card.attach(wrong);
  const spark = place("Spark", rooms, interior, 2.139, -1.461, -4.234);
  const small = place("Small", rooms, interior, 2.688, -2.064, -4.443);

  const trail = [glint.clone(), star.clone(), star.clone()];
  desk.add(...trail);
  const flashes = [spark.clone(), small.clone()];
  rooms.add(...flashes);
  const corner = new Vector3();
  const bounds = { left: 0, top: 0, width: 0, height: 0 };
  const windowArea = { ...bounds };
  const keysArea = { ...bounds };
  const mouseArea = { ...bounds };
  const powerArea = { ...bounds };
  let struck = -1200;
  function strike(horizontal: number, vertical: number) {
    struck = performance.now();
    keyboard.wave.set((horizontal - .5) * 6, 1 + vertical * 1.6, 0);
  }
  function waving(now: number) {
    return now - struck < 1200;
  }
  let width = 1;
  let height = 1;
  let preview = false;
  const maxSceneRatio = () => touch && width <= 740 ? 1.5 : 2.25;
  let ratioLimit = 2.25;
  let slowFrames = 0;
  let fastFrames = 0;
  let sizeDirty = true;
  function resize() {
    sizeDirty = true;
    invalidate();
  }
  function applySize() {
    sizeDirty = false;
    width = Math.max(1, canvas.clientWidth);
    height = Math.max(1, canvas.clientHeight);
    const ratio = preview
      ? Math.min(Math.max(1.6, window.devicePixelRatio), 2.25, Math.sqrt(3_400_000 / (width * height)))
      : Math.min(window.devicePixelRatio, ratioLimit, maxSceneRatio(),
        Math.sqrt(3_400_000 / (width * height)), 2880 / width);
    if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio) || renderer.getPixelRatio() !== ratio) {
      renderer.setDrawingBufferSize(width, height, ratio);
    }
  }

  function sampleFrame(interval: number) {
    if (preview || window.devicePixelRatio <= 1 || interval <= 0) return;
    slowFrames = interval > 34 && interval < 500 ? slowFrames + 1 : 0;
    fastFrames = interval < 21 ? fastFrames + 1 : 0;
    const ratio = renderer.getPixelRatio();
    if (slowFrames >= 6 && ratio > 1.15) {
      ratioLimit = Math.max(1.15, ratio * .8);
    } else if (fastFrames >= 120 && ratioLimit < maxSceneRatio()) {
      const nextLimit = Math.min(maxSceneRatio(), ratioLimit + .2);
      if (!roomCache.allowsRatio(width, height, Math.min(window.devicePixelRatio, nextLimit))) {
        fastFrames = 0;
        return;
      }
      ratioLimit = nextLimit;
    } else return;
    slowFrames = fastFrames = 0;
    resize();
  }

  function projectArea(view: PerspectiveCamera, center: Vector3, span: number, tall: number) {
    corner.copy(center).addScaledVector(view.up, tall / 2);
    corner.x -= span / 2;
    corner.project(view);
    bounds.left = Math.round((1 + corner.x) * width / 2);
    bounds.top = Math.round((1 - corner.y) * height / 2);
    corner.copy(center).addScaledVector(view.up, -tall / 2);
    corner.x += span / 2;
    corner.project(view);
    bounds.width = Math.round((1 + corner.x) * width / 2) - bounds.left;
    bounds.height = Math.round((1 - corner.y) * height / 2) - bounds.top;
  }

  function projectDeskArea(area: typeof bounds, left: number, right: number,
    near: [number, number], far: [number, number]) {
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    for (const side of [left, right]) {
      for (const [level, depth] of [near, far]) {
        corner.set(side, level, depth).project(camera);
        const horizontal = (1 + corner.x) * width / 2;
        const vertical = (1 - corner.y) * height / 2;
        minX = Math.min(minX, horizontal);
        maxX = Math.max(maxX, horizontal);
        minY = Math.min(minY, vertical);
        maxY = Math.max(maxY, vertical);
      }
    }
    area.width = Math.round(Math.max(44, maxX - minX));
    area.height = Math.round(Math.max(44, maxY - minY));
    area.left = Math.round((minX + maxX - area.width) / 2);
    area.top = Math.round((minY + maxY - area.height) / 2);
  }

  function render(frame: Frame, now: number, look: number, focus: PointerFocus, copyEdge: number) {
    const destination = preparation.destination;
    if (!destination) return;
    void preparation.beforeRender();
    const { camera: pose, scenery, idle, review, greeting, chuckle, comet, pout } = frame;
    const { horizontal, vertical, amount } = focus;
    const localX = (horizontal - .5) * amount;
    const localY = (vertical - .5) * amount;
    const { yaw, pitch, distance, bank, floor, dive } = pose;
    const showingPhone = scenery.chapter >= 2.5;
    if (showingPhone !== preview) {
      preview = showingPhone;
      slowFrames = fastFrames = 0;
      sizeDirty = true;
    }
    if (sizeDirty) applySize();
    const aspect = width / height;
    const portrait = width <= 740 || aspect <= .94;
    const settled = dive === 1 && floor === 0 && scenery.caption === 1;
    if (!settled) roomCache.release();
    const fromStudy = destination === "poses" && (poses.state !== "loading" || dive === 1);
    const fromPhone = destination === "phone" && phone?.screen(Math.round(frame.phone.screen)).state === "ready";
    if (!runnerAsset && (destination === "runner" || fromStudy || fromPhone)) {
      loadRunner(destination === "runner" ? "high" : "low");
    }
    if (!phone && (destination === "phone" || destination === "runner" && runnerAsset?.state === "ready")) {
      phone = createPhone(invalidate, signal, renderer, preparation);
      const { scene, camera: phoneCamera } = phone;
      void preparation.enqueue(() => renderer.compileAsync(scene, phoneCamera), 0, "phone").catch(error => console.warn("Phone preparation failed", error));
      void preparation.enqueue(() => renderer.compileAsync(dissolve.plane, dissolve.camera), 0, "phone").catch(error => console.warn("Transition preparation failed", error));
    }
    if (destination === "runner") phone?.prepare(0);
    if (destination === "phone") phone?.prepare(targetScreen);
    if (preview && phone) {
      phone.prepare(Math.round(frame.phone.screen));
      phone.update(frame.phone, width, height, portrait, look);
      renderer.clear();
      phone.reflection.material.uniforms.pointer.value.set(horizontal, vertical, amount * .26);
      renderer.render(phone.scene, phone.camera);
      projectArea(phone.camera, phone.reflection.position, 2.5, 4.95);
      return;
    }
    const scale = portrait ? Math.max(1.86, 1.06 / aspect) : Math.max(1.115, 1.994 / aspect);
    const radius = distance * (1 + (scale - 1) * (1 - dive));
    const angle = yaw + look * .15 * (1 - dive);
    const offset = portrait ? -.017 : .198;
    const rise = portrait ? .157 : -.026;
    const through = dive > .998;
    const hideCopyArea = !portrait && copyEdge > 0 && through && scenery.caption === 1 && (floor === 0 || floor === 1);
    const start = hideCopyArea ? Math.floor(copyEdge) : 0;
    renderer.clear();
    if (hideCopyArea) {
      renderer.setScissor(start, 0, width - start, height);
      renderer.setScissorTest(true);
    }
    glint.rotation.y = .52 * idle.drift;
    glint.position.y = 5.44 + .124 * idle.glimmer;
    star.scale.setScalar(.9 + .16 * idle.drift);
    pencil.rotation.z = -.11 * idle.glimmer;
    pencil.position.y = 3.31 + .17 * idle.drift;
    check.rotation.y = idle.drift * .22;
    check.position.y = 6.32 + .146 * idle.glimmer;
    check.scale.setScalar(1 + comet.stamp);
    keyboard.wave.z = Math.max(0, (now - struck) / 1000);
    mouse.position.y = .12 + comet.pop;
    mouse.rotation.z = comet.pop * .67;
    power.position.z = .219 - .127 * pout.press;
    indicator.color.setScalar(1 - .89 * Math.max(pout.closeup, pout.press));
    trail.forEach((particle, index) => {
      const travel = Math.max(0, comet.travel - index * .049);
      particle.visible = !through && comet.flash > 0;
      particle.position.set(4.44 - travel * 1.07 + Math.sin(Math.PI * travel) * 1.47,
        .51 + travel * 5.81, 1.98 - travel * 1.4);
      particle.rotation.set(0, Math.sin(travel * 5.25) * .54, travel * 5.2);
      particle.scale.setScalar(comet.flash * (.86 - index * .19));
    });

    if (!through) {
      const center = 3.28 + dive * .58;
      camera.position.set(Math.sin(angle) * Math.cos(pitch) * radius, center + Math.sin(pitch) * radius,
        Math.cos(angle) * Math.cos(pitch) * radius);
      camera.lookAt(0, center, 0);
      camera.rotateZ(bank);
      camera.setViewOffset(width, height, -offset * (1 - dive) * width, -rise * (1 - dive) * height, width, height);
      renderer.render(desk, camera);
      deskCamera.copy(camera);
      if (dive < .05) {
        projectArea(camera, reflection.position, 5.82, 4.25);
        projectDeskArea(keysArea, -3.22, 3.22, [.52, 2.86], [.52, .78]);
        projectDeskArea(mouseArea, 3.88, 5.02, [.32, 2.86], [.32, 1.1]);
        projectDeskArea(powerArea, 2.12, 3.19, [.62, .219], [1.16, .219]);
        if (powerArea.width === 44) powerArea.top -= 8;
      }
      screen.set(0, 3.86, .226).project(camera);
      projectDeskArea(windowArea, -3.02, 3.02, [6.1, .226], [1.62, .226]);
      renderer.setScissor(windowArea.left - 2, height - windowArea.top - windowArea.height - 2,
        windowArea.width + 4, windowArea.height + 4);
      renderer.setScissorTest(true);
      renderer.clearDepth();
    } else {
      screen.set(0, 0, 0);
    }

    const relaxed = 1 - chuckle.amount;
    const resting = (1 - frame.frog.belly) * relaxed;
    const posesReady = poses.state === "ready";
    const { ponder, unlock, weave, crossed, chin: thinking } = stanceWeights(frame.stance.arms, resting);
    const upright = frame.stance.poise * resting;
    const laugh = laughPose(chuckle);
    const { arch, fold } = laugh;
    const body = frogMesh.morphTargetInfluences!;
    const morph = frogMesh.morphTargetDictionary!;
    if (posesReady) {
      handWeights(body, 1 - resting, chuckle.hands);
      body[morph.unlock] = unlock;
      body[morph.weave] = weave;
      body[morph.crossed] = crossed;
      body[morph.cavity] = chuckle.jaw;
      body[morph.shrug] = laugh.shrug;
      body[morph.spine] = laugh.spine;
      body[morph.forearms] = laugh.spine * body[morph.belly];
      body[morph.fold] = fold;
      body[morph.arch] = arch;
      body[morph.crouch] = laugh.crouch;
    } else {
      body[morph.belly] = 1 - resting;
    }
    body[morph.ponder] = ponder;
    const grip = posesReady ? body[morph.grip] : 0;
    body[morph.slump] = pout.slump;
    face.scale.set(1 + .027 * thinking + .149 * grip + .109 * fold,
      1 + .132 * grip + .259 * fold, 1 + .024 * (grip + fold));
    face.rotation.set(.105 * thinking - .201 * arch + .183 * fold + .163 * grip, 0,
      .106 * thinking - .015 * arch + .041 * fold + .098 * grip);
    face.position.set(
      -.132 * pout.slump - .025 * thinking + .006 * grip,
      -.189 * pout.slump - .029 * thinking + .066 * arch - .208 * fold - .047 * grip,
      .406 * pout.slump + .015 * thinking - .015 * arch + .294 * fold + .077 * grip,
    ).add(neck);
    smile.position.y = smileHeight + pout.quiver;
    frown[0] = pout.droop;
    frown[1] = resting - thinking;
    frown[2] = thinking;
    for (const shapes of eyeShapes) {
      shapes[0] = thinking;
      shapes[1] = resting - thinking;
    }
    eyelids.visible = pout.droop > .01;
    droop[0] = pout.droop;
    tear.visible = pout.tear > .01;
    tear.scale.setScalar(pout.tear);
    jaw[0] = 1 - chuckle.jaw;
    jaw[1] = fold;
    mouth.visible = chuckle.jaw > .001;
    smile.visible = !mouth.visible;
    lids.visible = laugh.squint > .5;
    lids.scale.y = Math.max(0, 2 * laugh.squint - 1);
    eyes.visible = laugh.squint < .5;
    feet.rotation.y = frame.frog.turn + .56 * pout.closeup;
    const turn = frame.frog.turn + (look * .135 + localX * .18) * relaxed * frame.frog.belly + chuckle.turn
      + .775 * pout.closeup - .259 * thinking + .034 * upright - .235 * chuckle.amount - .117 * fold + .13 * grip + .132 * arch;
    frog.position.set(.1 + laugh.roll - Math.sin(turn) * laugh.recoil,
      3.17 - laugh.sink, -5.22 - Math.cos(turn) * laugh.recoil);
    frog.rotation.set(
      frame.frog.nod + (greeting.nod - localY * .105 * frame.frog.belly) * relaxed + laugh.pitch + .149 * pout.slump
        + .091 * thinking + .04 * upright + frame.stance.nod * resting,
      turn,
      (greeting.tilt - frame.frog.lean) * relaxed + frame.frog.lean * upright + chuckle.sway + .084 * pout.slump + .014 * thinking
        - .072 * arch + .028 * fold,
    );
    const stretch = greeting.stretch * relaxed + chuckle.bounce;
    const breadth = 1 - stretch * .51;
    frog.scale.set(breadth, 1 + idle.breath * .014 + stretch, breadth);
    eyes.scale.y = mouth.visible ? Math.max(0, 1 - 2 * laugh.squint) : Math.max(pout.droop, Math.min(idle.blink, greeting.blink));
    flashes[0].position.set(-1.32 - greeting.lift * .55, 4.74 + greeting.lift * 1.18, -4.93);
    flashes[1].position.set(1.32 + greeting.lift * .46, 4.94 + greeting.lift * .82, -4.93);
    for (const flash of flashes) {
      flash.visible = greeting.shine > .001;
      flash.scale.setScalar(greeting.shine * .8);
      flash.rotation.set(0, greeting.lift * 1.34 - .42, -.35 + greeting.lift * .92);
    }
    hand.rotation.z = idle.clock;
    archive.visible = dive > .4 && (portrait || floor > .01);
    tray.visible = archive.visible;
    tray.position.y = review.tray;
    spark.rotation.y = small.rotation.y = idle.glimmer * .78;
    spark.scale.setScalar(scenery.sparkle);
    small.scale.setScalar(scenery.sparkle);
    contact.stencilFunc = interior.stencilFunc = backdrop.stencilFunc = through ? AlwaysStencilFunc : EqualStencilFunc;
    for (const material of characterMaterials) material.stencilFunc = interior.stencilFunc;
    const shift = Math.max(0, (dive - .7) / .3);
    const study = portrait ? 0 : shift * (1 - floor);
    const roomScale = portrait ? Math.max(1.91, .9 / aspect) : Math.max(1.055, (1.36 + .64 * study) / aspect);
    const range = ((distance - 1.35) * scale * .75 + (9.75 + floor * .63) * roomScale
      - (2.34 * Math.sin(dive * Math.PI) + pose.focus) * roomScale) * (1 - .53 * pout.closeup);
    const target = 3.35 - floor * 7.21 + .98 * pout.closeup;
    const side = angle * .37 + pose.pan + look * .04 * (1 - dive * (1 - floor));
    camera.position.set(Math.sin(side) * range, target + .07 * range, Math.cos(side) * range - 5.2);
    camera.lookAt(.1 + floor * .24, target, -5.2);
    camera.rotateZ(bank);
    camera.setViewOffset(width, height, -(screen.x * .5 + shift * offset * .992 - .017 * study) * width,
      (screen.y * .5 - shift * rise * (portrait ? 1.2 : .24)) * height, width, height);
    const runnerHeight = Math.round(height * MathUtils.smoothstep(floor, .14, .97));
    camera.updateMatrixWorld();
    if (eyes.visible && scenery.room > 0 && floor < .97) {
      const pitch = .31 * pout.droop + thinking * (.028 - .024 * idle.glimmer);
      const yaw = frame.frog.gaze * 5 + thinking * (-.022 + .033 * idle.drift);
      leftPupil.rotation.set(pitch, yaw, 0, "YXZ");
      rightPupil.rotation.set(pitch, yaw + (1 - dive) * .93 * (1 - pout.closeup), 0, "YXZ");
    }
    const runner = runnerAsset?.state === "ready" ? track : undefined;
    if (scenery.room > 0 && runnerHeight < height) {
      const clipRoom = touch && runnerHeight > 0;
      if (clipRoom) {
        // Overlap the moving viewport by one CSS pixel for fractional pixel ratios.
        renderer.setScissor(0, runnerHeight - 1, width, height);
        renderer.setScissorTest(true);
      }
      roomCache.render(settled, start);
      if (clipRoom) renderer.setScissorTest(false);
    }
    if (!through) {
      reflection.material.uniforms.offset.value = scenery.glare + idle.drift * .032;
      const strength = amount * Math.max(0, 1 - dive * 5) * (1 - pout.closeup);
      if (strength > .001) {
        lens.capture(renderer, bounds.left + horizontal * bounds.width,
          height - bounds.top - (1 - vertical) * bounds.height, bounds.height * .19);
      }
      reflection.material.uniforms.pointer.value.set(horizontal, vertical, strength);
      renderer.render(reflection, deskCamera);
      renderer.setScissorTest(false);
    } else if (floor < .01) {
      projectArea(camera, landing.set(.04, 3.94, -4.91), 2.93, 3.95);
    }
    if (through && scenery.room > 0 && deskWipe.update(camera, floor, runnerHeight, height)) {
      renderer.render(deskWipe.plane, deskWipe.camera);
    }
    if (floor <= .01) {
      if (hideCopyArea) renderer.setScissorTest(false);
      return;
    }
    const cardOffset = portrait ? Math.min(.35, .168 / aspect) : .195;
    if (runnerHeight > 0 && scenery.room > 0) runner?.render(frame, width, height, portrait, cardOffset, runnerHeight);
    if (scenery.room > 0 && scenery.room < 1) {
      dissolve.plane.material.uniforms.progress.value = 1 - scenery.room;
      renderer.render(dissolve.plane, dissolve.camera);
    }

    const transfer = review.release;
    const phoneView = phoneFrame(aspect, portrait);
    const depth = range - .8;
    const span = 2 * depth * Math.tan(camera.fov * Math.PI / 360);
    const heightScale = span * phoneView.height / 3.455;
    landing.set(0, 0, -depth).applyMatrix4(camera.projectionMatrix);
    landing.x = phoneView.centerX;
    landing.y = phoneView.centerY;
    landing.unproject(camera);
    const dodge = MathUtils.smoothstep(frame.tumble.pose, 0, .6) * (1 - MathUtils.smoothstep(frame.tumble.pose, 4, 5));
    const scaleAtRest = runner ? (portrait ? .24 : .30) : heightScale * .68;
    const cardSize = scaleAtRest * Math.max(0, pose.card) * (1 - .24 * dodge);
    const cardX = runner ? cardOffset * aspect * span : 0;
    const cardY = (runner ? .165 + .115 * dodge : 0) + .021 * idle.drift;
    card.position.set(cardX, cardY * span, -depth)
      .applyMatrix4(camera.matrixWorld).lerp(landing, transfer);
    card.position.y += Math.sin(transfer * Math.PI) * .24;
    card.position.z += Math.sin(transfer * Math.PI) * .51;
    card.rotation.set(0, -.26, -.21 + .057 * idle.drift);
    card.quaternion.slerp(camera.quaternion, transfer);
    card.rotateY(review.spin + localX * .34 * (1 - transfer));
    card.rotateX(-localY * .23 * (1 - transfer));
    card.rotateZ(transfer * .093);
    card.scale.set(.59, 1, .67).multiplyScalar(heightScale * transfer).addScalar(cardSize * (1 - transfer));
    correct.visible = review.flip >= .5;
    wrong.visible = !correct.visible;
    const badge = correct.visible ? correct : wrong;
    badge.rotation.y = Math.PI * (review.flip - (correct.visible ? 1 : 0));
    badge.scale.setScalar((1 - .41 * Math.sin(Math.PI * review.flip)) * review.badge);
    badge.position.z = .15 + .203 * review.badge + .33 * Math.sin(Math.PI * Math.min(review.flip, 1));
    renderer.clearDepth();
    if (cardSize > .001) renderer.render(foreground, camera);
    if (hideCopyArea) renderer.setScissorTest(false);
    if (floor > .98 && runner) Object.assign(bounds, runner.bounds);
  }

  function dispose() {
    for (const scene of [desk, rooms, foreground]) {
      scene.traverse((object) => {
        if (object instanceof Mesh) object.geometry.dispose();
      });
    }
    roomCache.dispose();
    for (const material of [solid, shadow, portal, interior, backdrop, contact, indicator]) material.dispose();
    frogMesh.skeleton.dispose();
    for (const material of characterMaterials) material.dispose();
    keyboard.material.dispose();
    lens.texture.dispose();
    reflection.geometry.dispose();
    reflection.material.dispose();
    dissolve.dispose();
    deskWipe.dispose();
    track?.dispose();
    phone?.dispose();
    renderer.dispose();
  }

  return {
    resize, render, dispose, poses, sampleFrame, bounds, keysArea, mouseArea, powerArea, strike, waving,
    prepare(targetTime: number | null, gpuReady = true, currentTime?: number, touring = false) {
      if (targetTime !== null) targetScreen = Math.max(0, screenTimes.findLastIndex(time => time <= targetTime));
      const destination = targetTime === null ? null : sceneDestination(targetTime);
      preparation.sync(destination, gpuReady,
        currentTime === undefined ? undefined : sceneDestination(currentTime));
      if (destination === "poses") {
        // The lightweight frog already has the pose used during continuous playback.
        if (touch && touring) loadRunner("high");
        else poses.start();
      }
    },
    readiness(time: number) {
      if (time === chapterTimes[2]) return runnerAsset?.state ?? "loading";
      const index = screenTimes.indexOf(time);
      return index < 0 ? "ready" : phone?.screen(index).state ?? "loading";
    },
    screen: (index: number) => phone?.screen(index),
    get runnerAsset() { return runnerAsset; },
  };
}

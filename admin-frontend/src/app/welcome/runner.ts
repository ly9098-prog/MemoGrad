import {
  AnimationMixer, CanvasTexture, Color, DirectionalLight, Fog, Frustum, Group, type HemisphereLight, InstancedMesh,
  MathUtils, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PerspectiveCamera, PlaneGeometry,
  RepeatWrapping, Scene, Sphere, SphereGeometry, SRGBColorSpace, Vector3, type WebGLRenderer,
} from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { optimizeFrogSkin } from "./clay";
import { prepareRunway, type Preparation } from "./preparation";
import { clay } from "./quality.json";
import type { Frame } from "./score";

function paint(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d")!);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function landscape(ctx: CanvasRenderingContext2D) {
  const sky = ctx.createLinearGradient(0, 0, 0, 700);
  sky.addColorStop(0, "#ffbc88");
  sky.addColorStop(.52, "#ffe2ac");
  sky.addColorStop(1, "#fff3ce");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 2048, 1024);
  ctx.fillStyle = "#fff6ca";
  ctx.beginPath();
  ctx.arc(1240, 295, 141, 0, 2 * Math.PI);
  ctx.fill();
  for (const [left, top, size] of [[789, 203, .88], [1572, 182, .67], [1092, 343, .58], [1830, 307, .92]]) {
    ctx.save();
    ctx.translate(left, top);
    ctx.scale(size, size);
    ctx.fillStyle = "#fff8ddcc";
    ctx.beginPath();
    ctx.moveTo(-124, 0);
    ctx.bezierCurveTo(-117, -24, -77, -21, -54, -24);
    ctx.bezierCurveTo(-18, -89, 39, -78, 71, -28);
    ctx.bezierCurveTo(91, -28, 124, -22, 135, 0);
    ctx.fill();
    ctx.restore();
  }
  for (const [index, color] of ["#e6b282", "#b3b384", "#78a586", "#539784"].entries()) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 1024);
    for (let pixel = 0; pixel <= 2048; pixel += 2) {
      const ridge = pixel * .009 + index * 2.71;
      ctx.lineTo(pixel, 384 + index * 53 + Math.sin(ridge) * 62 + Math.cos(ridge * 2.76) * 24);
    }
    ctx.lineTo(2048, 1024);
    ctx.fill();
  }
}

function runningLane(ctx: CanvasRenderingContext2D) {
  const surface = ctx.createLinearGradient(0, 0, 1024, 0);
  surface.addColorStop(0, "#d67652");
  surface.addColorStop(.54, "#f4a16f");
  surface.addColorStop(1, "#db805c");
  ctx.fillStyle = surface;
  ctx.fillRect(0, 0, 1024, 1024);
  for (let index = 0; index < 68; index++) {
    ctx.fillStyle = index % 2 ? "#fff1c122" : "#b44b2817";
    ctx.fillRect((index * 389) % 1024, (index * 191) % 930, 2 + index % 5, 28 + index % 67);
  }
  ctx.fillStyle = "#ffe7bb";
  for (const edge of [20, 1004]) ctx.fillRect(edge - 7, 0, 14, 1024);
  for (const lane of [268, 756]) {
    ctx.fillRect(lane - 4, 0, 8, 1024);
    for (let step = 0; step < 3; step++) ctx.fillRect(lane - 22, step * 1024 / 3, 44, 13);
  }
}

const rowSpacing = 3;
const rowsPerTile = 6;
const treePeriod = rowsPerTile * rowSpacing;
const lanePeriod = 9;

function roadside() {
  const rows = rowsPerTile * 4;
  const foliage = new InstancedMesh(new SphereGeometry(1, 20, 12),
    new MeshStandardMaterial({ roughness: clay.roughness }), rows * 4);
  const branch = new Object3D();
  let count = 0;
  function oval(color: string, position: [number, number, number], size: [number, number, number]) {
    branch.position.set(...position);
    branch.scale.set(...size);
    branch.updateMatrix();
    foliage.setMatrixAt(count, branch.matrix);
    foliage.setColorAt(count++, new Color(color));
  }
  for (let index = 0; index < rows; index++) {
    const depth = treePeriod - (index + 1) * rowSpacing;
    const across = 6.6 + Math.sin((index % rowsPerTile) * 2.7);
    const size = 1.16 + .28 * Math.sin((index % rowsPerTile) * 4.19);
    oval("#925d3c", [across, .67, depth], [.16, .92, .16]);
    oval(index % 2 ? "#539b65" : "#337e6c", [across, 1.74, depth], [.78, size, .75]);
    oval("#87b859", [4.78, -.19, depth], [.65, .71, 1.62]);
    oval(index % 2 ? "#4e9e71" : "#a4bf5d", [5.07, -.1, depth - 1.17], [.9, size * .72, 1.02]);
  }
  const positions = foliage.instanceMatrix.array.slice();
  const colors = foliage.instanceColor!.array.slice();
  const matrix = new Matrix4();
  const frustum = new Frustum();
  const sphere = new Sphere();
  const color = new Color();
  function cull(camera: PerspectiveCamera) {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let visible = 0;
    for (let index = 0; index < count; index++) {
      matrix.fromArray(positions, index * 16);
      sphere.center.setFromMatrixPosition(matrix).add(foliage.position);
      sphere.radius = matrix.getMaxScaleOnAxis();
      if (!frustum.intersectsSphere(sphere)) continue;
      foliage.setMatrixAt(visible, matrix);
      foliage.setColorAt(visible++, color.fromArray(colors, index * 3));
    }
    foliage.count = visible;
    foliage.instanceMatrix.needsUpdate = true;
    foliage.instanceColor!.needsUpdate = true;
  }
  foliage.frustumCulled = false;
  return { foliage, cull };
}

function strideEffects() {
  const marks = new InstancedMesh(new SphereGeometry(1, 10, 6),
    new MeshBasicMaterial({ color: "#fff2cd", transparent: true, opacity: .68, depthWrite: false }), 26);
  const particle = new Object3D();
  marks.frustumCulled = false;

  function update(stride: number, lateral: number, running: number, impact: number, boost: number) {
    for (let index = 0; index < marks.count; index++) {
      const side = index % 2 ? 1 : -1;
      const age = MathUtils.euclideanModulo(stride + index * .38197, 1);
      const fade = Math.sin(age * Math.PI);
      if (index < 10) {
        const radius = (.009 + .006 * (index % 3)) * fade * running * (1 + .55 * boost);
        particle.scale.set(radius, radius, (.33 + .07 * (index % 4) + .47 * boost) * fade * running);
        particle.position.set(lateral + side * (1.25 + .125 * (index % 5)), .54 + (index * .857) % 2.6, .68 - age * 4.3);
      } else {
        const burst = index >= 18;
        const progress = burst ? 1 - impact : age;
        const size = burst ? (.054 + .018 * (index % 3)) * impact : .066 * running * fade;
        particle.scale.set(size * 1.36, size, size * 1.82);
        particle.position.set(lateral + side * ((burst ? 1.1 + .21 * Math.sin(index * 2) : .32) + progress * (1 + index % 4) * .32),
          size + (.12 + (index % 4) * .08) * Math.sin(Math.PI * progress),
          burst ? (Math.floor(index / 2) % 4 - 1.5) * .8 : -.3 - age * 3.2);
      }
      particle.updateMatrix();
      marks.setMatrixAt(index, particle.matrix);
    }
    marks.instanceMatrix.needsUpdate = true;
  }
  return { marks, update };
}

function tumbleRig(asset: GLTF) {
  const body = asset.scene.getObjectByName("Stride") as Mesh;
  optimizeFrogSkin(body);
  const channels = body.morphTargetDictionary!;
  const weights = body.morphTargetInfluences!;
  const strideWeights = weights.slice();
  const poses = [channels.flail, channels.brace, channels.curl, channels.push];
  const mixer = new AnimationMixer(asset.scene);
  const clip = asset.animations[0];
  mixer.clipAction(clip).play();
  const group = new Group();
  group.add(asset.scene);
  const pivot = new Vector3();
  const point = new Vector3();
  const palms = [new Vector3(), new Vector3()];
  const feet = ["FootLeft", "FootRight"].map(name => asset.scene.getObjectByName(name)!);

  function update({ run, tumble }: Frame) {
    const { pose, pitch, roll, wobble, slide, lift, squash } = tumble;
    const { stride, bank, dip } = run;
    const running = Math.max(0, 1 - pose, pose - 5);
    for (let index = 0; index < channels.dip; index++) weights[index] = strideWeights[index];
    mixer.setTime((stride % 1) * clip.duration);
    for (let index = 0; index < channels.dip; index++) {
      strideWeights[index] = weights[index];
      weights[index] *= running;
    }
    weights[channels.step02] += Math.max(0, 1 - Math.abs(pose - 5));
    weights[channels.dip] = dip * running;
    poses.forEach((channel, index) => {
      weights[channel] = Math.max(0, 1 - Math.abs(pose - index - 1));
    });
    const lean = (.032 * bank + dip * .058 * Math.sin(stride * Math.PI)) * running + wobble;
    group.rotation.set(pitch, roll, lean, "ZXY");
    pivot.set(0, 2, 0).applyQuaternion(group.quaternion);
    group.position.set(slide + .18 * bank * running - pivot.x, Math.abs(lean) * .46, -pivot.z);
    asset.scene.scale.set(1 + .1 * squash, 1 - .04 * squash, 1 - .19 * squash);
    if (running < 1) {
      let floor = Infinity;
      for (const palm of palms) palm.y = Infinity;
      for (let index = 0; index < body.geometry.attributes.position.count; index += 5) {
        body.getVertexPosition(index, point);
        const palm = point.y > 2.2 && point.z > .58 && Math.abs(point.x) > .5 ? palms[Number(point.x > 0)] : null;
        point.multiply(asset.scene.scale).applyQuaternion(group.quaternion);
        if (palm && point.y < palm.y) palm.copy(point);
        floor = Math.min(floor, point.y);
      }
      group.position.y = Math.max(-floor, MathUtils.lerp(group.position.y, -floor, 1 - running)) + lift;
      for (const palm of palms) palm.add(group.position);
    }
    return running;
  }

  return { group, feet, palms, update, dispose() { mixer.stopAllAction(); mixer.uncacheRoot(asset.scene); } };
}

export function createRunner(renderer: WebGLRenderer, key: DirectionalLight, fill: HemisphereLight, preparation: Preparation) {
  const scene = new Scene();
  const mist = new Fog("#ded7a5", 11, 33);
  scene.fog = mist;
  const camera = new PerspectiveCamera(35, 1, .1, 80);
  let rig: ReturnType<typeof tumbleRig> | undefined;
  const effects = strideEffects();
  const sky = paint(2048, 1024, landscape);
  scene.background = sky;
  const road = paint(1024, 1024, runningLane);
  road.wrapT = RepeatWrapping;
  const roadLength = 45;
  road.repeat.y = roadLength / lanePeriod;
  road.anisotropy = 4;
  const shade = paint(128, 128, (ctx) => {
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, "#502117c9");
    gradient.addColorStop(.52, "#65221e69");
    gradient.addColorStop(1, "#76291900");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  });
  const plane = new PlaneGeometry(1, 1);
  function ground(material: MeshBasicMaterial, width: number, length: number, level: number) {
    const surface = new Mesh(plane, material);
    surface.rotation.x = -Math.PI / 2;
    surface.scale.set(width, length, 1);
    surface.position.set(0, level, -10);
    scene.add(surface);
    return surface;
  }
  ground(new MeshBasicMaterial({ color: "#95b85e" }), 100, 54, -.024);
  ground(new MeshBasicMaterial({ map: road }), 8.1, roadLength, 0);
  const shadow = ground(new MeshBasicMaterial({ map: shade, transparent: true, depthWrite: false }), 3, 2, .008);
  shadow.position.z = 0;
  const contacts = Array.from({ length: 2 }, () => ground(shadow.material.clone(), .77, 1.05, .012));
  const { foliage: trees, cull } = roadside();
  const rim = new DirectionalLight("#ffe4b9", 1.2);
  rim.position.set(2, 3, -5);
  scene.add(key.clone(), fill.clone(), rim, trees, effects.marks);
  const center = new Vector3(0, 2.05, 0);
  const bounds = { left: 0, top: 0, width: 0, height: 0 };
  void preparation.enqueue(() => renderer.initTexture(sky), 30, "runner").catch(error => console.warn("Landscape preparation failed", error));
  camera.position.set(0, 3, 10);
  camera.lookAt(center);
  let runwayReady = prepareRunway(renderer, scene, camera, preparation);
  void runwayReady.catch(() => {});

  async function attach(asset: GLTF) {
    const candidate = tumbleRig(asset);
    rig = candidate;
    scene.add(candidate.group);
    try {
      await runwayReady;
      await prepareRunway(renderer, scene, camera, preparation, candidate.group);
    } catch (error) {
      scene.remove(candidate.group);
      candidate.dispose();
      candidate.group.traverse(disposeMesh);
      rig = undefined;
      runwayReady = prepareRunway(renderer, scene, camera, preparation);
      void runwayReady.catch(() => {});
      throw error;
    }
  }

  function render(frame: Frame, width: number, height: number, portrait: boolean, cardOffset: number) {
    if (!rig) return;
    const { stride, bank } = frame.run;
    const { follow, squash, lag, slide } = frame.tumble;
    const running = rig.update(frame);
    const travel = stride - lag;
    const beat = Math.cos(stride * Math.PI * 4) * running;
    const aspect = width / height;
    const distance = portrait ? Math.max(15.8, 6.2 / aspect) : Math.max(9.87, 12.35 / aspect);
    const angle = -.46 - .18 * follow;
    center.set(.45 * slide, 2.05 - follow * .83, 0);
    camera.position.set(distance * Math.sin(angle), 3.04 + 2.12 * follow, distance * Math.cos(angle));
    camera.lookAt(center);
    camera.rotateZ(frame.tumble.wobble * .23);
    const horizontal = portrait ? 0 : .202;
    const vertical = portrait ? -.17 : .005;
    camera.setViewOffset(width, height, -horizontal * width, vertical * height, width, height);
    const pixels = height / (2 * distance * Math.tan(MathUtils.degToRad(camera.fov / 2)));
    const middle = (.5 + horizontal) * width;
    bounds.left = Math.round(middle - pixels * 1.62);
    bounds.top = Math.round((.5 - vertical) * height - pixels * 2.17);
    bounds.width = Math.min(width, Math.round(middle + cardOffset * width + height * .062)) - bounds.left;
    bounds.height = Math.round(4.32 * pixels);
    mist.near = distance + 1;
    mist.far = distance + 31;
    const skyWidth = Math.min(1, aspect / 2);
    sky.repeat.set(skyWidth, 1);
    sky.offset.x = (1 - skyWidth) * (portrait ? .62 : .68);
    sky.offset.y = portrait ? .105 : 0;
    const distanceRun = travel * 4.5;
    trees.position.z = MathUtils.euclideanModulo(distanceRun, treePeriod);
    cull(camera);
    road.offset.y = MathUtils.euclideanModulo(distanceRun / lanePeriod, 1);
    shadow.position.x = slide + .18 * bank * running;
    shadow.scale.set(3 - .38 * follow, 2 + 2.38 * follow, 1);
    shadow.material.opacity = .52 + .1 * beat + .46 * follow - frame.tumble.lift;
    effects.update(travel, shadow.position.x, running, squash, frame.boost);
    const bracing = Math.max(0, 1 - Math.abs(frame.tumble.pose - 2), 1 - Math.abs(frame.tumble.pose - 4));
    for (const [index, spot] of contacts.entries()) {
      if (bracing > 0) spot.position.copy(rig.palms[index]);
      else rig.feet[index].getWorldPosition(spot.position);
      spot.material.opacity = .86 * (bracing || running) * (1 - MathUtils.smoothstep(spot.position.y, .02, .35));
      spot.position.y = .012;
    }
    const reveal = MathUtils.smoothstep(frame.camera.floor, .14, .97);
    renderer.setViewport(0, Math.round(height * (reveal - 1)), width, height);
    renderer.clearDepth();
    renderer.render(scene, camera);
    renderer.setViewport(0, 0, width, height);
  }

  function disposeMesh(object: Object3D) {
    if (object instanceof Mesh) {
      object.geometry.dispose();
      object.material.dispose();
    }
  }

  function dispose() {
    rig?.dispose();
    effects.marks.dispose();
    for (const texture of [sky, road, shade]) texture.dispose();
    trees.dispose();
    scene.traverse(disposeMesh);
  }
  return { attach, render, dispose, bounds };
}

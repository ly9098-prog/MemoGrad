import {
  DirectionalLight, ExtrudeGeometry, Group, HemisphereLight, Mesh, MeshBasicMaterial,
  ImageLoader, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Scene, Shape, SRGBColorSpace, Texture, type WebGLRenderer,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { createReflection } from "./optics";
import type { Preparation } from "./preparation";
import { bevel, clay, segments, studio } from "./quality.json";
import { fetchAsset, loadAsset, requestAsset } from "./resources";
import type { Frame } from "./score";
import { previewSize, previewUrl, screens } from "./timeline";

export function phoneFrame(aspect: number, portrait: boolean) {
  return {
    height: portrait ? .47 : Math.min(.8, aspect * .75),
    centerX: portrait ? 0 : .4,
    centerY: portrait ? -.35 : .04,
  };
}

export function createPhone(invalidate: () => void, signal: AbortSignal, renderer: WebGLRenderer, preparation: Pick<Preparation, "enqueue" | "waitForScene">) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(32, 1, .1, 50);
  const group = new Group();
  const light = new DirectionalLight(studio.key.color, studio.key.intensity);
  light.position.fromArray(studio.key.position);
  scene.add(group, light, new HemisphereLight(studio.sky, studio.bounce, studio.fill));
  const casing = new MeshStandardMaterial({ color: 0x415452, metalness: clay.metalness, roughness: clay.roughness });
  const rim = new Shape();
  const halfWidth = 1.27;
  const halfHeight = 2.47;
  const radius = bevel.phoneCorner;
  for (let corner = 0; corner < 4; corner++) {
    const horizontal = corner === 0 || corner === 3 ? 1 : -1;
    const vertical = corner < 2 ? 1 : -1;
    rim.absarc(horizontal * (halfWidth - radius), vertical * (halfHeight - radius), radius,
      corner * Math.PI / 2, (corner + 1) * Math.PI / 2, false);
  }
  const body = new ExtrudeGeometry(rim, {
    depth: .22, bevelThickness: bevel.phoneEdge, bevelSize: bevel.phoneEdge,
    bevelSegments: segments.edge, curveSegments: segments.corner,
  });
  const shell = new Mesh(body, casing);
  shell.position.z = -.12;
  group.add(shell);
  const button = new RoundedBoxGeometry(.065, .53, .095, segments.key, .065 * bevel.edgeRatio);
  for (const side of [-1, 1]) {
    const key = new Mesh(button, casing);
    key.position.set(side * 1.311, side === 1 ? .59 : .9, 0);
    group.add(key);
  }
  const glass = new PlaneGeometry(5 * previewSize.width / previewSize.height, 5);
  const reflection = new Mesh(new PlaneGeometry(2.33, 4.71), createReflection(studio.glass * .4, 2.33 / 4.71));
  reflection.position.z = .144;
  reflection.renderOrder = screens.length;
  group.add(reflection);
  const loader = new ImageLoader();
  const displays = screens.map(({ key }, index) => {
    const texture = new Texture();
    const asset = loadAsset(async () => {
      const url = URL.createObjectURL(await fetchAsset(previewUrl(key), signal));
      let image: HTMLImageElement;
      try {
        image = await requestAsset(() => loader.loadAsync(url), signal);
      } finally {
        URL.revokeObjectURL(url);
      }
      if (!await preparation.waitForScene("phone")) return;
      const bitmap = typeof createImageBitmap === "function"
        ? await createImageBitmap(image, { imageOrientation: "flipY", premultiplyAlpha: "none" }).catch(() => undefined)
        : undefined;
      if (signal.aborted) return bitmap?.close();
      if (bitmap) texture.addEventListener("dispose", () => bitmap.close());
      texture.image = bitmap ?? image;
      texture.needsUpdate = true;
      await preparation.enqueue(() => renderer.initTexture(texture), index === 0 ? 5 : 0, "phone");
    }, signal, invalidate, { deferred: true, waitForScene: retrying => preparation.waitForScene("phone", retrying) });
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
    const material = new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
    material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>",
        "diffuseColor *= texture2D(map, vMapUv, -0.55);");
    };
    const face = new Mesh(glass, material);
    face.position.z = .14;
    face.renderOrder = index;
    group.add(face);
    return { face, asset, texture };
  });

  function prepare(index: number) {
    displays[index].asset.start();
    displays[index + 1]?.asset.start();
    displays[index - 1]?.asset.start();
  }

  function update(pose: Frame["phone"], width: number, height: number, portrait: boolean, look: number) {
    const aspect = width / height;
    const frame = phoneFrame(aspect, portrait);
    const distance = 2.5 / (frame.height * Math.tan(camera.fov * Math.PI / 360));
    camera.position.z = distance;
    camera.setViewOffset(width, height, -frame.centerX * width / 2, frame.centerY * height / 2, width, height);
    group.position.y = (pose.rise - 1) * 5.4;
    group.rotation.set(.23 * (pose.rise - 1), pose.turn + look * .13 * Math.cos(pose.turn), pose.tilt);
    reflection.material.uniforms.offset.value = pose.sheen;
    const lower = Math.floor(pose.screen);
    const upper = Math.ceil(pose.screen);
    const blend = lower !== upper && displays[lower].asset.state === "ready" && displays[upper].asset.state === "ready";
    displays.forEach(({ face, asset }, current) => {
      face.visible = blend ? current === lower || current === upper
        : current === Math.round(pose.screen) && asset.state === "ready";
      face.material.opacity = blend && current === upper ? pose.screen - lower : 1;
    });
  }

  function dispose() {
    for (const { face, texture } of displays) {
      texture.dispose();
      face.material.dispose();
    }
    body.dispose();
    glass.dispose();
    reflection.geometry.dispose();
    reflection.material.dispose();
    button.dispose();
    casing.dispose();
  }

  return { scene, camera, prepare, update, dispose, reflection, screen: (index: number) => displays[index].asset };
}

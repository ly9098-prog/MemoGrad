import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { getProject, types } from "@theatre/core";
import {
  AnimationMixer, MathUtils, Mesh, MeshStandardMaterial, PerspectiveCamera, ShaderLib, SkinnedMesh,
  Vector3, type WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { describe, expect, it } from "vitest";
import { optimizeFrogSkin } from "./clay";
import { createDeskWipe } from "./optics";
import { bindScore } from "./score";
import { deskFrogUrl, previewSize, previewUrl, screens } from "./timeline";
import state from "./welcome.theatre.json";

const bytes = readFileSync(new URL("../../../public/welcome/study.glb", import.meta.url));
const model = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(Uint8Array.from(bytes).buffer, "");
const frogBytes = readFileSync(new URL("../../../public/models/frog.glb", import.meta.url));
const frog = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(Uint8Array.from(frogBytes).buffer, "");

describe("welcome model", () => {
  it("boots with three compact poses and restores the original body, skin and every morph", async () => {
    const starter = readFileSync(new URL("../../../public" + deskFrogUrl, import.meta.url));
    expect(starter.length).toBeLessThan(750_000);
    const { scene, parser } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
      .parseAsync(Uint8Array.from(starter).buffer, "/models/");
    const desk = scene.getObjectByName("Frog") as SkinnedMesh;
    expect(desk.morphTargetDictionary).toEqual({ belly: 0, slump: 1, ponder: 2 });
    const requests: string[] = [];
    parser.fileLoader.load = (url, onLoad) => {
      requests.push(url);
      const bytes = readFileSync(new URL("../../../public" + url, import.meta.url));
      expect(bytes.length).toBeLessThan(2_700_000);
      onLoad?.(Uint8Array.from(gunzipSync(bytes)).buffer);
    };
    const full = await parser.loadMesh(desk.userData.fullMesh) as Mesh;
    expect(requests).toEqual(["/models/frog-poses.bin?v=3"]);
    const original = (await frog).scene.getObjectByName("Frog") as SkinnedMesh;
    expect(Buffer.from(full.geometry.index!.array.buffer).equals(Buffer.from(original.geometry.index!.array.buffer))).toBe(true);
    for (const [name, attribute] of Object.entries(original.geometry.attributes)) {
      expect(Buffer.from(full.geometry.attributes[name].array.buffer).equals(Buffer.from(attribute.array.buffer))).toBe(true);
    }
    expect(full.morphTargetDictionary).toEqual(original.morphTargetDictionary);
    for (const key of ["position", "normal", "color"] as const) {
      const attributes = full.geometry.morphAttributes[key]!;
      const expected = original.geometry.morphAttributes[key]!;
      expect(attributes).toHaveLength(expected.length);
      for (const [index, attribute] of attributes.entries()) {
        expect(Buffer.from(attribute.array.buffer).equals(Buffer.from(expected[index].array.buffer))).toBe(true);
      }
      expect(desk.geometry.morphAttributes[key]).toHaveLength(3);
      expect(desk.geometry.morphAttributes[key]!.every(attribute => attribute.count === desk.geometry.attributes.position.count)).toBe(true);
    }
  });

  it.each(screens)("ships a transparent 3x phone texture for $label", ({ key }) => {
    const url = new URL("../../../public" + previewUrl(key), import.meta.url);
    const image = readFileSync(url);
    expect(image.toString("ascii", 8, 16)).toBe("WEBPVP8X");
    expect(image[20] & 0x10).toBeTruthy();
    expect(image.readUIntLE(24, 3) + 1).toBe(previewSize.width);
    expect(image.readUIntLE(27, 3) + 1).toBe(previewSize.height);
    expect(previewSize.width).toBeGreaterThanOrEqual(379 * 3);
    expect(image.length).toBeLessThan(300 * 1024);
  });

  it("alternates foot contact and returns to the first stride without a hold frame", async () => {
    const asset = readFileSync(new URL("../../../public/models/run.glb", import.meta.url));
    const { scene, animations } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
      .parseAsync(Uint8Array.from(asset).buffer, "");
    const runner = scene.getObjectByName("Stride") as Mesh;
    const left = scene.getObjectByName("FootLeft")!;
    const right = scene.getObjectByName("FootRight")!;
    const cycle = animations[0];
    expect(cycle.duration).toBeCloseTo(16 / 30);
    expect(runner.geometry.morphAttributes.normal).toHaveLength(20);
    expect(runner.geometry.morphAttributes.color).toHaveLength(20);
    expect(runner.geometry.morphTargetsRelative).toBe(true);
    expect(runner.geometry.attributes.color.itemSize).toBe(4);
    optimizeFrogSkin(runner);
    const material = runner.material as MeshStandardMaterial;
    const shader = { ...ShaderLib.standard, uniforms: {} } as Parameters<typeof material.onBeforeCompile>[0];
    material.onBeforeCompile(shader, {} as WebGLRenderer);
    expect(shader.uniforms).not.toHaveProperty("joints");
    expect(shader.vertexShader).toContain("uniform vec2 activeShapes");
    expect(runner.morphTargetDictionary).toMatchObject({ step02: 1, step08: 7, dip: 15, flail: 16, brace: 17, curl: 18, push: 19 });
    const mixer = new AnimationMixer(scene);
    mixer.clipAction(cycle).play();
    for (const phase of [0, .5, 1]) {
      mixer.setTime(phase * cycle.duration);
      Reflect.apply(runner.onBeforeRender, runner, []);
      const active = runner.morphTargetInfluences!.flatMap((weight, index) => weight ? [index, weight] : []);
      expect(shader.uniforms.shapeCount.value).toBe(active.length / 2);
      expect(shader.uniforms.activeShapes.value.slice(0, active.length)).toEqual(Float32Array.from(active));
      const [support, raised] = phase === .5 ? [right, left] : [left, right];
      expect(support.position.y).toBeLessThan(.04);
      expect(raised.position.y).toBeGreaterThan(.3);
      expect(runner.morphTargetInfluences![7]).toBeCloseTo(phase === .5 ? 1 : 0);
    }
    for (const track of cycle.tracks) {
      expect(track.times[0]).toBe(0);
      expect(track.values.slice(-track.getValueSize())).toEqual(track.values.slice(0, track.getValueSize()));
    }
  });

  it("keeps the animated clay character separate from the baked study", async () => {
    const { scene: character } = await frog;
    const { scene: study } = await model;
    const targets = {
      Frog: ["belly", "reach", "grip", "slump", "cavity", "shrug", "spine", "forearms", "fold", "arch", "ponder", "unlock", "crossed", "weave", "crouch"],
      Laughter: ["closed", "fold"], Smile: ["pout", "grin", "calm"], Droop: ["sad"],
      Eyes: ["curious", "content"], LeftPupil: ["curious", "content"], RightPupil: ["curious", "content"], Lids: [], Tear: [],
    };
    expect(study.getObjectByName("Contact")).toBeInstanceOf(Mesh);
    expect(character.children.filter(child => child instanceof Mesh)).toHaveLength(Object.keys(targets).length);
    for (const [name, channels] of Object.entries(targets)) {
      expect(study.getObjectByName(name)).toBeUndefined();
      const mesh = character.getObjectByName(name) as Mesh;
      expect(mesh.material).toBeInstanceOf(MeshStandardMaterial);
      const { attributes, morphAttributes } = mesh.geometry;
      expect(attributes.normal.count).toBe(attributes.position.count);
      expect(attributes.color.count).toBe(attributes.position.count);
      expect(attributes.position.count).toBeLessThan(65536);
      expect(mesh.morphTargetDictionary ?? {}).toEqual(Object.fromEntries(channels.map((key, index) => [key, index])));
      expect(morphAttributes.normal ?? []).toHaveLength(channels.length);
      if (name === "Frog" || name === "Eyes") expect(morphAttributes.color).toHaveLength(channels.length);
    }
  });

  it("supports the frog's two-weight skin and relative position, normal and RGBA morphs", async () => {
    const { scene } = await frog;
    const { geometry, skeleton } = scene.getObjectByName("Frog") as SkinnedMesh;
    const { color, skinIndex, skinWeight } = geometry.attributes;
    expect(geometry.morphTargetsRelative).toBe(true);
    expect(color.itemSize).toBe(4);
    expect(geometry.morphAttributes.color?.every(attribute => attribute.itemSize === 4)).toBe(true);
    for (let vertex = 0; vertex < skinWeight.count; vertex++) {
      const total = skinWeight.getX(vertex) + skinWeight.getY(vertex);
      const joint = Math.max(skinIndex.getX(vertex), skinIndex.getY(vertex));
      if (!Number.isFinite(total) || Math.abs(total - 1) > 1e-5 || joint >= skeleton.bones.length ||
          skinWeight.getZ(vertex) !== 0 || skinWeight.getW(vertex) !== 0) {
        throw new Error("Unsupported skin weights or joint indices at vertex " + vertex);
      }
    }
  });

  it("applies the optimized skin exactly once to Three's standard vertex shader", async () => {
    const { scene } = await frog;
    const body = (scene.getObjectByName("Frog") as SkinnedMesh).clone(false);
    optimizeFrogSkin(body);
    const material = body.material as MeshStandardMaterial;
    const shader = { ...ShaderLib.standard, uniforms: {} } as Parameters<typeof material.onBeforeCompile>[0];
    material.onBeforeCompile(shader, {} as WebGLRenderer);
    expect(shader.vertexShader).toContain("uniform vec2 activeShapes");
    expect(shader.vertexShader.match(/vec3 transformed\s*=/g)).toHaveLength(1);
    expect(shader.vertexShader).toContain("mat4 skin = joints");
    expect(shader.vertexShader).not.toMatch(/#include <(begin|skinbase|skinning|skinnormal|morphcolor|morphnormal|morphtarget)_vertex>/);
    material.dispose();
  });

  it.each([deskFrogUrl, "/models/frog.glb"])("keeps a closed belly and leg surface in %s", async url => {
    const data = readFileSync(new URL("../../../public" + url, import.meta.url));
    const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(Uint8Array.from(data).buffer, "");
    const body = scene.getObjectByName("Frog") as SkinnedMesh;
    expect(body).toBeInstanceOf(SkinnedMesh);
    expect(body.skeleton.bones.map(bone => bone.name)).toEqual(["Torso", "Soles"]);
    const { index, attributes } = body.geometry;
    const count = attributes.position.count;
    const edges = new Set<number>();
    const parents = Uint32Array.from({ length: count }, (_, vertex) => vertex);
    function root(vertex: number) {
      while (parents[vertex] !== vertex) {
        parents[vertex] = parents[parents[vertex]];
        vertex = parents[vertex];
      }
      return vertex;
    }
    const triangles = index!.array;
    for (let offset = 0; offset < triangles.length; offset += 3) {
      for (let corner = 0; corner < 3; corner++) {
        const start = triangles[offset + corner];
        const end = triangles[offset + (corner + 1) % 3];
        parents[root(start)] = root(end);
        edges.add(start * count + end);
      }
    }
    expect(new Set(parents.map(root)).size).toBe(1);
    expect(edges.size).toBe(triangles.length);
    for (const edge of edges) {
      if (!edges.has((edge % count) * count + Math.floor(edge / count))) throw new Error("Open edge: " + edge);
    }
  });

  it("keeps the baked props indexed, aligned and within the 16-bit vertex budget", async () => {
    const { scene } = await model;
    let triangles = 0;
    for (const name of ["Console", "Keys", "Mouse", "Power", "Window", "Study"]) {
      const { geometry, userData } = scene.getObjectByName(name) as Mesh;
      const { position, color } = geometry.attributes;
      const base = userData.clayBase;
      expect(position.count).toBeGreaterThan(base.vertices);
      expect(position.count).toBeLessThan(65536);
      expect(color.count).toBe(position.count);
      const indices = geometry.getIndex()!.array;
      triangles += indices.length / 3;
      expect(indices.length).toBeGreaterThan(base.indices);
      expect(indices.every((index, offset) => index < position.count && (offset < base.indices) === (index < base.vertices))).toBe(true);
    }
    expect(triangles).toBeLessThan(105_000);
  });

  it.each([[1490, 605], [2350, 520], [820, 840], [1024, 768], [390, 844], [320, 1100]])(
    "follows the Theatre desk edge in both directions without moving the camera at %i×%i", async (width, height) => {
      const project = getProject(`Desk wipe ${width}x${height}`, { state });
      await project.ready;
      const score = bindScore(project, types);
      const wipe = createDeskWipe();
      const samples = Array.from({ length: 201 }, (_, index) => 6 + index * .02);
      const forward = new Map<number, number[]>();
      for (const time of [...samples, ...samples.toReversed()]) {
        score.sequence.position = time;
        const { camera: pose } = score.read();
        const { floor, focus, pan, bank } = pose;
        const aspect = width / height;
        const portrait = width <= 740 || aspect <= .94;
        const study = portrait ? 0 : 1 - floor;
        const roomScale = portrait ? Math.max(1.91, .9 / aspect) : Math.max(1.055, (1.36 + .64 * study) / aspect);
        const range = (9.75 + floor * .63 - focus) * roomScale;
        const target = 3.35 - floor * 7.21;
        const offset = portrait ? -.017 : .198;
        const rise = portrait ? .157 : -.026;
        const camera = new PerspectiveCamera(38, 1, .05, 100);
        camera.position.set(Math.sin(pan) * range, target + .07 * range, Math.cos(pan) * range - 5.2);
        camera.lookAt(.1 + floor * .24, target, -5.2);
        camera.rotateZ(bank);
        camera.setViewOffset(width, height, -(offset * .992 - .017 * study) * width,
          -rise * (portrait ? 1.2 : .24) * height, width, height);
        camera.updateMatrixWorld();
        const originalPosition = camera.position.clone();
        const originalRotation = camera.quaternion.clone();
        const originalProjection = camera.projectionMatrix.clone();
        const frogBefore = new Vector3(.04, 3.94, -4.91).project(camera);
        const visibleHeight = Math.round(height * MathUtils.smoothstep(floor, .14, .97));
        const visible = wipe.update(camera, floor, visibleHeight, height);
        expect(visible).toBe(floor > 0 && visibleHeight < height);
        const uniforms = wipe.plane.material.uniforms;
        if (floor === 0) expect(uniforms.amount.value).toBe(0);
        if (floor >= .01) expect(uniforms.amount.value).toBe(1);
        for (const horizontal of [-12, 0, 12]) {
          const edge = new Vector3(horizontal, -.23, -.25).project(camera);
          const boundary = MathUtils.lerp(uniforms.edge.value.x, uniforms.edge.value.y, (1 + edge.x) / 2);
          expect(boundary).toBeCloseTo((1 + edge.y) / 2, 8);
        }
        expect(camera.position).toEqual(originalPosition);
        expect(camera.quaternion.toArray()).toEqual(originalRotation.toArray());
        expect(camera.projectionMatrix).toEqual(originalProjection);
        camera.updateMatrixWorld();
        expect(new Vector3(.04, 3.94, -4.91).project(camera)).toEqual(frogBefore);
        const result = [...uniforms.edge.value.toArray(), uniforms.amount.value, uniforms.reveal.value];
        if (forward.has(time)) expect(result).toEqual(forward.get(time));
        else forward.set(time, result);
      }
      wipe.dispose();
    });

  it("keeps every keycap on one wave coordinate and the screen mask in front of its rim", async () => {
    const { scene } = await model;
    const keys = scene.getObjectByName("Keys") as Mesh;
    const key = keys.geometry.getAttribute("_key");
    const centers = Array.from({ length: key.count }, (_, index) => [key.getX(index), key.getY(index)].join(","));
    expect(new Set(centers).size).toBe(48);
    const indices = keys.geometry.getIndex()!.array;
    expect(indices.every((index, offset) => centers[index] === centers[indices[offset - offset % 3]])).toBe(true);
    const mask = scene.getObjectByName("Window") as Mesh;
    const depth = mask.geometry.getAttribute("position").getZ(0) * mask.scale.z + mask.position.z;
    expect(depth).toBeCloseTo(.226, 3);
  });
});

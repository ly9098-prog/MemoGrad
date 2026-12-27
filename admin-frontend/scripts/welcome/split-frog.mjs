import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";

const directory = new URL("../../public/models/", import.meta.url);
const source = readFileSync(new URL("frog.glb", directory));
const length = source.readUInt32LE(12);
const model = JSON.parse(source.subarray(20, 20 + length));
const binary = source.subarray(28 + length);
const index = model.nodes.find(node => node.name === "Frog").mesh;
const body = model.meshes[index];
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const intro = structuredClone(body);
const names = ["belly", "slump", "ponder"];
const { attributes, indices, targets } = body.primitives[0];
const initial = names.map(name => targets[body.extras.targetNames.indexOf(name)]);
assert(initial.every(Boolean) && !model.animations);

function decode(id) {
  const view = model.bufferViews[model.accessors[id].bufferView];
  const packed = view.extensions.EXT_meshopt_compression;
  const bytes = new Uint8Array(view.byteLength);
  const start = packed.byteOffset ?? 0;
  MeshoptDecoder.decodeGltfBuffer(bytes, packed.count, packed.byteStride,
    binary.subarray(start, start + packed.byteLength), packed.mode, packed.filter);
  return bytes.buffer;
}

const positions = new Float32Array(decode(attributes.POSITION));
const triangles = Uint32Array.from(new Uint16Array(decode(indices)));
const features = [attributes.NORMAL, ...initial.map(target => target.POSITION)].map(id => new Float32Array(decode(id)));
const weights = [.06, .06, .06, ...initial.flatMap(() => [.5, .5, .5])];
const shapeData = new Float32Array(positions.length * features.length);
for (let vertex = 0; vertex < positions.length / 3; vertex++) {
  features.forEach((feature, slot) => {
    shapeData.set(feature.subarray(vertex * 3, vertex * 3 + 3), vertex * weights.length + slot * 3);
  });
}
const [simplified] = MeshoptSimplifier.simplifyWithAttributes(
  triangles, positions, 3, shapeData, weights.length, weights, null, 16000 * 3, .004, ["Regularize"],
);
const [remap, count] = MeshoptEncoder.reorderMesh(simplified, true, true);
const compact = new Map();

function addAccessor(id) {
  const accessor = structuredClone(model.accessors[id]);
  const view = structuredClone(model.bufferViews[accessor.bufferView]);
  const packed = view.extensions.EXT_meshopt_compression;
  const stride = packed.byteStride;
  let bytes;
  if (id === indices) {
    assert.equal(stride, 2);
    bytes = new Uint8Array(Uint16Array.from(simplified).buffer);
  } else {
    const source = new Uint8Array(decode(id));
    bytes = new Uint8Array(count * stride);
    remap.forEach((target, vertex) => {
      if (target < count) bytes.set(source.subarray(vertex * stride, (vertex + 1) * stride), target * stride);
    });
    if (accessor.min || accessor.max) {
      assert.equal(stride, 12);
      const values = new Float32Array(bytes.buffer);
      const axes = [0, 1, 2].map(axis => values.filter((_, offset) => offset % 3 === axis));
      accessor.min = axes.map(axis => Math.min(...axis));
      accessor.max = axes.map(axis => Math.max(...axis));
    }
  }
  accessor.count = packed.count = bytes.length / stride;
  view.byteOffset = model.buffers[view.buffer].byteLength;
  view.byteLength = bytes.length;
  model.buffers[view.buffer].byteLength += (view.byteLength + 3) & ~3;
  accessor.bufferView = model.bufferViews.push(view) - 1;
  const payload = MeshoptEncoder.encodeGltfBuffer(bytes, packed.count, stride, packed.mode);
  packed.byteLength = payload.length;
  compact.set(accessor.bufferView, payload);
  return model.accessors.push(accessor) - 1;
}

function compactAttributes(group) {
  return Object.fromEntries(Object.entries(group).map(([name, id]) => [name, addAccessor(id)]));
}

intro.primitives[0].indices = addAccessor(indices);
intro.primitives[0].attributes = compactAttributes(attributes);
intro.primitives[0].targets = initial.map(compactAttributes);
intro.weights = names.map(() => 0);
intro.extras = { targetNames: names, fullMesh: model.meshes.length };
model.meshes[index] = intro;
model.meshes.push(body);

const bodyViews = new Set([indices, ...Object.values(attributes), ...initial.flatMap(target => Object.values(target))]
  .map(id => model.accessors[id].bufferView));
const delayed = new Set(targets.flatMap(target => Object.values(target)).map(id => model.accessors[id].bufferView));
const base = [];
const poses = [];
const external = model.buffers.length;
model.buffers.push({ uri: "frog-poses.bin?v=3", byteLength: 0 });
model.buffers[0].byteLength = 0;
const views = [...model.bufferViews.entries()];
views.sort(([first], [second]) => Number(bodyViews.has(first)) - Number(bodyViews.has(second)));
for (const [id, view] of views) {
  const packed = view.extensions.EXT_meshopt_compression;
  assert.equal(packed.buffer, 0);
  const start = packed.byteOffset ?? 0;
  const data = compact.get(id) ?? binary.subarray(start, start + packed.byteLength);
  const padding = Buffer.alloc((4 - data.length % 4) % 4);
  packed.buffer = delayed.has(id) || bodyViews.has(id) ? external : 0;
  const buffer = model.buffers[packed.buffer];
  packed.byteOffset = buffer.byteLength;
  buffer.byteLength += data.length + padding.length;
  (packed.buffer === external ? poses : base).push(data, padding);
}

const json = Buffer.from(JSON.stringify(model));
const padded = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)]);
const header = Buffer.from(source.subarray(0, 20));
header.writeUInt32LE(28 + padded.length + model.buffers[0].byteLength, 8);
header.writeUInt32LE(padded.length, 12);
const chunk = Buffer.from(source.subarray(20 + length, 28 + length));
chunk.writeUInt32LE(model.buffers[0].byteLength, 0);

function output(name, data) {
  const file = new URL(name, directory);
  if (process.argv.includes("--check")) {
    assert(readFileSync(file).equals(data), "Run npm run bake:welcome to update " + name);
  } else {
    writeFileSync(file, data);
  }
}

output("frog-desk.glb", Buffer.concat([header, padded, chunk, ...base]));
output(model.buffers[external].uri, gzipSync(Buffer.concat(poses), { level: 9 }));

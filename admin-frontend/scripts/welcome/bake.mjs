import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import { props } from "./props.mjs";
import "./split-frog.mjs";

const path = new URL("../../public/welcome/study.glb", import.meta.url);
const source = readFileSync(path);
const length = source.readUInt32LE(12);
const model = JSON.parse(source.subarray(20, 20 + length));
const binary = source.subarray(28 + length);
const updates = new Map();
const compressed = view => view.extensions.EXT_meshopt_compression;
const slice = ext => binary.subarray(ext.byteOffset, ext.byteOffset + ext.byteLength);
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);

function compact({ positions, colors, triangles, keys }) {
  if (positions.length < 500) return { positions, colors, triangles, keys };
  const [indices] = MeshoptSimplifier.simplifyWithAttributes(
    Uint32Array.from(triangles), Float32Array.from(positions.flat()), 3,
    Float32Array.from(colors.flat()), 3, [.21, .21, .21], null, 0, .002, ["ErrorAbsolute", "LockBorder"],
  );
  const [remap, count] = MeshoptSimplifier.compactMesh(indices);
  const source = new Array(count);
  remap.forEach((target, index) => {
    if (target < count) source[target] = index;
  });
  return {
    positions: source.map(index => positions[index]), colors: source.map(index => colors[index]),
    triangles: indices, keys: keys.length ? source.flatMap(index => [keys[index * 2], keys[index * 2 + 1]]) : [],
  };
}

function replace(id, data, retained) {
  const attr = model.accessors[id];
  const view = model.bufferViews[attr.bufferView];
  const ext = compressed(view);
  const suffix = Buffer.from(data.buffer);
  let bytes = suffix;
  if (retained) {
    const decoded = Buffer.alloc(view.byteLength);
    MeshoptDecoder.decodeGltfBuffer(decoded, ext.count, ext.byteStride, slice(ext), ext.mode, ext.filter);
    bytes = Buffer.concat([decoded.subarray(0, retained * ext.byteStride), suffix]);
  }
  attr.count = bytes.length / ext.byteStride;
  assert(Number.isInteger(attr.count));
  if (attr.type === "VEC3") {
    const xyz = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2);
    const axes = [0, 1, 2].map(axis => xyz.filter((_, offset) => offset % 4 === axis));
    attr.min = axes.map(values => Math.min(...values));
    attr.max = axes.map(values => Math.max(...values));
  }
  updates.set(attr.bufferView, bytes);
}

for (const [name, build] of Object.entries(props)) {
  const node = model.nodes.find(item => item.name === name);
  const part = model.meshes[node.mesh].primitives[0];
  const { vertices, indices } = node.extras.clayBase;
  const { positions, colors, triangles, keys } = compact(build());
  assert(!part.targets && vertices + positions.length < 65536, name);
  assert.equal(positions.length, colors.length);
  const packed = positions.flatMap(point => {
    const coords = point.map((value, axis) => Math.round((value - node.translation[axis]) / node.scale[axis]));
    assert(coords.every(value => value >= 0 && value <= 65535));
    return [...coords, 0];
  });
  replace(part.attributes.POSITION, Uint16Array.from(packed), vertices);
  replace(part.attributes.COLOR_0, Uint8ClampedArray.from(colors.flatMap(color => [...color.map(value => value * 255), 255])), vertices);
  assert(triangles.every(index => index >= 0 && index < positions.length));
  replace(part.indices, Uint16Array.from(triangles, index => index + vertices), indices);
  if (part.attributes._KEY !== undefined) {
    assert.equal(keys.length, positions.length * 2);
    replace(part.attributes._KEY, Float32Array.from(keys), 0);
  }
}

const align = size => (size + 3) & ~3;
const chunks = [];
let packedSize = 0;
let decodedSize = 0;
for (const [index, view] of model.bufferViews.entries()) {
  const ext = compressed(view);
  let payload = slice(ext);
  const bytes = updates.get(index);
  if (bytes) {
    view.byteLength = bytes.length;
    ext.count = bytes.length / ext.byteStride;
    payload = MeshoptEncoder.encodeGltfBuffer(bytes, ext.count, ext.byteStride, ext.mode);
  }
  ext.byteOffset = packedSize;
  ext.byteLength = payload.length;
  view.byteOffset = decodedSize;
  chunks.push(payload, Buffer.alloc(align(payload.length) - payload.length));
  packedSize += align(payload.length);
  decodedSize += align(view.byteLength);
}
model.buffers[0].byteLength = packedSize;
model.buffers[1].byteLength = decodedSize;
const json = Buffer.from(JSON.stringify(model));
const header = Buffer.from(source.subarray(0, 20));
header.writeUInt32LE(28 + align(json.length) + packedSize, 8);
header.writeUInt32LE(align(json.length), 12);
const chunk = Buffer.from(source.subarray(20 + length, 28 + length));
chunk.writeUInt32LE(packedSize, 0);
const result = Buffer.concat([header, json, Buffer.alloc(align(json.length) - json.length, 32), chunk, ...chunks]);
if (process.argv.includes("--check")) {
  assert(result.equals(source), "Run npm run bake:welcome to update the model");
} else {
  writeFileSync(path, result);
}

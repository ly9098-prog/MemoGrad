import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";

const directory = new URL("../../public/models/", import.meta.url);
const source = readFileSync(new URL("frog.glb", directory));
const length = source.readUInt32LE(12);
const model = JSON.parse(source.subarray(20, 20 + length));
const binary = source.subarray(28 + length);
const index = model.nodes.find(node => node.name === "Frog").mesh;
const body = model.meshes[index];
const intro = structuredClone(body);
const names = ["belly", "slump", "ponder"];
const targets = body.primitives[0].targets;
const initial = names.map(name => targets[body.extras.targetNames.indexOf(name)]);
assert(initial.every(Boolean) && !model.animations);
intro.primitives[0].targets = initial;
intro.weights = names.map(() => 0);
intro.extras = { targetNames: names, fullMesh: model.meshes.length };
model.meshes[index] = intro;
model.meshes.push(body);

const delayed = new Set(targets.filter(target => !initial.includes(target))
  .flatMap(target => Object.values(target).map(id => model.accessors[id].bufferView)));
const base = [];
const poses = [];
const external = model.buffers.length;
model.buffers.push({ uri: "frog-poses.bin", byteLength: 0 });
model.buffers[0].byteLength = 0;
for (const [id, view] of model.bufferViews.entries()) {
  const packed = view.extensions.EXT_meshopt_compression;
  assert.equal(packed.buffer, 0);
  const start = packed.byteOffset ?? 0;
  const data = binary.subarray(start, start + packed.byteLength);
  const padding = Buffer.alloc((4 - data.length % 4) % 4);
  packed.buffer = delayed.has(id) ? external : 0;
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
output(model.buffers[external].uri, Buffer.concat(poses));

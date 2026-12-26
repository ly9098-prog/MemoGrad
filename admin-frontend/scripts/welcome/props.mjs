import { CatmullRomCurve3, Color, Euler, Vector3 } from "three";
import quality from "../../src/app/welcome/quality.json" with { type: "json" };

const { bevel, segments, studio, clay } = quality;
const { PI, sin, cos, exp } = Math;
const key = new Vector3(...studio.key.position).normalize();
const half = key.clone().add(new Vector3(0, 0, 1)).normalize();
const sky = new Color(studio.sky);
const bounce = new Color(studio.bounce);
const warm = new Color(studio.key.color);
const sample = (steps, fn) => Array.from({ length: steps + 1 }, (_, step) => fn(step / steps));
const around = (steps, fn) => Array.from({ length: steps }, (_, step) => fn(2 * PI * step / steps));

function illuminate(color, normal, contact) {
  const diffuse = Math.max(0, (normal.dot(key) + clay.wrap) / (1 + clay.wrap));
  const light = bounce.clone().lerp(sky, .5 + normal.y * .5).multiplyScalar(studio.fill / PI);
  light.add(warm.clone().multiplyScalar(diffuse * studio.key.intensity / PI));
  const specular = Math.max(0, normal.dot(half)) ** (4 / clay.roughness ** 2);
  const reflection = color.clone().lerp(warm, 1 - clay.metalness).multiplyScalar(.042 * specular);
  return color.multiply(light).add(reflection).multiplyScalar(1 - clay.contact * contact).toArray();
}

function roundedContour(width, height, radius, steps) {
  return [0, 1, 2, 3].flatMap(quadrant => sample(steps, ratio => [
    (quadrant === 0 || quadrant === 3 ? 1 : -1) * (width / 2 - radius),
    (quadrant < 2 ? 1 : -1) * (height / 2 - radius),
    (quadrant + ratio) * PI / 2,
  ]));
}

function mesh() {
  const positions = [], colors = [], triangles = [], keys = [];
  function surface(rows, center, paint, { rotation = [], open = false, keyboard = false } = {}) {
    const origin = new Vector3(...center);
    const angle = new Euler(...rotation);
    rows = rows.map(ring => ring.map(point => new Vector3(...point)));
    const width = rows[0].length;
    const start = positions.length;
    for (const [layer, ring] of rows.entries()) {
      for (const [index, point] of ring.entries()) {
        const next = index + 1 === width ? 0 : index + 1;
        const vertex = positions.length;
        if (layer && (!open || next)) {
          const right = vertex - index + next;
          triangles.push(vertex - width, right - width, vertex, vertex, right - width, right);
        }
        const local = point;
        const position = local.clone().applyEuler(angle).add(origin);
        const tangent = new Vector3().subVectors(ring[open && !next ? index : next], ring[index ? index - 1 : open ? 0 : width - 1]);
        const along = new Vector3().subVectors(rows[Math.min(layer + 1, rows.length - 1)][index], rows[Math.max(0, layer - 1)][index]);
        const normal = tangent.cross(along).normalize().applyEuler(angle);
        const [base, shadow = 0] = typeof paint === "function" ? paint(local, layer, index) : [paint];
        positions.push(position.toArray());
        colors.push(illuminate(new Color(base), normal, shadow));
        if (keyboard) keys.push(origin.x, origin.z);
      }
    }
    if (!open) {
      const end = positions.length - width;
      for (let index = 1; index < width - 1; index++) {
        triangles.push(start, start + index + 1, start + index, end, end + index, end + index + 1);
      }
    }
  }

  function panel(center, size, paint, { rotation, keyboard = false, corner, taper = 0 } = {}) {
    const [width, height, depth] = size;
    const short = Math.min(width, height);
    const edge = Math.min(bevel.maxEdge, Math.min(short, depth) * (keyboard ? bevel.keyRatio : bevel.edgeRatio));
    const radius = corner ?? Math.max(edge * 1.4, short * bevel.cornerRatio);
    const steps = keyboard || short < .2 ? segments.key : segments.corner;
    const fillet = keyboard ? Math.ceil(segments.edge / 2) : segments.edge;
    const contour = roundedContour(width, height, radius, steps);
    const rings = [];
    function ring(level, inset, shrink = 0) {
      const scale = 1 - taper * (.5 + level / depth);
      const corners = contour.map(([horizontal, vertical, angle]) => [
        (horizontal - Math.sign(horizontal) * shrink + cos(angle) * (radius - inset)) * scale,
        (vertical - Math.sign(vertical) * shrink + sin(angle) * (radius - inset)) * scale,
        level,
      ]);
      rings.push(corners);
    }
    for (const sign of [-1, 1]) {
      if (sign < 0) ring(-depth / 2, edge * 1.22);
      for (let step = 0; step <= fillet; step++) {
        const angle = PI / 2 * (sign < 0 ? 1 - step / fillet : step / fillet);
        ring(sign * (depth / 2 - edge + edge * sin(angle)), edge * (1 - cos(angle)));
      }
      if (sign > 0) {
        ring(depth / 2, edge * 1.22);
        if (short > 1) {
          for (const shrink of [.06, .14, .23, .32, .39]) ring(depth / 2, edge * 1.22, shrink);
        }
      }
    }
    surface(rings, center, paint, { rotation, keyboard });
  }

  function lathe(center, profile, paint, rotation = [], steps = segments.round) {
    const rows = profile.map(([radius, level]) => around(steps, angle => [radius * cos(angle), radius * sin(angle), level]));
    surface(rows, center, paint, { rotation });
  }
  return { positions, colors, triangles, keys, panel, surface, lathe };
}

const up = [-PI / 2, 0, 0];
const cream = 0xfff4da;
const pine = 0x135447;
const mint = 0x54dbac;
const coral = 0xf45c40;

function desk() {
  const model = mesh();
  const { panel, lathe, surface } = model;
  panel([0, 3.47, -1.49], [7.44, 6.33, 2.18], 0x137255);
  panel([0, 3.465, -.616], [7.55, 6.46, 1.18], point => {
    const gap = Math.max(0, Math.abs(point.x) - 3.315, Math.abs(point.y - .395) - 2.51);
    return [cream, .92 * exp(-gap * 12) + .42 * exp(-2 * (point.y + 3.23))];
  });
  panel([0, 3.86, -.107], [6.63, 5.02, .30], point => {
    const gap = Math.max(0, Math.abs(point.x) - 3.195, Math.abs(point.y) - 2.405);
    return [0xdfc599, 1.25 * exp(-gap * 21)];
  });
  panel([0, 3.86, .016], [6.39, 4.81, .31], 0x0d392f);
  panel([0, 3.86, .127], [6.24, 4.66, .17], 0x102e2a);
  panel([2.42, .888, -.01], [1.86, .674, .14], 0xd7b88c);
  for (let vent = -4; vent <= 5; vent++) {
    panel([vent * .161, .878, -.012], [.069, .422, .046], 0x957653, { rotation: [0, 0, -.18] });
  }
  panel([0, .141, 1.81], [6.59, 2.128, .255], pine, { rotation: up });
  panel([0, .356, 1.81], [6.59, 2.128, .24], cream, { rotation: up });
  panel([0, .47, 1.81], [6.25, 1.876, .07], 0x21443a, { rotation: up });
  const pot = [-4.2, 0, .26];
  lathe(pot, [[.39, .015], [.43, .015], [.46, .022], [.48, .049], [.49, .082], [.60, .78], [.61, .85], [.59, .88]],
    point => [0xef633e, .18 + .9 * (point.z / .88) ** 6], up);
  lathe(pot, [[.58, .806], [.643, .806], [.667, .82], [.677, .845], [.677, .954], [.671, .98], [.65, .994], [.6, .994], [.566, .983], [.556, .957]], 0xff8953, up);
  lathe(pot, [[.562, .935], [.562, .965], [.52, .965]], 0x874731, up);
  const leaves = [
    [-.11, 1.83, .21, -.11, 0x16865d], [.78, 1.25, .21, -.09, 0x19966c],
    [-.91, 1.1, .23, .02, 0x218761], [.91, .69, .185, .19, 0x30865c],
    [-.95, .53, .16, .21, 0x78b93e], [-.36, 1.13, .20, -.32, 0x8ac745], [.6, 1.33, .237, -.38, 0x84cc49],
  ];
  for (const [lean, height, radius, offset, color] of leaves) {
    const rows = sample(segments.organic / 2, ratio => {
      const spread = radius * (.05 + sin(PI * ratio) ** .68);
      return around(24, angle => [spread * cos(angle), spread * .49 * sin(angle) + ratio * ratio * offset, Math.hypot(height, lean) * ratio]);
    });
    surface(rows, [-4.2 + .12 * lean, .955, .26 - offset * .28], point => [color, exp(-point.z * 3)],
      { rotation: [-PI / 2, Math.atan2(lean, height), 0] });
  }
  const cable = new CatmullRomCurve3([[3.44, .115, -1.936], [4.92, .1, -1.83], [5.53, .1, -1.32], [5.48, .1, -.77], [4.73, .1, .036], [4.53, .14, 1.42]].map(point => new Vector3(...point)));
  const wire = sample(segments.round, ratio => {
    const point = cable.getPoint(ratio);
    const tangent = cable.getTangent(ratio);
    return around(12, angle => [point.x + .069 * tangent.z * cos(angle), point.y + .069 * sin(angle), point.z - .069 * tangent.x * cos(angle)]);
  });
  surface(wire, [0, 0, 0], pine);
  return model;
}

function keyboard() {
  const model = mesh();
  const unit = .405;
  const singles = count => Array(count).fill(1);
  const layout = [[...singles(13), 2], [1.5, ...singles(12), 1.5], [2, ...singles(11), 2], [1.5, 1, 1, 8, 1, 1, 1.5]];
  for (const [row, widths] of layout.entries()) {
    let cursor = -7.5;
    for (const [index, units] of widths.entries()) {
      const center = [(cursor + units / 2) * unit, .58, 1.17 + row * .427];
      const color = !row && !index ? coral : row === 2 && units === 2 && index ? 0xffb52e : units > 1 ? mint : 0xfff7e1;
      model.panel(center, [units * unit - .04, .388, .222], point => [color, 1.6 * (.5 - point.z / .222)],
        { keyboard: true, taper: .04, rotation: up });
      cursor += units;
    }
  }
  return model;
}

function mouse() {
  const model = mesh();
  const center = [4.44, 0, 1.98];
  const rotation = [-PI / 2, -.25, 0, "YXZ"];
  const outline = [[.79, .02], [.88, .02], [.943, .04], [.974, .08], [.978, .166], [.966, .19], [.94, .203],
    [.974, .216], [.997, .253], [1, .314], [.985, .381], [.946, .443], [.88, .495], [.793, .533], [.64, .558], [.44, .57], [.2, .575]];
  const power = value => Math.sign(value) * Math.abs(value) ** .77;
  const rows = outline.map(([radius, level]) => around(segments.round, angle => {
    const along = .871 * radius * power(sin(angle));
    return [.563 * radius * power(cos(angle)), along, level * (1 - .104 * along - .17 * along ** 2)];
  }));
  model.surface(rows, center, (_, layer) => [layer < 7 ? pine : cream, layer === 6 ? .8 : 0], { rotation });
  model.panel([4.506, .565, 1.724], [.175, .453, .066], 0x184b3e, { rotation, corner: .08 });
  model.panel([4.506, .607, 1.724], [.114, .34, .095], 0x28b78b, { rotation, corner: .052 });
  return model;
}

function clock(model) {
  const center = [3.018, 2.72, -6.34];
  const scarlet = 0xf64e39;
  const caseProfile = [[.82, -.279], [1.13, -.279], [1.204, -.267], [1.254, -.241], [1.29, -.193], [1.31, -.125],
    [1.315, -.02], [1.315, .153], [1.306, .212], [1.283, .266], [1.245, .308], [1.204, .332], [1.17, .339],
    [1.139, .339], [1.113, .334], [1.094, .32], [1.08, .296], [1.076, .259], [1.075, .216], [.91, .197]];
  model.lathe(center, caseProfile, (_, layer) => [scarlet, layer > 14 ? .64 : 0], [], segments.dial);
  const face = sample(20, ratio => [1.099 - 1.07 * ratio, .27 + .018 * (1 - (1 - ratio) ** 2)]);
  model.lathe(center, face, point => {
    const radius = Math.hypot(point.x, point.y);
    const rim = exp(-(((1.09 - radius) * 13) ** 2));
    const axle = exp(-((radius * 4.7) ** 2));
    return [0xfff6dc, 1.04 * rim + .7 * axle];
  }, [], segments.dial);
  model.lathe(center, [[.073, .328], [.09, .34], [.092, .448], [.126, .464], [.142, .485], [.142, .507],
    [.138, .526], [.125, .542], [.102, .555], [.064, .562], [.021, .565]], scarlet);
  const cap = [[.34, -.14], [.507, -.14], [.538, -.134], [.553, -.113], [.557, -.086], [.552, -.064], [.537, -.052],
    [.519, -.046], [.511, .012], [.483, .098], [.427, .191], [.348, .265], [.253, .319], [.159, .344], [.074, .354]];
  for (const sign of [-1, 1]) {
    model.lathe([3.018 + sign * .844, 3.966, -6.34], cap, (_, layer) => [0xffbe31, layer < 3 ? .85 : 0], [-PI / 2, 0, -.591 * sign, "ZXY"]);
  }
}

function windowView(model) {
  const ridges = [
    [0x97c6b0, [6.14, 6.12, 6.02, 5.79, 5.55, 5.51, 5.79, 6.09, 6.26, 6.18, 6.08, 5.98, 5.8, 5.57, 5.5, 5.73, 6.07, 6.31, 6.26, 6.01]],
    [0x50988e, [5.53, 5.19, 4.97, 5.03, 5.33, 5.64, 5.7, 5.61, 5.52, 5.42, 5.21, 4.98, 4.99, 5.3, 5.62, 5.78, 5.67, 5.46, 5.33, 5.26]],
    [0x296e61, [4.28, 4.67, 4.96, 5.13, 5.13, 5.05, 4.99, 4.88, 4.64, 4.44, 4.53, 4.86, 5.17, 5.21, 5.06, 4.92, 4.8, 4.66, 4.52, 4.36]],
  ];
  for (const [layer, [color, heights]] of ridges.entries()) {
    const spline = new CatmullRomCurve3(heights.map((height, index) => new Vector3(.69 + index * .3, height, 0)));
    const ridge = spline.getPoints(segments.ridge);
    const rows = [[0, 0], [.6, 0], [.94, 0], [.986, 0], [.995, -.002], [1, -.006]].map(([ratio, depth]) =>
      ridge.map(point => [point.x, 3.24 + ratio * (point.y - 3.24), depth]));
    model.surface(rows, [0, 0, -8.632 + layer * .04], point => [color, Math.max(0, 6 - point.y) * .38], { open: true });
  }
  const sun = sample(18, ratio => [.57 * cos(ratio * 1.54), .055 * sin(ratio * 1.54)]);
  model.lathe([2.35, 6.42, -8.75], sun, point => [new Color(0xf98141).lerp(new Color(0xffb257), .5 + point.y / 1.14)], [], segments.dial);
  const cloud = sample(segments.round, ratio => {
    const horizontal = .74 * cos((.996 * ratio + .002) * PI);
    const puff = offset => exp(-(((horizontal - offset) / .245) ** 2));
    const envelope = Math.sqrt(1 - (horizontal / .74) ** 2);
    const height = envelope * (.402 + .317 * puff(.084) + .254 * puff(-.503) + .202 * puff(.555));
    return around(segments.organic, angle => [horizontal, height * (.32 + .5 * cos(angle)) - .066 * envelope, .115 * envelope * sin(angle)]);
  });
  model.surface(cloud.reverse(), [4.54, 6.68, -8.64], 0xfff8e3);
}

export const props = {
  Console: desk,
  Keys: keyboard,
  Mouse: mouse,
  Power() {
    const model = mesh();
    model.panel([2.656, .891, .084], [.944, .43, .27], coral);
    return model;
  },
  Window() {
    const model = mesh();
    const radius = bevel.cornerRatio * 4.41;
    const outline = roundedContour(5.97, 4.41, radius, segments.corner).map(([horizontal, vertical, angle]) =>
      [horizontal + radius * cos(angle), 3.86 + vertical + radius * sin(angle), .226]);
    model.positions.push([0, 3.86, .226], ...outline);
    for (let index = 0; index < outline.length; index++) model.triangles.push(0, index + 1, (index + 1) % outline.length + 1);
    model.colors.push(...model.positions.map(() => [1, 1, 1]));
    return model;
  },
  Study() {
    const model = mesh();
    clock(model);
    windowView(model);
    return model;
  },
};

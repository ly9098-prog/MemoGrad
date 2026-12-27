import {
  Color, CustomBlending, FramebufferTexture, LinearFilter, MathUtils, Mesh, MeshBasicMaterial, OneMinusSrcAlphaFactor, OrthographicCamera,
  type PerspectiveCamera, PlaneGeometry, ShaderMaterial, Vector2, Vector3, type WebGLRenderer, ZeroFactor,
} from "three";
import { runSky } from "./quality.json";

const surfaceVertex = `varying vec2 surface;
  void main() {
    surface = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

export function createDeskWipe() {
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 2);
  const left = new Vector3();
  const right = new Vector3();
  const plane = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    uniforms: {
      edge: { value: new Vector2() },
      reveal: { value: 0 },
      amount: { value: 0 },
      sky: { value: new Color(runSky) },
    },
    vertexShader: surfaceVertex,
    fragmentShader: `varying vec2 surface;
      uniform vec2 edge;
      uniform float reveal;
      uniform float amount;
      uniform vec3 sky;
      void main() {
        float boundary = max(reveal, mix(edge.x, edge.y, surface.x));
        float coverage = 1.0 - smoothstep(boundary - fwidth(surface.y), boundary, surface.y);
        gl_FragColor = vec4(sky, amount * coverage);
        #include <colorspace_fragment>
      }`,
    depthWrite: false, depthTest: false, transparent: true,
  }));
  plane.position.z = -1;
  return {
    camera, plane,
    update(view: PerspectiveCamera, floor: number, visibleHeight: number, height: number) {
      const uniforms = plane.material.uniforms;
      uniforms.amount.value = MathUtils.smoothstep(floor, 0, .01);
      uniforms.reveal.value = visibleHeight / height;
      left.set(-1, -.23, -.25).project(view);
      right.set(1, -.23, -.25).project(view);
      const slope = (right.y - left.y) / (right.x - left.x);
      const intercept = left.y - left.x * slope;
      uniforms.edge.value.set((1 + intercept - slope) / 2, (1 + intercept + slope) / 2);
      return floor > 0 && visibleHeight < height;
    },
    dispose() { plane.geometry.dispose(); plane.material.dispose(); },
  };
}

export function createKeycaps(scale: number, material: MeshBasicMaterial) {
  const wave = new Vector3(0, 0, 10);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.wave = { value: wave };
    shader.uniforms.keyScale = { value: scale };
    shader.vertexShader = `attribute vec2 _key;
      uniform vec3 wave;
      uniform float keyScale;
    ` + shader.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      float phase = wave.z - distance(_key, wave.xy) * 0.105;
      float pressure = smoothstep(0.0, 0.065, phase) * (1.0 - smoothstep(0.065, 0.24, phase));
      float glow = smoothstep(0.0, 0.11, phase) * (1.0 - smoothstep(0.13, 0.42, phase));
      transformed.y += (0.072 * glow - 0.16 * pressure) / keyScale;
      vec3 light = mix(vec3(0.025, 0.92, 0.5), vec3(1.0, 0.43, 0.035), pressure);
      vColor.rgb = mix(vColor.rgb, light * (vColor.rgb * 0.81 + 0.3), glow);
    `);
  };
  return { material, wave };
}

export function createLens() {
  const size = 256;
  const texture = new FramebufferTexture(size, size);
  texture.magFilter = LinearFilter;
  const center = new Vector3();
  const origin = new Vector2();
  function capture(renderer: WebGLRenderer, left: number, bottom: number, radius: number) {
    const ratio = renderer.getPixelRatio();
    center.set(Math.round(left * ratio), Math.round(bottom * ratio), Math.min(radius * ratio, size * .46));
    origin.set(center.x - size / 2, center.y - size / 2);
    renderer.copyFramebufferToTexture(texture, origin);
  }
  return { texture, center, capture };
}

export function createReflection(intensity: number, aspect: number, lens?: ReturnType<typeof createLens>) {
  return new ShaderMaterial({
    defines: lens ? { MAGNIFY: 1 } : {},
    uniforms: {
      lensMap: { value: lens?.texture }, center: { value: lens?.center },
      offset: { value: 0 }, intensity: { value: intensity }, aspect: { value: aspect }, pointer: { value: new Vector3() },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: surfaceVertex,
    fragmentShader: `varying vec2 surface;
       uniform float offset;
       uniform float intensity;
       uniform float aspect;
       uniform vec3 pointer;
       #ifdef MAGNIFY
       uniform sampler2D lensMap;
       uniform vec3 center;
       #endif
       void main() {
         float axis = surface.x + (surface.y - 0.5) * 0.47 - offset;
         float shine = 0.74 * exp(-54.0 * axis * axis) + 0.19 * exp(-1250.0 * pow(abs(axis + 0.2), 2.0));
         vec2 delta = (surface - pointer.xy) * vec2(aspect, 1.0);
         #ifdef MAGNIFY
         if (pointer.z > 0.001) {
           vec2 pixels = gl_FragCoord.xy - center.xy;
           float distanceFromCenter = length(pixels) / center.z;
           if (distanceFromCenter < 1.0) {
             float bend = 0.74 + 0.26 * pow(distanceFromCenter, 5.0);
             vec2 offsetUV = pixels / vec2(textureSize(lensMap, 0));
             vec2 sampleUV = 0.5 + offsetUV * bend;
             vec3 color = texture2D(lensMap, sampleUV).rgb;
             vec2 fringe = offsetUV * 0.019 * pow(distanceFromCenter, 3.0);
             color.r = texture2D(lensMap, sampleUV + fringe).r;
             color.b = texture2D(lensMap, sampleUV - fringe).b;
             float edge = smoothstep(0.78, 0.98, distanceFromCenter);
             float glitter = smoothstep(-0.1, 0.25, offsetUV.y - offsetUV.x);
             color = mix(color, vec3(1.0, 0.99, 0.88), 0.04 + edge * (0.1 + glitter * 0.69));
             gl_FragColor = vec4(color, pointer.z * (1.0 - smoothstep(0.96, 1.0, distanceFromCenter)));
             return;
           }
         }
         gl_FragColor = vec4(1.0, 0.968, 0.862, shine * intensity);
         #else
         float radius = length(delta);
         float lens = exp(-1100.0 * pow(abs(radius - 0.161), 2.0));
         float arc = smoothstep(-0.04, 0.17, delta.y - delta.x);
         float glint = lens * (0.036 + 0.28 * arc) + 0.12 * exp(-36.0 * radius * radius);
         vec3 tint = mix(vec3(0.51, 0.96, 0.93), vec3(1.0, 0.89, 0.59), arc);
         vec3 light = mix(vec3(1.0, 0.968, 0.862), tint, pointer.z * lens);
         gl_FragColor = vec4(light, shine * intensity + glint * pointer.z);
         #endif
       }`,
  });
}

export function createDissolve() {
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 2);
  const plane = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    uniforms: { progress: { value: 0 } },
    vertexShader: surfaceVertex,
    fragmentShader: `varying vec2 surface;
      uniform float progress;
      void main() {
        float phase = surface.x * 9.0 + progress * 5.0;
        float wave = 0.043 * sin(phase) + 0.017 * sin(phase * 2.7);
        float front = mix(-0.19, 1.19, progress) + wave;
        gl_FragColor = vec4(0.0, 0.0, 0.0, smoothstep(-0.12, 0.12, front - surface.y));
      }`,
    depthWrite: false, depthTest: false, transparent: true,
    blending: CustomBlending, blendSrc: ZeroFactor, blendDst: OneMinusSrcAlphaFactor,
  }));
  plane.position.z = -1;
  return { camera, plane, dispose() { plane.geometry.dispose(); plane.material.dispose(); } };
}

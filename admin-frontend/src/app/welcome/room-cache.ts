import {
  DepthTexture, Matrix4, Mesh, type Object3D, type PerspectiveCamera, PlaneGeometry, type Scene,
  ShaderMaterial, Vector4, type WebGLRenderer, WebGLRenderTarget,
} from "three";

const maxRoomPixels = 2_000_000;

export function createRoomCache(renderer: WebGLRenderer, rooms: Scene, camera: PerspectiveCamera, props: Object3D[]) {
  for (const prop of props) prop.traverse(object => object.layers.set(1));
  const projection = new Matrix4();
  const lastProjection = new Matrix4();
  const viewport = new Vector4();
  const target = new WebGLRenderTarget(1, 1, { samples: 4, depthTexture: new DepthTexture(1, 1) });
  const layer = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    uniforms: { room: { value: target.texture }, depth: { value: target.depthTexture }, left: { value: 0 } },
    vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `uniform sampler2D room;
      uniform highp sampler2D depth;
      uniform int left;
      void main() {
        ivec2 pixel = ivec2(gl_FragCoord.xy) - ivec2(left, 0);
        gl_FragColor = texelFetch(room, pixel, 0);
        gl_FragDepth = texelFetch(depth, pixel, 0).r;
      }`,
  }));
  layer.frustumCulled = false;
  let stationary = 0;
  let cached = false;
  let visibleStart: number | undefined;

  function allowsRatio(width: number, height: number, ratio: number) {
    if (visibleStart === undefined) return true;
    const pixelsWide = Math.round(width * ratio) - Math.round(visibleStart * ratio);
    return pixelsWide * Math.round(height * ratio) <= maxRoomPixels;
  }

  function release() {
    visibleStart = undefined;
    if (target.width !== 1 || target.height !== 1) target.setSize(1, 1);
    stationary = 0;
    cached = false;
  }

  function renderLive() {
    camera.layers.enable(1);
    renderer.render(rooms, camera);
    camera.layers.disable(1);
  }

  function render(settled: boolean, start: number) {
    if (!settled) return renderLive();
    renderer.getCurrentViewport(viewport);
    const left = Math.round(start * renderer.getPixelRatio());
    const width = viewport.z - left;
    const height = viewport.w;
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (width <= 0 || width * height > maxRoomPixels) {
      release();
      return renderLive();
    }
    visibleStart = start;
    if (!projection.equals(lastProjection)) {
      lastProjection.copy(projection);
      stationary = 0;
      cached = false;
    } else {
      stationary++;
    }
    if (stationary < 3) return renderLive();
    if (!cached || target.width !== width || target.height !== height || layer.material.uniforms.left.value !== left) {
      target.setSize(width, height);
      target.viewport.set(-left, 0, viewport.z, height);
      layer.material.uniforms.left.value = left;
      camera.layers.set(1);
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(rooms, camera);
      renderer.setRenderTarget(null);
      camera.layers.set(0);
      cached = true;
    }
    renderer.render(layer, camera);
    renderer.render(rooms, camera);
  }

  function dispose() {
    target.dispose();
    layer.geometry.dispose();
    layer.material.dispose();
  }

  return { render, release, dispose, allowsRatio };
}

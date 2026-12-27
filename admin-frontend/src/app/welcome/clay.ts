import { FrontSide, Matrix4, type Mesh, type MeshStandardMaterial, SkinnedMesh } from "three";

export function optimizeFrogSkin(mesh: Mesh) {
  let activeShapes = new Float32Array(mesh.morphTargetInfluences!.length * 2);
  const shapeCount = { value: 0 };
  const skin = mesh instanceof SkinnedMesh ? mesh : undefined;
  const joints = skin?.skeleton.bones.map(() => new Matrix4());
  if (skin) {
    skin.material = (skin.material as MeshStandardMaterial).clone();
    skin.material.side = FrontSide;
  }
  const material = mesh.material as MeshStandardMaterial;
  mesh.onBeforeRender = () => {
    const weights = mesh.morphTargetInfluences!;
    if (activeShapes.length !== weights.length * 2) {
      activeShapes = new Float32Array(weights.length * 2);
      material.needsUpdate = true;
    }
    let count = 0;
    for (let index = 0; index < weights.length; index++) {
      if (weights[index] === 0) continue;
      activeShapes[count * 2] = index;
      activeShapes[count * 2 + 1] = weights[index];
      count++;
    }
    shapeCount.value = count;
    if (!skin || !joints) return;
    for (let index = 0; index < joints.length; index++) {
      joints[index].fromArray(skin.skeleton.boneMatrices!, index * 16)
        .multiply(skin.bindMatrix).premultiply(skin.bindMatrixInverse);
    }
  };
  material.onBeforeCompile = shader => {
    shader.uniforms.activeShapes = { value: activeShapes };
    shader.uniforms.shapeCount = shapeCount;
    if (joints) shader.uniforms.joints = { value: joints };
    shader.vertexShader = shader.vertexShader
      .replace("#include <skinning_pars_vertex>", `
        uniform vec2 activeShapes[MORPHTARGETS_COUNT];
        uniform int shapeCount;
        ${joints ? `uniform mat4 joints[${joints.length}];` : ""}
      `)
      .replace("#include <morphcolor_vertex>", "")
      .replace("#include <morphnormal_vertex>", "")
      .replace("#include <skinbase_vertex>", "")
      .replace("#include <skinnormal_vertex>", `
        vec3 transformed = position;
        for (int slot = 0; slot < shapeCount; slot++) {
          int index = int(activeShapes[slot].x);
          float weight = activeShapes[slot].y;
          transformed += getMorph(gl_VertexID, index, 0).xyz * weight;
          objectNormal += getMorph(gl_VertexID, index, 1).xyz * weight;
          vColor += getMorph(gl_VertexID, index, 2) * weight;
        }
        #ifdef USE_SKINNING
          mat4 skin = joints[int(skinIndex.x)] * skinWeight.x + joints[int(skinIndex.y)] * skinWeight.y;
          objectNormal = mat3(skin) * objectNormal;
          transformed = (skin * vec4(transformed, 1.0)).xyz;
        #endif
      `)
      .replace("#include <begin_vertex>", "")
      .replace("#include <morphtarget_vertex>", "")
      .replace("#include <skinning_vertex>", "");
  };
}

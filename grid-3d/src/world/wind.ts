import type * as THREE from 'three'

// One wind field shared by grass, reeds and bamboo, so everything sways together.

export const windUniforms = {
  uTime: { value: 0 },
  uWind: { value: [0.9, 0.45] as [number, number] }, // direction × strength (xz)
}

export const tickWind = (t: number) => { windUniforms.uTime.value = t }

/** GLSL: smooth gusts as a function of world xz and time, roughly -1..1. */
export const WIND_GLSL = /* glsl */ `
  uniform float uTime;
  uniform vec2 uWind;
  float windNoise(vec2 p) {
    return sin(p.x * 0.35 + uTime * 1.3) * 0.5
         + sin(p.y * 0.27 + uTime * 0.9 + 1.7) * 0.35
         + sin((p.x + p.y) * 0.8 + uTime * 2.3) * 0.15;
  }
`

/**
 * Sway a standard material's vertices in world space: offset grows with height
 * above the ground squared (trunks bend from the root), plus optional leaf flutter.
 * Lighting, fog and shadow receiving keep working (only project_vertex is replaced).
 */
export function addWind(mat: THREE.Material, bend: number, flutter = 0): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniforms.uTime
    shader.uniforms.uWind = windUniforms.uWind
    shader.vertexShader = WIND_GLSL + shader.vertexShader.replace('#include <project_vertex>', /* glsl */ `
      vec4 wPos = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wPos = instanceMatrix * wPos;
      #endif
      wPos = modelMatrix * wPos;
      float wh = max(wPos.y, 0.0);
      wPos.xz += uWind * (windNoise(wPos.xz) * 0.7 + 0.3) * wh * wh * ${bend.toFixed(5)};
      wPos.xyz += vec3(sin(uTime * 6.0 + wPos.x * 3.1), sin(uTime * 5.0 + wPos.z * 2.7) * 0.5, cos(uTime * 6.5 + wPos.z * 3.3)) * ${flutter.toFixed(4)};
      vec4 mvPosition = viewMatrix * wPos;
      gl_Position = projectionMatrix * mvPosition;
    `)
  }
  mat.customProgramCacheKey = () => `wind${bend}/${flutter}`
}

/** Darkens the ground the player cannot see, by tinting the materials of the scenery. */
import * as THREE from 'three';
import type { World } from '../sim/world';

/** How bright unseen ground stays. */
const DIM = 0.45;

export class FogView {
  private data: Uint8Array;
  private texture: THREE.DataTexture;
  private patched = new WeakSet<THREE.Material>();
  private drawn = -1;

  constructor(private world: World) {
    const { width, height } = world.grid;
    this.data = new Uint8Array(width * height).fill(255);
    this.texture = new THREE.DataTexture(this.data, width, height, THREE.RedFormat);
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearFilter;
  }

  /** `scenery` may gain meshes as things are rebuilt, so it is checked every frame. */
  update(scenery: THREE.Object3D[]): void {
    for (const root of scenery) {
      root.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (Array.isArray(m)) m.forEach((each) => this.patch(each));
        else if (m) this.patch(m);
      });
    }
    const { vision, grid } = this.world;
    const version = vision.enabled ? vision.version : -2;
    if (version === this.drawn) return;
    this.drawn = version;
    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) this.data[y * grid.width + x] = vision.tile(0, { x, y }) ? 255 : 0;
    }
    this.texture.needsUpdate = true;
  }

  private patch(material: THREE.Material): void {
    if (this.patched.has(material)) return;
    this.patched.add(material);
    const { width, height } = this.world.grid;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.fogMap = { value: this.texture };
      shader.vertexShader = `varying vec2 vFogAt;\n${shader.vertexShader}`.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
  vec4 fogAt = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    fogAt = instanceMatrix * fogAt;
  #endif
  vFogAt = (modelMatrix * fogAt).xz / vec2(${width}.0, ${height}.0);`,
      );
      shader.fragmentShader = `uniform sampler2D fogMap;\nvarying vec2 vFogAt;\n${shader.fragmentShader}`.replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
  gl_FragColor.rgb *= mix(${DIM}, 1.0, texture2D(fogMap, vFogAt).r);`,
      );
    };
    material.needsUpdate = true;
  }
}

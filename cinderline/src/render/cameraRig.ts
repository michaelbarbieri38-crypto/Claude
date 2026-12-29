import * as THREE from 'three';

const PITCH = Math.atan(1 / Math.SQRT2); // true isometric
const DISTANCE = 120;

/** Orthographic isometric camera looking at a point on the ground. */
export class CameraRig {
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 500);
  readonly target = new THREE.Vector3();
  /** Half of the visible height, in tiles. */
  zoom = 14;
  private yaw = Math.PI / 4;
  private yawGoal = Math.PI / 4;
  private aspect = 1;

  constructor(private mapW: number, private mapH: number) {}

  resize(width: number, height: number): void {
    this.aspect = width / height;
    this.update(0);
  }

  rotate(quarterTurns: number): void {
    this.yawGoal += quarterTurns * (Math.PI / 2);
  }

  zoomBy(factor: number): void {
    this.zoom = Math.max(6, Math.min(42, this.zoom * factor));
    this.update(0);
  }

  /** Moves along the screen axes: right and down, in tiles on the ground. */
  pan(right: number, down: number): void {
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    // Screen-vertical movement is foreshortened by the camera pitch.
    const d = down / Math.sin(PITCH);
    this.moveTo(this.target.x + right * c + d * s, this.target.z - right * s + d * c);
  }

  moveTo(x: number, z: number): void {
    this.target.x = Math.max(0, Math.min(this.mapW, x));
    this.target.z = Math.max(0, Math.min(this.mapH, z));
    this.update(0);
  }

  update(dt: number): void {
    this.yaw += (this.yawGoal - this.yaw) * Math.min(1, dt * 12);
    const cam = this.camera;
    cam.left = -this.zoom * this.aspect;
    cam.right = this.zoom * this.aspect;
    cam.top = this.zoom;
    cam.bottom = -this.zoom;
    cam.position.set(
      this.target.x + Math.sin(this.yaw) * Math.cos(PITCH) * DISTANCE,
      this.target.y + Math.sin(PITCH) * DISTANCE,
      this.target.z + Math.cos(this.yaw) * Math.cos(PITCH) * DISTANCE,
    );
    cam.lookAt(this.target);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }
}

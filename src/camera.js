import { MOUSE } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// Keep camera controls consistent on the stage and in the studio. Touch
// can still orbit from empty space and pinch to zoom.
export function cameraControls(camera, surface) {
  const controls = new OrbitControls(camera, surface);
  controls.mouseButtons.LEFT = null;
  controls.mouseButtons.RIGHT = MOUSE.ROTATE;
  surface.addEventListener('contextmenu', e => e.preventDefault());
  return controls;
}

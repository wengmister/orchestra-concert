// Builds the instruments out of their MuJoCo models and lights them.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attachMeshes, quaternion, vector } from './geometry.js';

export class Instrument {
  constructor(description) {
    this.description = description;
    const { bodies, joints } = description;
    this.root = new THREE.Group();
    this.moving = bodies.parent.map(() => []);
    joints.body.forEach((body, j) => this.moving[body].push(j));
    const anchor = (body) => (body && !this.moving[body].length ? anchor(bodies.parent[body]) : body);
    this.groups = bodies.parent.map((parent, body) => {
      const group = new THREE.Group();
      group.position.copy(vector(bodies.pos, body));
      group.quaternion.copy(quaternion(bodies.quat, body));
      return group;
    });
    this.groups.forEach((group, body) => (body ? this.groups[bodies.parent[body]] : this.root).add(group));
    this.root.updateMatrixWorld(true);
    this.meshes = attachMeshes(description, this.groups, anchor);
    for (const mesh of this.meshes) {
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.instrument = this;
    }
  }
  body(name) { return this.description.bodies.names.indexOf(name); }
  glow(body, color, amount) {
    for (const mesh of this.meshes) {
      if (mesh.userData.body !== body) continue;
      mesh.material.emissive.copy(color);
      mesh.material.emissiveIntensity = amount;
    }
  }
  pose(positions) {
    const { bodies, joints } = this.description;
    const axis = new THREE.Vector3(), point = new THREE.Vector3(), turn = new THREE.Quaternion();
    this.moving.forEach((list, body) => {
      if (!list.length) return;
      const group = this.groups[body];
      group.position.copy(vector(bodies.pos, body));
      group.quaternion.copy(quaternion(bodies.quat, body));
      for (const j of list) {
        const q = positions[joints.address[j]];
        axis.copy(vector(joints.axis, j));
        if (joints.type[j] === 2) group.position.add(axis.applyQuaternion(group.quaternion).multiplyScalar(q));
        else {
          const anchor = point.copy(vector(joints.pos, j)).applyQuaternion(group.quaternion).add(group.position).clone();
          turn.setFromAxisAngle(axis, q);
          group.quaternion.multiply(turn);
          group.position.copy(anchor).sub(vector(joints.pos, j).applyQuaternion(group.quaternion));
        }
      }
    });
  }
}

// An empty concert chair, or a bench for the piano.
export function createSeat(bench) {
  const parts = [], box = (w, h, d, x, y, z, tilt = 0) => parts.push(new THREE.BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z));
  const [width, depth] = bench ? [.76, .34] : [.42, .4];
  box(width, .055, depth, 0, .455, 0);
  for (const x of [-1, 1]) for (const z of [-1, 1]) box(.026, .43, .026, x * (width / 2 - .025), .215, z * (depth / 2 - .025));
  if (!bench) {
    for (const x of [-1, 1]) box(.024, .42, .024, x * .185, .66, -.215, -.12);
    box(.4, .2, .022, 0, .78, -.232, -.12);
  }
  const seat = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ color: '#1b1412', roughness: .55, envMapIntensity: .9 }));
  seat.castShadow = seat.receiveShadow = true;
  return seat;
}

export function createStage(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#120c0a');
  scene.fog = new THREE.Fog('#120c0a', 6.5, 15);
  const studio = new THREE.PMREMGenerator(renderer);
  scene.environment = studio.fromScene(new RoomEnvironment(), .04).texture;
  scene.environmentIntensity = .4;

  const spot = (color, power, from, to, angle, shadow) => {
    const light = new THREE.SpotLight(color, power, 0, angle, .7, 1.6);
    light.position.set(...from);
    light.target.position.set(...to);
    if (shadow) {
      light.castShadow = true;
      light.shadow.mapSize.set(2048, 2048);
      light.shadow.bias = -.0005;
      light.shadow.radius = 5;
      light.shadow.blurSamples = 14;
      light.shadow.camera.near = 1.5;
      light.shadow.camera.far = 9;
    }
    scene.add(light, light.target);
    return light;
  };
  spot('#ffe6c8', 66, [-1.9, 5, 3.4], [-.15, .5, .1], .6, true);
  spot('#ffd2a1', 8, [3.6, 2.4, 2.8], [1.05, .7, 1], .42);
  spot('#ffe0b8', 7, [-1.6, 1.9, 4.2], [.2, 1, 1], .3);
  // Cool light from behind draws the outlines. It skips the floor.
  for (const x of [-2.6, 2.8]) {
    const rim = new THREE.DirectionalLight('#a9bdf0', .62);
    rim.position.set(x, 2.4, -4);
    scene.add(rim);
  }

  const floor = new THREE.Mesh(new THREE.CircleGeometry(9, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#3b1f10', roughness: .8, metalness: 0, envMapIntensity: .4 }));
  floor.receiveShadow = true;
  scene.add(floor);
  const camera = new THREE.PerspectiveCamera(32, 1, .05, 30);
  return { renderer, scene, camera };
}

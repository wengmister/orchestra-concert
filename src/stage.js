// Builds the instruments out of their MuJoCo models and lights them.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

const FINISH = {
  metal: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: .24, envMapIntensity: 2.2 }),
  lacquer: new THREE.MeshPhysicalMaterial({ vertexColors: true, color: '#5a5557', roughness: .4, clearcoat: 1, clearcoatRoughness: .07, envMapIntensity: 1.5 }),
  varnish: new THREE.MeshPhysicalMaterial({ vertexColors: true, color: '#7a5a4a', roughness: .5, clearcoat: .45, clearcoatRoughness: .3, envMapIntensity: 1.2 }),
  satin: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .52 }),
};

function finish(r, g, b) {
  const high = Math.max(r, g, b), low = Math.min(r, g, b);
  if (high < .2) return 'lacquer';
  if (high - low < .13 && high > .55 && high < .86) return 'metal'; // Silver.
  if (r > .7 && g > .4 && g < .82 && b < .4) return 'metal'; // Brass and gold.
  if (r > .35 && g < .32) return 'varnish'; // Maple.
  return 'satin';
}

const quaternion = (array, i) => new THREE.Quaternion(array[4 * i + 1], array[4 * i + 2], array[4 * i + 3], array[4 * i]);
const vector = (array, i) => new THREE.Vector3(array[3 * i], array[3 * i + 1], array[3 * i + 2]);

function shape({ geoms, meshes }, i) {
  const [a, b, c] = vector(geoms.size, i).toArray();
  const upright = (geometry) => geometry.rotateX(Math.PI / 2);
  switch (geoms.type[i]) {
    case 2: return new THREE.SphereGeometry(a, 20, 14);
    case 3: return upright(new THREE.CapsuleGeometry(a, 2 * b, 4, a > .004 ? 14 : 8));
    case 4: return new THREE.SphereGeometry(1, 28, 18).scale(a, b, c);
    case 5: return upright(new THREE.CylinderGeometry(a, a, 2 * b, a > .004 ? 24 : 10));
    case 6: return new THREE.BoxGeometry(2 * a, 2 * b, 2 * c);
    case 7: {
      const m = geoms.mesh[i], geometry = new THREE.BufferGeometry();
      const from = 3 * meshes.vertexStart[m], start = 3 * meshes.faceStart[m];
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(meshes.vertex.slice(from, from + 3 * meshes.vertexCount[m])), 3));
      geometry.setIndex(Array.from(meshes.face.slice(start, start + 3 * meshes.faceCount[m])));
      return toCreasedNormals(geometry, .7);
    }
    default: return null;
  }
}

export class Instrument {
  constructor(description) {
    this.description = description;
    const { bodies, joints, geoms } = description;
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
    // One mesh per moving body and finish keeps the number of draw calls low.
    const parts = new Map();
    geoms.type.forEach((_, i) => {
      const [r, g, b, alpha] = geoms.rgba.slice(4 * i, 4 * i + 4);
      if (geoms.group[i] > 2 || alpha < .05) return;
      let geometry = shape(description, i);
      if (!geometry) return;
      if (geometry.index) geometry = geometry.toNonIndexed();
      for (const name of Object.keys(geometry.attributes)) if (name !== 'position' && name !== 'normal') geometry.deleteAttribute(name);
      const body = geoms.body[i], target = anchor(body);
      const place = new THREE.Matrix4().compose(vector(geoms.pos, i), quaternion(geoms.quat, i), new THREE.Vector3(1, 1, 1));
      const relative = this.groups[target].matrixWorld.clone().invert().multiply(this.groups[body].matrixWorld).multiply(place);
      geometry.applyMatrix4(relative);
      const color = new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
      const count = geometry.attributes.position.count, colors = new Float32Array(3 * count);
      for (let k = 0; k < count; k++) color.toArray(colors, 3 * k);
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const key = `${target} ${finish(r, g, b)}`;
      if (!parts.has(key)) parts.set(key, []);
      parts.get(key).push(geometry);
    });
    this.meshes = [];
    for (const [key, list] of parts) {
      const [body, kind] = key.split(' ');
      const mesh = new THREE.Mesh(mergeGeometries(list), FINISH[kind].clone());
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData = { instrument: this, body: +body };
      this.groups[body].add(mesh);
      this.meshes.push(mesh);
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

// Build Three.js meshes for the concert and the single-instrument viewer.
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

export const FINISH = {
  wood: new THREE.MeshPhysicalMaterial({ vertexColors: true, color: '#c49072', roughness: .53, clearcoat: .2, clearcoatRoughness: .38, envMapIntensity: .78 }),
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

export const quaternion = (array, i) => new THREE.Quaternion(array[4 * i + 1], array[4 * i + 2], array[4 * i + 3], array[4 * i]);
export const vector = (array, i) => new THREE.Vector3(array[3 * i], array[3 * i + 1], array[3 * i + 2]);

function primitive(type, a, b, c) {
  const upright = (geometry) => geometry.rotateX(Math.PI / 2);
  switch (type) {
    case 2: return new THREE.SphereGeometry(a, 20, 14);
    case 3: return upright(new THREE.CapsuleGeometry(a, 2 * b, 4, a > .004 ? 14 : 8));
    case 4: return new THREE.SphereGeometry(1, 28, 18).scale(a, b, c);
    case 5: return upright(new THREE.CylinderGeometry(a, a, 2 * b, a > .004 ? 24 : 10));
    case 6: return new THREE.BoxGeometry(2 * a, 2 * b, 2 * c);
    default: return null;
  }
}

function shape({ geoms, meshes }, i) {
  if (geoms.type[i] !== 7) return primitive(geoms.type[i], ...geoms.size.slice(3 * i, 3 * i + 3));
  const m = geoms.mesh[i], geometry = new THREE.BufferGeometry();
  const from = 3 * meshes.vertexStart[m], start = 3 * meshes.faceStart[m];
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(meshes.vertex.slice(from, from + 3 * meshes.vertexCount[m])), 3));
  geometry.setIndex(Array.from(meshes.face.slice(start, start + 3 * meshes.faceCount[m])));
  return toCreasedNormals(geometry, .7);
}

export function attachMeshes(description, groups, anchor = body => body, finishes = FINISH) {
  const { geoms, visual } = description;
  const parts = new Map();
  // Group by moving body and finish. The draw calls, picking and highlights
  // follow the same MuJoCo poses for both kinds of drawing.
  function add(geometry, body, [r, g, b], place, kind = finish(r, g, b)) {
    const target = anchor(body);
    if (geometry.index) geometry = geometry.toNonIndexed();
    for (const name of Object.keys(geometry.attributes)) if (name !== 'position' && name !== 'normal') geometry.deleteAttribute(name);
    if (body !== target) place.premultiply(groups[target].matrixWorld.clone().invert().multiply(groups[body].matrixWorld));
    geometry.applyMatrix4(place);
    const color = new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
    const count = geometry.attributes.position.count, colors = new Float32Array(3 * count);
    for (let k = 0; k < count; k++) color.toArray(colors, 3 * k);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const key = `${target} ${kind}`;
    if (!parts.has(key)) parts.set(key, []);
    parts.get(key).push(geometry);
  }

  const replaced = new Set();
  if (visual) {
    const names = description.bodies.names ?? description.bodies;
    for (const [label, drawings] of Object.entries(visual.bodies)) {
      const body = names.indexOf(label);
      if (body < 0) throw new Error('Unmatched visual body: ' + label);
      replaced.add(body);
      for (const part of drawings) {
        const place = new THREE.Matrix4();
        let geometry;
        if (part.mesh) {
          const { position, normal, index } = visual.meshes[part.mesh];
          geometry = new THREE.BufferGeometry();
          geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
          geometry.setIndex(index);
          if (normal) geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
          else geometry = toCreasedNormals(geometry, .7);
        } else {
          geometry = primitive(part.type, ...part.size);
          place.compose(vector(part.pos, 0), quaternion(part.quat, 0), new THREE.Vector3(1, 1, 1));
        }
        add(geometry, body, part.rgb, place, part.finish);
      }
    }
  }
  geoms.type.forEach((_, i) => {
    const rgba = geoms.rgba.slice(4 * i, 4 * i + 4), body = geoms.body[i];
    if (geoms.group[i] > 2 || rgba[3] < .05) return;
    if (replaced.has(body) && !description.keepGeoms?.includes(i)) return;
    const geometry = shape(description, i);
    if (!geometry) return;
    const place = new THREE.Matrix4().compose(vector(geoms.pos, i), quaternion(geoms.quat, i), new THREE.Vector3(1, 1, 1));
    add(geometry, body, rgba, place);
  });
  const meshes = [];
  for (const [key, list] of parts) {
    const [body, kind] = key.split(' ');
    const mesh = new THREE.Mesh(mergeGeometries(list), finishes[kind].clone());
    mesh.userData.body = +body;
    groups[body].add(mesh);
    meshes.push(mesh);
  }
  return meshes;
}

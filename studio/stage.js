// Every transform comes directly from the current MuJoCo body pose.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { attachMeshes, FINISH } from '../src/geometry.js';
import { START_DRAW, MAX_DRAW } from './player.js';
import { StringTargets, bowMotion } from './strings.js';
import { cameraControls } from '../src/camera.js';

// Reduce glare in the brighter, close-up studio lighting.
const studioFinishes = {
  ...FINISH,
  lacquer: new THREE.MeshPhysicalMaterial({ vertexColors: true, color: '#5a5557', roughness: .34, clearcoat: .45, clearcoatRoughness: .15, envMapIntensity: .75 }),
  varnish: new THREE.MeshPhysicalMaterial({ vertexColors: true, color: '#ba8971', roughness: .62, clearcoat: .18, clearcoatRoughness: .42, envMapIntensity: .85 }),
};

function buildMeshes(description) {
  const groups = description.bodies.map(() => new THREE.Group());
  for (const mesh of attachMeshes(description, groups, undefined, studioFinishes)) {
    mesh.userData.body = description.bodies[mesh.userData.body];
  }
  return groups;
}

function actionIndex(t, name) {
  if (t.family === 'bowed') return Number(/^string(\d)/.exec(name)?.[1]);
  if (t.family === 'harp' || t.family === 'keyboard') {
    return t.notes.indexOf(Number(/^(?:key|hammer|string)(\d+)$/.exec(name)?.[1]));
  }
  if (t.family === 'percussion' && name === 'head') return 0;
  return Number(/^(?:piston|paddle|lever|plug|bar)(\d+)$/.exec(name)?.[1]);
}

export class Stage {
  constructor(canvas, handlers) {
    this.canvas = canvas;
    this.handlers = handlers;
    const renderer = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    const scene = this.scene = new THREE.Scene();
    const studio = new THREE.PMREMGenerator(renderer);
    scene.environment = studio.fromScene(new RoomEnvironment(), .035).texture;
    scene.environmentIntensity = .59;
    studio.dispose();
    for (const [x, y, z, power, color] of [[-2,-2,4,2.2,0xffe0bd], [2,3,1,1.65,0xffe6cd], [1,-2,-1,1,0xc5dbff]]) {
      const light = new THREE.DirectionalLight(color, power);
      light.position.set(x, y, z);
      scene.add(light);
    }
    this.camera = new THREE.PerspectiveCamera(32, 1, .001, 50);
    this.camera.up.set(0, 0, 1);
    this.orbit = cameraControls(this.camera, canvas.parentElement);
    this.orbit.addEventListener('start', () => {
      this.rotating = true;
      this.hover(null);
    });
    this.orbit.addEventListener('end', () => { this.rotating = false; });
    this.orbit.addEventListener('change', () => this.draw());
    this.bind();
    new ResizeObserver(() => this.fit()).observe(canvas);
  }
  clear() {
    this.release(true);
    this.hovered = this.targets = this.bow = null;
    this.canvas.style.cursor = '';
    if (!this.groups) return;
    for (const group of this.groups) {
      group.traverse(child => {
        child.geometry?.dispose();
        child.material?.dispose();
      });
      this.scene.remove(group);
    }
    this.groups = null;
    this.renderer.clear();
  }
  load(t, description, pose) {
    this.clear();
    this.t = t;
    const { bodies, harp, buttons } = description;
    this.groups = buildMeshes(description);
    this.scene.add(...this.groups);
    this.indices = bodies.map(name => actionIndex(t, name));
    if (description.bow) {
      this.bow = {
        group: this.groups[bodies.indexOf(t.name + '_bow')],
        ends: description.bow.map(p => new THREE.Vector3(...p)),
      };
    }
    if (description.bow || harp) this.targets = new StringTargets(this.handlers.layer, t, description, this.groups);
    this.buttons = buttons.map((point, i) => ({
      point: new THREE.Vector3(...point), group: this.groups[this.indices.indexOf(i)],
    }));
    // Harp strings are MuJoCo spatial tendons. Join their two fixed sites
    // to the moving pluck point every frame.
    this.courses = harp && harp.map((ends, i) => {
      const group = this.groups[this.indices.indexOf(i)];
      const lines = ends.map(end => {
        const material = new THREE.MeshStandardMaterial({ color: [0xc53430,0xc18b52,0xdac39e,0x446dcb,0xdac39e,0xe6dcca,0xdac39e][i%7] });
        const line = new THREE.Mesh(new THREE.CylinderGeometry(.00135, .00135, 1, 6), material);
        line.userData.body = 'string' + t.notes[i];
        group.add(line);
        return { line, end: new THREE.Vector3(...end) };
      });
      return { group, lines };
    });
    // Apply transforms before fitting. Projecting labels from the default
    // camera at the origin can produce non-finite screen coordinates.
    this.setPose(pose, false);
    this.rest = this.groups.map(g => g.matrixWorld.clone());
    this.fit();
  }
  setPose(state, draw = true) {
    this.state = state;
    const { pos, quat, active, slide } = state;
    this.slide = slide;
    this.groups.forEach((group, i) => {
      group.position.fromArray(pos, 3*i);
      group.quaternion.set(quat[4*i+1], quat[4*i+2], quat[4*i+3], quat[4*i]);
      const lit = active?.includes(this.indices[i]) || (group === this.bow?.group && this.grip?.bow);
      for (const mesh of group.children) mesh.material.emissive.setHex(lit ? 0x9c440d : 0);
    });
    if (this.courses) {
      for (const { group, lines } of this.courses) for (const { end, line } of lines) {
        const span = end.clone().add(this.groups[1].position).sub(group.position);
        line.position.copy(span).multiplyScalar(.5);
        line.scale.y = span.length();
        line.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0), span.normalize());
      }
    }
    this.scene.updateMatrixWorld();
    if (draw) this.draw();
  }
  fit() {
    const { camera, canvas, groups, orbit } = this;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!groups || !width || !height) return;
    this.renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // A longer lens keeps both tips of the bow close to the same scale.
    camera.fov = this.bow ? 17 : 32;
    const view = this.bow ? [125, -39] : this.courses ? [88, -6] : this.t.view;
    const [az, el] = view.map(THREE.MathUtils.degToRad);
    const normal = new THREE.Vector3(-Math.cos(az)*Math.cos(el), -Math.sin(az)*Math.cos(el), -Math.sin(el));
    camera.position.copy(normal);
    camera.lookAt(0, 0, 0);
    const inv = camera.quaternion.clone().invert();
    const point = new THREE.Vector3();
    // Fit the four sides of the perspective frustum to the instrument.
    // A deep piano case or an off-centre bell needs different margins on each side.
    const ry = Math.tan(camera.fov * Math.PI / 360) * (this.bow ? .98 : .86);
    const rx = ry * camera.aspect;
    // Reserve the title area above the scroll of the two larger strings.
    const headroom = this.t.name === 'double_bass' ? .60 : this.t.name === 'cello' ? .76 : 1;
    let left = -Infinity, right = -Infinity, top = -Infinity, bottom = -Infinity;
    let zmin = Infinity, zmax = -Infinity;
    groups.forEach((group, i) => {
      for (const mesh of group.children) {
        const matrix = this.rest[i].clone().multiply(mesh.matrix);
        // Include both ends of travel so the moving bow and handslide fit.
        const poses = [matrix];
        if (group === this.bow?.group) {
          poses.length = 0;
          for (const draw of [-MAX_DRAW, MAX_DRAW]) {
            poses.push(matrix.clone().multiply(new THREE.Matrix4().makeTranslation(0, draw - START_DRAW, 0)));
          }
        } else if (mesh.userData.body === 'handslide') {
          poses.push(new THREE.Matrix4().makeTranslation(this.t.slide, 0, 0).multiply(matrix));
        }
        const attr = mesh.geometry.attributes.position;
        for (const pose of poses) for (let k = 0; k < attr.count; k++) {
          const {x, y, z} = point.fromBufferAttribute(attr, k).applyMatrix4(pose).applyQuaternion(inv);
          left = Math.max(left, z - x/rx);
          right = Math.max(right, z + x/rx);
          top = Math.max(top, z + y/(ry * headroom));
          bottom = Math.max(bottom, z - y/ry);
          zmin = Math.min(zmin, z);
          zmax = Math.max(zmax, z);
        }
      }
    });
    const mid = (zmin + zmax) / 2;
    const center = new THREE.Vector3((right-left)*rx/2, (top-bottom)*ry/2, mid).applyQuaternion(camera.quaternion);
    this.distance = Math.max(left+right, top+bottom) / 2 - mid;
    orbit.target.copy(center);
    camera.position.copy(center).addScaledVector(normal, this.distance);
    camera.updateProjectionMatrix();
    orbit.minDistance = this.distance * .18;
    orbit.maxDistance = this.distance * 3;
    orbit.update();
    this.draw();
  }
  draw() {
    if (!this.groups) return;
    this.renderer.render(this.scene, this.camera);
    const { clientWidth: w, clientHeight: h } = this.canvas;
    this.renderTargets();
    this.handlers.mark(this.buttons.map(({ point, group }) => {
      const { x, y } = point.clone().applyMatrix4(group.matrixWorld).project(this.camera);
      return [(x+1)*w/2, (1-y)*h/2];
    }), w, h);
  }
  project(point) {
    const { x, y } = point.project(this.camera);
    return new THREE.Vector2((x+1)*this.canvas.clientWidth/2, (1-y)*this.canvas.clientHeight/2);
  }
  renderTargets() {
    this.targets?.update(p => this.project(p), this.bow, this.canvas.clientWidth, this.canvas.clientHeight,
      this.grip || this.hovered, this.state.active);
    this.handlers.hint(this.grip || this.hovered, this.state);
  }
  hover(target) {
    if (this.hovered?.kind === target?.kind && this.hovered?.index === target?.index) return;
    this.hovered = target;
    this.canvas.style.cursor = target ? ({ move: 'grab', tilt: 'ns-resize', lift: 'ns-resize', pluck: 'pointer' }[target.kind] || 'pointer') : '';
    this.renderTargets();
  }
  stringHit(e) {
    if (!this.targets || e.shiftKey) return;
    const rect = this.canvas.getBoundingClientRect();
    return this.targets.hit(new THREE.Vector2(e.clientX - rect.left, e.clientY - rect.top), e.pointerType === 'touch');
  }
  pick(event) {
    const rect = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera({ x: 2 * (event.clientX - rect.left) / rect.width - 1,
      y: 1 - 2 * (event.clientY - rect.top) / rect.height }, this.camera);
    return ray.intersectObjects(this.groups, true)[0];
  }
  release(cancel = false) {
    const g = this.grip;
    if (!g) return;
    this.grip = null;
    if (g.kind === 'pluck') this.handlers.send({ pick: { index: g.index, release: true, cancel } });
    else if (g.bow) {
      this.handlers.send({ bowHand: null });
      if (!cancel && g.hand) this.handlers.keep(g.hand, g.bow.targets);
    } else if (g.axis) this.handlers.send({ slidePull: null });
    else if (g.index >= 0) this.handlers.play(g.index, false);
    else this.handlers.send({ drag: null });
    this.hovered = null;
    this.canvas.style.cursor = '';
    this.orbit.enabled = true;
    if (this.canvas.hasPointerCapture(g.id)) this.canvas.releasePointerCapture(g.id);
    this.renderTargets();
  }
  bind() {
    const el = this.canvas;
    el.addEventListener('pointerdown', e => {
      if (!this.groups || this.grip || this.rotating || e.button !== 0) return;
      let target = this.stringHit(e);
      const hit = target ? null : this.pick(e);
      if (!hit && !target) return; // An empty left click has no action.
      const body = hit?.object.userData.body;
      if (!target && !e.shiftKey && this.bow && hit.object.parent === this.bow.group) {
        const local = this.bow.group.worldToLocal(hit.point.clone());
        const [a,b] = this.bow.ends;
        target = this.targets.bowHit((local.y - a.y) / (b.y - a.y));
      }
      const index = e.shiftKey || target ? -1 : actionIndex(this.t, body);
      if (index >= 0 && this.targets) target = { kind: 'pluck', index, fraction: .65 };
      e.stopPropagation();
      el.setPointerCapture(e.pointerId);
      this.orbit.enabled = false;
      const g = this.grip = { id: e.pointerId, index, x: e.clientX, y: e.clientY, ...target };
      if (target) {
        this.handlers.listen();
        Object.assign(g, this.targets.grab(target, this.bow, this.state, p => this.project(p)));
        if (g.kind === 'pluck') {
          g.pull = g.initial;
          this.handlers.send({ pick: { index: g.index, fraction: g.fraction, pull: g.pull } });
        } else {
          el.style.cursor = 'grabbing';
          if (g.kind === 'move') this.handlers.send({ bowHand: { draw: g.bow.draw, bridge: g.bow.bridge } });
        }
        this.renderTargets();
      } else if (!e.shiftKey && (body === 'handslide' || body === 'third_slide')) {
        // Project the full joint travel onto the view, independent of zoom.
        const direction = body === 'handslide' ? 1 : -1;
        const start = hit.point.clone();
        start.x -= direction * this.slide;
        const end = start.clone();
        end.x += direction * this.t.slide;
        g.axis = this.project(end).sub(this.project(start));
        g.start = this.slide;
      } else if (index >= 0) this.handlers.play(index, true);
    }, true);
    el.addEventListener('pointermove', e => {
      const g = this.grip;
      if (!g) {
        if (this.targets && !e.buttons) this.hover(this.stringHit(e));
        return;
      }
      if (g.id !== e.pointerId) return;
      if (g.kind === 'pluck') {
        const pixels = new THREE.Vector2(e.clientX - g.x, e.clientY - g.y).dot(g.normal);
        const limit = this.bow ? .004 : .006;
        g.pull = Math.sign(pixels || 1) * Math.min(limit, g.initial + Math.abs(pixels) * .000065);
        this.handlers.send({ pick: { index: g.index, fraction: g.fraction, pull: g.pull } });
        return;
      }
      if (g.index >= 0) return;
      if (g.bow) {
        g.hand = bowMotion(g, new THREE.Vector2(e.clientX - g.x, e.clientY - g.y));
        this.handlers.send({ bowHand: g.hand });
        return;
      }
      if (g.axis) {
        const delta = new THREE.Vector2(e.clientX - g.x, e.clientY - g.y);
        const fraction = delta.dot(g.axis) / Math.max(1, g.axis.lengthSq());
        this.handlers.send({ slidePull: THREE.MathUtils.clamp(g.start + fraction * this.t.slide, 0, this.t.slide) });
        return;
      }
      const scale = 2 * Math.tan(this.camera.fov * Math.PI / 360) *
        this.camera.position.distanceTo(this.orbit.target) / el.clientHeight;
      const delta = new THREE.Vector3(e.clientX - g.x, g.y - e.clientY, 0);
      delta.multiplyScalar(scale).clampLength(0, .12).applyQuaternion(this.camera.quaternion);
      this.handlers.send({ drag: delta.toArray() });
    });
    el.addEventListener('wheel', e => {
      const g = this.grip;
      if (g?.kind !== 'move') return;
      e.preventDefault();
      e.stopPropagation();
      const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1);
      g.lift = THREE.MathUtils.clamp((g.lift || 0) - pixels * .0001, -.045, .09);
      g.hand = { draw: g.bow.draw, bridge: g.bow.bridge, ...g.hand, lift: g.lift };
      this.handlers.send({ bowHand: g.hand });
    }, { passive: false });
    el.addEventListener('pointerleave', () => { if (!this.grip) this.hover(null); });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      el.addEventListener(type, e => { if (e.pointerId === this.grip?.id) this.release(type !== 'pointerup'); });
    }
  }
}

// Targets are projected from the moving MuJoCo sites. The same hit test
// drives hover and pointer-down, including on strings narrower than a pixel.
import { Vector2, Vector3, MathUtils } from 'three';
import { note } from './controls.js';
import { MIN_BRIDGE, MAX_BRIDGE } from './player.js';

const { clamp } = MathUtils;
const handles = [['move', 'Move', .06], ['lift', 'Lift', .48], ['tilt', 'Tilt', .96]];

function nearest(point, a, b) {
  const span = b.clone().sub(a);
  const fraction = clamp(point.clone().sub(a).dot(span) / (span.lengthSq() || 1), 0, 1);
  return { fraction, distance: point.distanceTo(a.clone().addScaledVector(span, fraction)) };
}

export function bowMotion(grip, delta) {
  const { kind, bow } = grip;
  if (kind === 'lift') return { lift: clamp(-delta.y * .00065, -.045, .09) };
  if (kind === 'tilt') {
    // Raising the tip (the negative end of the local Y axis) rolls the
    // hair toward the treble string. Allow continuous angles in between.
    return { angle: clamp(bow.angle + delta.y * .006, Math.min(...bow.targets), Math.max(...bow.targets)) };
  }
  // Resolve the drag into two independent movements in the plane of the
  // hair. Regularize the inverse when looking edge-on along that plane.
  const { along, across, scale, extent } = grip;
  const xx = along.lengthSq() + 25 ** 2, yy = across.lengthSq() + 25 ** 2, xy = along.dot(across);
  const det = xx * yy - xy * xy;
  const dx = (yy * delta.dot(along) - xy * delta.dot(across)) / det;
  const dy = (xx * delta.dot(across) - xy * delta.dot(along)) / det;
  return {
    draw: clamp(bow.draw + dy, -extent, extent),
    bridge: clamp(bow.bridge - 100 * dx / scale, MIN_BRIDGE, MAX_BRIDGE),
    lift: grip.lift || 0,
  };
}

function label(text, width) {
  return '<g class="handle"><path/><g><rect x="' + -width/2 + '" y="-11" width="' + width +
    '" height="22" rx="7"/><text y="4">' + text + '</text></g></g>';
}

function place(row, point, anchor, active) {
  row.children[0].setAttribute('d', `M${point.x} ${point.y}L${anchor.x} ${anchor.y}`);
  row.children[1].setAttribute('transform', `translate(${anchor.x} ${anchor.y})`);
  row.classList.toggle('hot', active);
}

export class StringTargets {
  constructor(layer, t, description, groups) {
    this.layer = layer;
    this.notes = t.notes;
    this.scale = t.scaleM;
    this.root = groups[1];
    this.courses = (description.strings || description.harp).map((ends, i) => ({
      ends: ends.map(p => new Vector3(...p)), index: i, kind: 'pluck',
      group: groups[description.bodies.indexOf('string' + (description.strings ? i + '_stopped' : t.notes[i]))],
    }));
    this.handles = description.bow ? handles.map(([kind, text, at]) => ({ kind, text, at })) : [];
    layer.innerHTML = '<path class="pluck-line"/>' + (description.bow
      ? t.notes.map(n => label(note(n), 36)).join('') + this.handles.map(h => label(h.text, 46)).join('') : label('', 42));
  }
  update(project, bow, width, height, target, active) {
    const rows = this.layer.children;
    for (const c of this.courses) {
      const [a, b] = c.ends.map(p => project(p.clone().add(this.root.position)));
      c.a = a;
      c.b = b;
      c.mid = bow ? a.clone().lerp(b, .56) : project(c.group.position.clone());
    }
    if (bow) {
      [this.a, this.b] = bow.ends.map(p => project(p.clone().applyMatrix4(bow.group.matrixWorld)));
      const first = this.courses[0], last = this.courses.at(-1);
      const side = first.a.x <= first.b.x ? -1 : 1;
      const x = clamp(first.a.x + side * 75, 24, width - 24);
      const y = clamp(first.a.y, 78, height - 63);
      for (const c of this.courses) {
        const row = first.mid.y < last.mid.y ? c.index : 3 - c.index;
        c.anchor = new Vector2(x, y + (row - 1.5) * 28);
        const picked = target?.kind === 'pluck' && target.index === c.index;
        place(rows[1 + c.index], c.mid, c.anchor, picked || active.includes(c.index));
      }
      const occupied = this.courses.map(c => c.anchor);
      this.handles.forEach((h, i) => {
        const point = this.a.clone().lerp(this.b, h.at);
        // Lift the labels off the stick so the contact stays visible.
        const dx = side * (i === 2 ? 30 : -40);
        const dy = i === 1 ? 34 : -24;
        for (const [x, y] of [[dx,dy], [dx,-dy], [-dx,dy], [-dx,-dy], [dx*2.6,dy], [-dx*2.6,dy], [dx*4,dy]]) {
          h.anchor = new Vector2(clamp(point.x + x, 26, width - 26), clamp(point.y + y, 14, height - 14));
          if (nearest(h.anchor, this.a, this.b).distance < 24) continue;
          if (!occupied.some(a => Math.abs(a.x - h.anchor.x) < 51 && Math.abs(a.y - h.anchor.y) < 28)) break;
        }
        occupied.push(h.anchor);
        place(rows[5 + i], point, h.anchor, target?.kind === h.kind);
      });
    }
    const c = target?.kind === 'pluck' && this.courses[target.index];
    rows[0].setAttribute('d', c ? `M${c.a.x} ${c.a.y}L${c.mid.x} ${c.mid.y}L${c.b.x} ${c.b.y}` : '');
    if (!bow) {
      rows[1].style.display = c ? '' : 'none';
      if (c) {
        rows[1].querySelector('text').textContent = note(this.notes[c.index]);
        place(rows[1], c.mid, new Vector2(clamp(c.mid.x + 55, 24, width-24), clamp(c.mid.y-32, 14, height-14)), true);
      }
    }
  }
  hit(point, touch) {
    const bow = this.handles.length > 0;
    if (bow) {
      if (!this.layer.hasAttribute('hidden')) {
        for (const h of [...this.handles, ...this.courses]) {
          if (Math.abs(point.x - h.anchor.x) < (h.kind === 'pluck' ? 20 : 26) && Math.abs(point.y - h.anchor.y) < 14)
            return { kind: h.kind, index: h.index, fraction: h.at ?? .65 };
        }
      }
      const { fraction, distance } = nearest(point, this.a, this.b);
      if (distance < (touch ? 20 : 13)) return this.bowHit(fraction);
    }
    let result, best = touch ? 14 : 8;
    for (const c of this.courses) {
      const { fraction, distance } = nearest(point, c.a, c.b);
      if (distance >= best) continue;
      best = distance;
      result = { kind: 'pluck', index: c.index, fraction };
    }
    return result;
  }
  bowHit(fraction) {
    return { kind: fraction > .88 ? 'tilt' : 'move', fraction };
  }
  grab(target, bow, state, project) {
    if (target.kind === 'pluck') {
      const c = this.courses[target.index];
      const span = c.b.clone().sub(c.a).normalize();
      return { normal: new Vector2(-span.y, span.x), initial: (state.pull ?? 1.4) * .001 };
    }
    const [a, b] = bow.ends;
    const p = a.clone().lerp(b, target.fraction).applyMatrix4(bow.group.matrixWorld);
    const origin = project(p.clone());
    const axis = v => project(p.clone().addScaledVector(v, .01)).sub(origin).multiplyScalar(100);
    return {
      bow: state.bow, scale: this.scale, extent: a.distanceTo(b) / 2 - .035,
      along: axis(new Vector3(1, 0, 0)),
      across: axis(new Vector3(0, 1, 0).applyQuaternion(bow.group.quaternion)),
    };
  }
}

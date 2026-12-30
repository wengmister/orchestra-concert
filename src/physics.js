// Worker that simulates the four instruments a little ahead of the sound.
import load from '../vendor/mujoco/mujoco.js';
import { CelloPlayer, DT, HornPlayer, OboePlayer, PianoPlayer } from './players.js';
import { perform } from './expression.js';

const AHEAD = 30; // Frames kept ready for the audio thread, 60 ms.
const players = {};
const performances = { plain: perform(false), expressive: perform(true) };
let music = performances.expressive;
let sound = null, playing = false, index = 0, busy = 0, since = performance.now(), done = false;

function describe({ model, mj }) {
  const copy = (name) => Array.from(model[name]);
  const names = (type, count) => Array.from({ length: count }, (_, i) => mj.mj_id2name(model, type, i) ?? '');
  return {
    bodies: { parent: copy('body_parentid'), pos: copy('body_pos'), quat: copy('body_quat'), names: names(1, model.nbody) },
    joints: { body: copy('jnt_bodyid'), type: Array.from(model.jnt_type), pos: copy('jnt_pos'), axis: copy('jnt_axis'), address: copy('jnt_qposadr') },
    geoms: { type: Array.from(model.geom_type), size: copy('geom_size'), pos: copy('geom_pos'), quat: copy('geom_quat'), rgba: copy('geom_rgba'),
      body: copy('geom_bodyid'), mesh: copy('geom_dataid'), group: copy('geom_group'), names: names(5, model.ngeom) },
    meshes: { vertex: model.mesh_vert.slice(), face: model.mesh_face.slice(), vertexStart: copy('mesh_vertadr'), vertexCount: copy('mesh_vertnum'),
      faceStart: copy('mesh_faceadr'), faceCount: copy('mesh_facenum') },
  };
}

function advance(count) {
  const start = performance.now(), frames = [];
  let state;
  for (let i = 0; i < count; i++) {
    state = { index: ++index };
    for (const [name, player] of Object.entries(players)) state[name] = player.step(playing);
    frames.push(state);
    if (index % 8 === 0) report(state);
    if (playing && players.piano.time > music.length) { playing = false; done = true; }
  }
  if (sound && frames.length) sound.postMessage(frames);
  busy += performance.now() - start;
}

function report(state) {
  const poses = {};
  for (const [name, { data }] of Object.entries(players)) poses[name] = Float32Array.from(data.qpos);
  const { cello, horn, oboe, piano } = state;
  const bow = cello.bows.length ? cello.bows.reduce((a, b) => (b[2] > a[2] ? b : a)) : null;
  const message = {
    index: state.index, time: players.piano.time, expressive: music.expressive, playing, done, poses,
    bow: bow && { string: bow[0], speed: Math.abs(bow[1]), force: bow[2] },
    breath: oboe.pressure, lips: horn.pressure,
    hammer: piano.keys.reduce((a, [, , speed]) => Math.max(a, speed), 0),
  };
  if (index % 400 === 0) {
    const now = performance.now();
    message.load = busy / (now - since);
    busy = 0; since = now;
  }
  postMessage(message);
  done = false;
}

onmessage = async ({ data }) => {
  if (data.start) {
    const mj = await load();
    const kinds = { piano: PianoPlayer, oboe: OboePlayer, horn: HornPlayer, cello: CelloPlayer };
    const scenes = {};
    for (const [name, Player] of Object.entries(kinds)) {
      players[name] = new Player(mj, data.start[name], music);
      scenes[name] = describe(players[name]);
      postMessage({ progress: name });
    }
    postMessage({ scenes });
    for (const player of Object.values(players)) player.step(false);
  } else if (data.sound) {
    sound = data.sound;
    sound.onmessage = ({ data: heard }) => advance(Math.max(0, AHEAD - (index - heard)));
    advance(AHEAD);
  } else if ('play' in data) {
    playing = data.play;
  } else if ('expressive' in data) {
    // Change the way of playing at the same place in the music.
    const next = data.expressive ? performances.expressive : performances.plain;
    for (const player of Object.values(players)) {
      player.time = next.seconds(music.beat(player.time));
      player.learn(next);
    }
    music = next;
  } else if (data.restart) {
    for (const player of Object.values(players)) player.reset();
    playing = true;
  } else if (data.hold) {
    const { name, key, force } = data.hold;
    if (force) players[name].held.set(key, force);
    else players[name].held.delete(key);
  } else if ('lean' in data) {
    players.cello.lean = data.lean;
  }
};

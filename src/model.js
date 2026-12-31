// Copy the renderable fields out of MuJoCo's WebAssembly memory for either scene.
export function describeGeometry(model) {
  const fields = (prefix, keys) => Object.fromEntries(Object.entries(keys).map(([key, field]) =>
    [key, model[prefix + '_' + field].slice()]));
  return {
    geoms: fields('geom', { type: 'type', size: 'size', pos: 'pos', quat: 'quat', rgba: 'rgba',
      body: 'bodyid', mesh: 'dataid', group: 'group' }),
    meshes: fields('mesh', { vertex: 'vert', face: 'face', vertexStart: 'vertadr', vertexCount: 'vertnum',
      faceStart: 'faceadr', faceCount: 'facenum' }),
  };
}

// Only the display surfaces change. The simulation, audio and XML downloads
// all use the original models. The two pages share one cello drawing.
export const detailed = ['trumpet', 'tuba', 'violin', 'viola', 'cello', 'double_bass'];

export async function loadVisual(name, request = fetch) {
  if (!detailed.includes(name)) return null;
  const url = new URL('../visuals/' + name + '.json.gz', import.meta.url);
  const response = await request(url);
  if (!response.ok) throw new Error('Missing instrument drawing for ' + name);
  // Some static hosts decompress gzip files before handing them to fetch.
  const bytes = await response.arrayBuffer();
  if (new Uint8Array(bytes)[0] !== 0x1f) return JSON.parse(new TextDecoder().decode(bytes));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).json();
}

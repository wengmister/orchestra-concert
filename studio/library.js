export const families = {
  Brass: ['trumpet', 'french_horn', 'trombone', 'bass_trombone', 'tuba'],
  Strings: ['violin', 'viola', 'cello', 'double_bass', 'harp'],
  Woodwinds: ['piccolo', 'flute', 'oboe', 'cor_anglais', 'eb_clarinet', 'clarinet', 'bass_clarinet',
    'contrabass_clarinet', 'bassoon', 'contrabassoon', 'saxophone'],
  Keyboards: ['piano', 'celesta'],
  Percussion: ['timpani', 'snare_drum', 'bass_drum', 'cymbal', 'glockenspiel'],
};

const icons = {
  Brass: 'M2 10h10q5 0 9-5v14q-4-5-9-5H6a2 2 0 0 0 0 4h6v-4M6 7v7m3-7v7m3-7v7M2 9v2',
  Strings: 'M8 10c-5-2-7 5-4 8s10 1 8-4l2-2c5 1 6-4 3-6s-7-1-7 3zM7 15 20 2M5 12l6 6M14 4l5 5',
  Woodwinds: 'M3 18 18 3l3 3L6 21zM16 5l3 3M5 16l3 3M11 12l.2-.2M14 9l.2-.2M8 15l.2-.2',
  Keyboards: 'M2 5h20v14H2zM7 5v14m5-14v14m5-14v14M6 5v8h2V5m8 0v8h2V5',
  Percussion: 'M3 10c0-3 18-3 18 0v8c0 3-18 3-18 0zM3 10c0 3 18 3 18 0M4 12l4 7 4-7 4 7 4-7M4 2l8 7m8-7-5 6',
};

export const names = Object.values(families).flat();
export const title = name => ({
  cor_anglais: 'English horn', eb_clarinet: 'E-flat clarinet', clarinet: 'B-flat clarinet',
  trombone: 'Tenor trombone', piano: 'Grand piano', saxophone: 'Alto saxophone',
}[name] || name[0].toUpperCase() + name.slice(1).replaceAll('_', ' '));

export function library(nav, picker) {
  for (const [family, instruments] of Object.entries(families)) {
    const section = document.createElement('details');
    section.innerHTML = `<summary><svg viewBox="0 0 24 24"><path d="${icons[family]}"/></svg>${family}
      <svg><use href="#arrow"/></svg></summary>`;
    const group = document.createElement('optgroup');
    group.label = family;
    for (const name of instruments) {
      const a = document.createElement('a');
      a.id = 'link-' + name;
      a.href = '#' + name;
      a.textContent = title(name);
      section.append(a);
      group.append(new Option(title(name), name));
    }
    nav.append(section);
    picker.append(group);
  }
  picker.onchange = () => { location.hash = picker.value; };
}

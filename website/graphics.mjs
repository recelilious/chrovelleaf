// SPDX-License-Identifier: Apache-2.0
const paths = {
  agent:'M12 3v3M10 3h4M5 6h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM8 11v3m8-3v3M1 11v4m22-4v4',
  arrow:'M4 12h16m-6-6 6 6-6 6', next:'m9 6 6 6-6 6', prev:'m15 6-6 6 6 6',
  out:'M6 18 18 6M7 6h11v11', down:'m6 9 6 6 6-6', x:'m6 6 12 12M18 6 6 18',
  copy:'M9 9h11v12H9zM15 6V3H4v12h2', check:'m4 12 5 5L20 6',
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  moon:'M20.8 14.3A9 9 0 0 1 9.7 3.2a9.1 9.1 0 1 0 11.1 11.1Z',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  menu:'M3 6h18M3 12h18M3 18h18', play:'M7 4v16l13-8Z', pause:'M8 5v14m8-14v14',
  code:'m7 6-6 6 6 6m10-12 6 6-6 6M14 4l-4 16',
  book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6v14',
  box:'m12 2 9 5v10l-9 5-9-5V7Zm0 20V12M3 7l9 5 9-5M7.5 4.5l9 5',
  leaf:'M4 20 15 9m-9 9C0 5 16 6 20 3c0 9-1 19-14 15Z',
  flower:'M12 9C5 0 0 6 8 12c-10 5-3 13 4 3 6 10 14 3 4-3C26 6 18 0 12 9ZM14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  layers:'m2 8 10-5 10 5-10 5Zm0 4 10 5 10-5M2 16l10 5 10-5',
  refresh:'M20.5 9A9 9 0 1 0 20 16m.5-13v6h-6',
  monitor:'M2 4h20v13H2ZM8 21h8m-4-4v4', terminal:'m5 7 5 5-5 5m8 0h6',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  github:'M9 21v-3c-3.5 1-4-1-5-2m11 5v-3.2c0-1-.2-1.6-.6-2 3-.4 5.6-1.5 5.6-6 0-1.4-.5-2.5-1.3-3.4.1-.4.5-1.7-.1-3.4-1.3-.1-3.1 1-3.8 1.4a12 12 0 0 0-5.6 0C8.5 4 6.7 2.9 5.4 3c-.6 1.7-.2 3-.1 3.4A5 5 0 0 0 4 9.8c0 4.5 2.6 5.6 5.6 6-.4.4-.6 1-.6 2'
};
export function icon(name,size=19) {
  if (!paths[name]) throw Error(name);
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
export const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">
<defs><linearGradient id="a" x1="1" y1="0" x2="0" y2="1"><stop stop-color="#9586ff"/><stop offset="1" stop-color="#4331d2"/></linearGradient>
<linearGradient id="b" x2=".9" y2="1"><stop stop-color="#2de3df"/><stop offset="1" stop-color="#4362f6"/></linearGradient></defs>
<path fill="url(#b)" d="M5 32C-4 15 8 6 17 3c4 14-3 22-12 29Z"/>
<path fill="url(#a)" d="M6 34C18 26 15 5 37 4 38 21 27 37 6 34Z"/>
<path fill="#4435bf" d="M6 34C15 31 27 19 37 4 33 29 20 36 6 34Z"/>
</svg>`;

const palette = [
  ['#ffad67','#ff5888','#de277a','#a81686'], ['#ffb8cc','#ff73cd','#c635cd','#731c9e'],
  ['#ffa8f5','#b368fd','#7232e5','#4c1cb5'], ['#b0a1ff','#7751ff','#5233e3','#2732bf'],
  ['#8bb5ff','#4378ff','#2746e2','#1640a8'], ['#87f9ff','#20cded','#1988ee','#2444ca'],
  ['#b6ffe0','#3de5ca','#19aff3','#475ee6']
];

// Two lit faces meet along each blade's central seam.
function blade(i, x, y, angle, w, h) {
  const colors=palette[i];
  const left='M0 0 C-32 -32 -94 -85 -88 -165 C-82 -250 -26 -277 0 -335 C14 -212 -44 -114 0 0Z';
  const right='M0 0 C-44 -114 14 -212 0 -335 C38 -297 89 -247 86 -170 C83 -95 30 -42 0 0Z';
  const veins=Array.from({length:40},(_,j)=>{
    const t=j/40;
    return `<path d="M0 0 C${(-44+70*t).toFixed(1)} ${(-114+65*t).toFixed(1)} ${(14+150*t).toFixed(1)} ${(-212+36*t).toFixed(1)} 0 -335"/>`;
  });
  return `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${w} ${h})">
    <defs>
    <linearGradient id="l${i}" x1="0" y1=".14" x2=".87" y2=".95">
      <stop stop-color="${colors[0]}"/><stop offset=".28" stop-color="${colors[1]}"/>
      <stop offset=".73" stop-color="${colors[2]}"/><stop offset="1" stop-color="${colors[3]}"/>
    </linearGradient>
    <linearGradient id="r${i}" x1="0" y1=".9" x2=".73" y2="0">
      <stop stop-color="${colors[3]}"/><stop offset=".38" stop-color="${colors[2]}"/>
      <stop offset=".8" stop-color="${colors[1]}"/><stop offset="1" stop-color="${colors[0]}"/>
    </linearGradient>
    <clipPath id="clip${i}"><path d="${right}"/></clipPath>
    </defs>
    <path d="${left}" fill="url(#l${i})"/><path d="${right}" fill="url(#r${i})"/>
    <path d="${left}" fill="url(#shine)"/><path d="${right}" fill="url(#side)"/>
    <g clip-path="url(#clip${i})" fill="none" stroke="white" stroke-width=".55" opacity=".24">${veins.join('')}</g>
    <path d="M0 0 C-44 -114 14 -212 0 -335" fill="none" stroke="white" opacity=".45" stroke-width="1"/>
  </g>`;
}
export function art(mode) {
  const groups = mode === 'leaf' ? [
    [0,158,353,-29,.83,.74],[1,158,353,-5,.91,.94],[2,158,353,19,1.06,1.055],
    [3,158,353,40,1.2,1.15],[4,158,353,61,1.04,1.12],[5,158,353,82,.9,.97],[6,158,353,101,.63,.74]
  ] : mode === 'flower' ? palette.map((_,i)=>[i,242,219,i*360/7+11,.99,.61]) :
    palette.map((_,i)=>[i,55+i*35,261+i*22,33+i*4,.54,.84]);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 550 440">
    <defs>
    <linearGradient id="shine" x2=".87" y2=".42"><stop stop-color="#fff" stop-opacity=".66"/><stop offset=".48" stop-color="#fff" stop-opacity="0"/><stop offset=".9" stop-color="#221084" stop-opacity=".19"/><stop offset="1" stop-color="#fff" stop-opacity=".42"/></linearGradient>
    <linearGradient id="side" x2="1" y2=".38"><stop stop-color="#160c8a" stop-opacity=".3"/><stop offset=".4" stop-color="#fff" stop-opacity=".02"/><stop offset=".78" stop-color="#fff" stop-opacity=".28"/><stop offset="1" stop-color="#fff" stop-opacity=".02"/></linearGradient>
    </defs>${groups.map(b=>blade(...b)).join('')}</svg>`;
}

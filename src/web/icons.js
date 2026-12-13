// The small outline icons use a common 24-unit grid.
const paths = {
  link:'M10 13a5 5 0 0 0 7 .1l3-3a5 5 0 0 0-7.1-7l-1.7 1.8 M14 11a5 5 0 0 0-7-.1l-3 3a5 5 0 0 0 7.1 7l1.7-1.8',
  extract:'M13 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-6M8 12h4m-4 4h7M18 2l1.35 4.1L23 7.5l-3.65 1.3L18 13l-1.4-4.2L13 7.5l3.6-1.4Z',
  paste:'M9 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3 M10 2h4a1 1 0 0 1 1 1v3H9V3a1 1 0 0 1 1-1ZM8 11h8m-8 5h6',
  export:'M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  moon:'M21 14a9.2 9.2 0 0 1-11-11A9.3 9.3 0 1 0 21 14Z',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.6 1.6m10.8 10.8L19 19M5 19l1.6-1.6M17.4 6.6 19 5',
  down:'m6 9 6 6 6-6',up:'m6 15 6-6 6 6',left:'m15 6-6 6 6 6',right:'m9 6 6 6-6 6',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Zm-2 5.5 5 5',
  files:'M4 5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2ZM13 3v6h5M8 12h6m-6 4h5',
  library:'M3 4v16m5-16v16m4-13v13m3-15 3-1 4 15-3 1z',
  history:'M3 12a9 9 0 1 0 2.6-6.4L3 8m0-5v5h5m4-1v5l3 2',
  star:'m12 2 3.05 6.35L22 9.4l-5 4.95 1.17 7L12 18l-6.17 3.35 1.17-7L2 9.4l6.95-1.05z',
  sort:'M3 5h12M3 11h9M3 17h6m9-10v13m-4-4 4 4 4-4',
  sortUp:'M3 5h12M3 11h9M3 17h6m9 3V7m-4 4 4-4 4 4',
  drive:'M3 13 5.7 4h12.6l2.7 9M4 13h16a1.5 1.5 0 0 1 1.5 1.5v4A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5v-4A1.5 1.5 0 0 1 4 13Zm3 3.5h.2m4 0h.2',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9.2 9a2.8 2.8 0 1 1 4.1 2.5c-1.3.7-1.3 1.1-1.3 2M12 17h.01',
  pen:'M13 6 18 11M4 16l-1 5 5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0ZM14 21h7',
  eye:'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  panel:'M3 5a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1ZM9 4v16',
  sliders:'M3 6h7m4 0h7M3 12h11m4 0h3M3 18h3m4 0h11M10 4h4v4h-4zM14 10h4v4h-4zM6 16h4v4H6z',
  more:'M5 12h.01M12 12h.01M19 12h.01',
  reset:'M3 11a9 9 0 1 1 2 7M3 5v6h6',
  plus:'M5 12h14M12 5v14',minus:'M5 12h14',close:'M6 6l12 12M6 18 18 6',
  alignLeft:'M3 5h18M3 10h12M3 15h18M3 20h10',
  justify:'M3 5h18M3 10h18M3 15h18M3 20h18',
  fit:'M9 3H3v6M15 3h6v6M3 15v6h6m6 0h6v-6M7 12h10m-7-3-3 3 3 3m4-6 3 3-3 3',
  page:'M9 3H3v6M15 3h6v6M3 15v6h6m6 0h6v-6M9 8h6v8H9z',
  trash:'M3 6h18m-12 0V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
  check:'m4 12 5 5L20 6',
  merge:'M6 3h13a2 2 0 0 1 2 2v12M4 7h11a2 2 0 0 1 2 2v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1ZM7 14h6m-3-3v6',
  leaf:'M20 3c-2 2-9-1-14 4s-3 12 3 13 13-4 11-17ZM3 21l12-12',
  city:'M2 21h20M5 21V7h6v14M11 21V3h8v18M8 11v1m0 4v1m7-10h.5M15 12h.5M15 17h.5',
  orbit:'M20 20c-2 2-7-.1-12-5S1.6 5.8 4 3.9 11.3 4 16 9s6.2 9 4 11ZM4 20c-2-2 0-7 5-12S18 2 20 4s0 7-5 12S6 22 4 20ZM12 12h.1',
  book:'M12 6c-3-2-6-2-10-2v15c4 0 7 0 10 2 3-2 6-2 10-2V4c-4 0-7 0-10 2Zm0 0v15',
  compass:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM16 8l-2 6-6 2 2-6Z',
  web:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM2 12h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20Z',
  info:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 11v6m0-10h.1'
};
export function icon(name,size=18) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('width',size);
  svg.setAttribute('height',size);
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  svg.setAttribute('class','icon');
  const p = document.createElementNS(svg.namespaceURI,'path');
  p.setAttribute('d',paths[name] || paths.files);
  if (name === 'more') svg.style.strokeWidth = '3.5';
  svg.append(p);
  return svg;
}
export function decorate(root=document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    el.prepend(icon(el.dataset.icon,el.dataset.size || 18));
    el.removeAttribute('data-icon');
  }
}

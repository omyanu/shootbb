// Crisp 24x24 Iconoir-spec inline SVG icons (stroke-width 1.5, currentColor, aria-hidden)
const PATHS = {
  coins: '<circle cx="12" cy="12" r="8"/><path d="M12 8v8M9.5 10.5c0-1 1.1-1.5 2.5-1.5s2.5.6 2.5 1.5-1.1 1.5-2.5 1.5-2.5.6-2.5 1.5 1.1 1.5 2.5 1.5 2.5-.6 2.5-1.5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1Z"/>',
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z"/>',
  swords: '<path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/><path d="M9.5 17.5 21 6V3h-3L6.5 14.5M11 19l-6-6M8 16l-4 4M5 21l-2-2"/>',
  trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  layers: '<path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/>',
  palette: '<path d="M12 21a9 9 0 1 1 9-9c0 2.5-1.5 3.5-3.5 3.5h-1.2a1.8 1.8 0 0 0-1.8 1.8c0 .5.2 1 .5 1.4.4.5.2 2.3-3 2.3Z"/><circle cx="7.5" cy="10.5" r="1"/><circle cx="11.5" cy="7.5" r="1"/><circle cx="16" cy="9.5" r="1"/>',
  spin: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2Z"/><circle cx="12" cy="13" r="4"/>',
  volumeOn: '<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.8 5.2a9 9 0 0 1 0 13.6"/>',
  volumeOff: '<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="m22 9-6 6M16 9l6 6"/>',
  close: '<path d="m18 6-12 12M6 6l12 12"/>',
  play: '<polygon points="6 4 20 12 6 20 6 4"/>',
  pause: '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>',
  video: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="m16 10 6-3v10l-6-3v-4Z"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
  bolt: '<path d="M13 2 3 14h7l-1 8 10-12h-7l1-8Z"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
  save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  shuffle: '<path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>',
  heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78Z"/>',
};

export function iconSvg(name, size = 18) {
  const inner = PATHS[name] || PATHS.bolt;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" style="flex-shrink:0">${inner}</svg>`;
}

export function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => {
    const name = el.getAttribute('data-icon');
    const size = Number(el.getAttribute('data-size')) || 18;
    el.innerHTML = iconSvg(name, size);
  });
}

// Procedural 28x28 motorsport SVG silhouette icon for Garage Blade / Ratchet / Bit lists
export function partSilhouetteSvg(cat, item) {
  const accent = item.defaultPaint?.accent || item.color || '#ffd21a';
  const stroke = item.spinDir === -1 ? '#38bdf8' : '#e2e8f0';

  if (cat === 'blade') {
    const n = item.shape === 'buster1' ? 1 : item.shape === 'rod5' ? 5 : Math.max(2, Math.min(6, item.bladeCount || 3));
    const pts = [];
    const steps = 48;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      let r = 10;
      if (item.shape === 'buster1') {
        r = i < 6 || i > 42 ? 12.2 : 8.2 + Math.cos(a) * 1.4;
      } else if (item.shape === 'rod5') {
        r = 10.6 + 0.7 * Math.sin(a * 5);
      } else {
        const u = ((i / steps) * n) % 1;
        r = u < 0.72 ? 8.0 + u * 4.4 : 11.2 - (u - 0.72) * 11;
      }
      pts.push(`${(14 + Math.cos(a) * r).toFixed(1)},${(14 + Math.sin(a) * r).toFixed(1)}`);
    }
    return `<svg class="part-thumb" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <polygon points="${pts.join(' ')}" fill="${accent}2e" stroke="${stroke}" stroke-width="1.4" stroke-linejoin="round"/>
      <circle cx="14" cy="14" r="4.6" fill="${accent}" fill-opacity="0.72" stroke="${stroke}" stroke-width="1.1"/>
      <circle cx="14" cy="14" r="2.0" fill="#0a0d16"/>
    </svg>`;
  }

  if (cat === 'ratchet') {
    const lobes = item.lobes || 3;
    const pts = [];
    const steps = lobes * 6;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const ph = i % 6;
      const r = ph === 1 || ph === 2 ? 11.4 : 8.2;
      pts.push(`${(14 + Math.cos(a) * r).toFixed(1)},${(14 + Math.sin(a) * r).toFixed(1)}`);
    }
    return `<svg class="part-thumb" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <polygon points="${pts.join(' ')}" fill="${accent}44" stroke="${accent}" stroke-width="1.4" stroke-linejoin="round"/>
      <circle cx="14" cy="14" r="5.2" fill="#e2e8f0" fill-opacity="0.88"/>
      <circle cx="14" cy="14" r="2.2" fill="#0a0d16"/>
    </svg>`;
  }

  if (cat === 'bit') {
    const s = item.tipShape || 'flat';
    let tipPath = '<rect x="10" y="15" width="8" height="8" rx="1"/>'; // flat
    if (s === 'ball' || s === 'orb' || s === 'narrow') {
      tipPath = '<path d="M10 15h8v3a4 4 0 0 1-8 0Z"/>';
    } else if (s === 'disc_ball') {
      tipPath = '<rect x="5" y="12" width="18" height="3" rx="1"/><path d="M10.5 15h7v3.5a3.5 3.5 0 0 1-7 0Z"/>';
    } else if (s === 'needle' || s === 'high_needle' || s === 'wedge') {
      tipPath = '<polygon points="9.5,15 18.5,15 14,24"/>';
    } else if (s === 'hexa') {
      tipPath = '<polygon points="9,15 19,15 16.5,23 11.5,23"/>';
    } else if (s === 'point' || s === 'gear_unite') {
      tipPath = '<path d="M10 15h8v6h-2.5l-1.5 2.5L12.5 21H10Z"/>';
    } else if (s === 'elevate') {
      tipPath = '<polygon points="6.5,15 21.5,15 17.5,21 10.5,21"/><rect x="11.5" y="21" width="5" height="2.5"/>';
    } else if (s === 'taper') {
      tipPath = '<polygon points="9.5,15 18.5,15 16,23 12,23"/>';
    }
    return `<svg class="part-thumb" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <rect x="11" y="4" width="6" height="6" fill="${accent}55" stroke="${accent}" stroke-width="1.2"/>
      <rect x="8.5" y="10" width="11" height="4" rx="0.8" fill="${accent}" stroke="#e2e8f0" stroke-width="1"/>
      <g fill="${accent}bb" stroke="#e2e8f0" stroke-width="1.2" stroke-linejoin="round">${tipPath}</g>
    </svg>`;
  }

  return '';
}

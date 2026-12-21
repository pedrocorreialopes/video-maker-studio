// ============================================================
// Video Maker Studio – mídias geradas proceduralmente
// Imagens (SVG), fundos, molduras, adesivos e áudio sintetizado
// (músicas e efeitos sonoros próprios, livres de direitos)
// ============================================================
import { svgDataUrl } from './utils.js';

function rng(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------
// Cenas ilustradas (usadas nos modelos e no projeto de demonstração)
// ------------------------------------------------------------
export const SCENES = [
  { id: 'sunrise', name: 'Nascer do sol' },
  { id: 'mountains', name: 'Montanhas' },
  { id: 'beach', name: 'Praia' },
  { id: 'city', name: 'Cidade à noite' },
  { id: 'forest', name: 'Floresta' },
  { id: 'balloons', name: 'Balões' },
  { id: 'abstract', name: 'Abstrato' },
  { id: 'flowers', name: 'Flores' },
  { id: 'road', name: 'Estrada' },
  { id: 'snow', name: 'Neve' },
  { id: 'party', name: 'Festa' },
];

function svgWrap(body, defs = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" width="1600" height="900" preserveAspectRatio="xMidYMid slice">${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>`;
}

function sceneSvg(kind) {
  const r = rng(kind.length * 7919 + 13);
  switch (kind) {
    case 'sunrise': {
      const rays = Array.from({ length: 12 }, (_, i) => {
        const a = (-90 + (i - 5.5) * 14) * Math.PI / 180;
        return `<line x1="800" y1="560" x2="${800 + Math.cos(a) * 1100}" y2="${560 + Math.sin(a) * 1100}" stroke="#ffe9b0" stroke-opacity="0.16" stroke-width="26"/>`;
      }).join('');
      return svgWrap(`
        <rect width="1600" height="900" fill="url(#g)"/>
        ${rays}
        <circle cx="800" cy="560" r="190" fill="#ffd27a" opacity="0.25"/>
        <circle cx="800" cy="560" r="105" fill="#fff0c2"/>
        <path d="M0 620 L250 480 L470 610 L700 440 L960 630 L1180 520 L1600 650 L1600 900 L0 900Z" fill="#3b2a5a" opacity="0.85"/>
        <path d="M0 720 L260 620 L520 730 L820 600 L1100 740 L1360 650 L1600 720 L1600 900 L0 900Z" fill="#231a3d"/>
        <rect y="640" width="1600" height="260" fill="url(#w)" opacity="0.55"/>
        <rect x="700" y="650" width="200" height="8" fill="#ffd27a" opacity="0.5"/>
        <rect x="740" y="690" width="120" height="6" fill="#ffd27a" opacity="0.4"/>
        <rect x="780" y="725" width="40" height="5" fill="#ffd27a" opacity="0.35"/>`,
        `<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b1b4b"/><stop offset="0.5" stop-color="#b0436b"/><stop offset="0.75" stop-color="#f59e5c"/><stop offset="1" stop-color="#ffd27a"/></linearGradient>
         <linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb86b"/><stop offset="1" stop-color="#3b1f4d"/></linearGradient>`);
    }
    case 'mountains': {
      const clouds = Array.from({ length: 5 }, () => {
        const x = 120 + r() * 1300, y = 80 + r() * 200, s = 0.6 + r() * 0.8;
        return `<g transform="translate(${x} ${y}) scale(${s})" fill="#ffffff" opacity="0.75"><ellipse cx="0" cy="0" rx="90" ry="26"/><ellipse cx="50" cy="-18" rx="62" ry="26"/><ellipse cx="-52" cy="-8" rx="54" ry="22"/></g>`;
      }).join('');
      return svgWrap(`
        <rect width="1600" height="900" fill="url(#s)"/>
        <circle cx="1250" cy="170" r="70" fill="#fff7d6" opacity="0.9"/>
        ${clouds}
        <path d="M0 640 L300 330 L520 560 L760 250 L1040 600 L1260 400 L1600 660 L1600 900 L0 900Z" fill="#4b6cb7"/>
        <path d="M760 250 L830 330 L795 320 L760 360 L725 318 L700 325Z" fill="#ffffff"/>
        <path d="M300 330 L355 395 L318 385 L290 410 L262 380Z" fill="#ffffff" opacity="0.9"/>
        <path d="M1260 400 L1302 455 L1266 448 L1240 468 L1220 440Z" fill="#ffffff" opacity="0.85"/>
        <path d="M0 720 L380 560 L700 720 L1000 580 L1320 740 L1600 640 L1600 900 L0 900Z" fill="#2f4b7c"/>
        <path d="M0 800 L420 700 L820 800 L1220 700 L1600 800 L1600 900 L0 900Z" fill="#1d3157"/>
        <path d="M0 900 L0 860 Q400 780 800 850 T1600 840 L1600 900Z" fill="#7fa6d9" opacity="0.6"/>`,
        `<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#12295e"/><stop offset="0.55" stop-color="#3f7bd9"/><stop offset="1" stop-color="#a8d4ff"/></linearGradient>`);
    }
    case 'beach': {
      return svgWrap(`
        <rect width="1600" height="900" fill="url(#s)"/>
        <circle cx="1150" cy="220" r="85" fill="#fff3b0"/>
        <circle cx="1150" cy="220" r="130" fill="#fff3b0" opacity="0.25"/>
        <rect y="430" width="1600" height="200" fill="url(#sea)"/>
        <path d="M0 520 Q200 500 400 520 T800 520 T1200 520 T1600 520" stroke="#ffffff" stroke-opacity="0.5" stroke-width="5" fill="none"/>
        <path d="M0 560 Q250 545 500 560 T1000 560 T1600 560" stroke="#ffffff" stroke-opacity="0.3" stroke-width="4" fill="none"/>
        <path d="M0 630 Q400 590 800 640 T1600 630 L1600 900 L0 900Z" fill="url(#sand)"/>
        <g transform="translate(340 470)">
          <line x1="0" y1="0" x2="0" y2="190" stroke="#5b3a1e" stroke-width="9"/>
          <path d="M0 0 Q-120 -40 -170 10 Q-90 -10 -20 20Z" fill="#1f8a5b"/>
          <path d="M0 0 Q120 -50 180 0 Q100 -15 20 16Z" fill="#27a86e"/>
          <path d="M0 0 Q-50 -110 10 -150 Q0 -80 22 -20Z" fill="#1c7a51"/>
          <path d="M0 0 Q70 -100 130 -110 Q80 -60 26 -12Z" fill="#2bbf7e"/>
        </g>
        <g transform="translate(1100 690)"><ellipse cx="0" cy="0" rx="120" ry="18" fill="#00000022"/><path d="M-130 0 L0 -120 L130 0Z" fill="#ff6b6b"/><path d="M0 -120 L0 0 L130 0Z" fill="#ffd166"/><path d="M0 -120 L60 0 L0 0Z" fill="#ef476f"/><line x1="0" y1="-120" x2="0" y2="20" stroke="#7c4a1e" stroke-width="5"/></g>`,
        `<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1e6fd9"/><stop offset="1" stop-color="#bfe9ff"/></linearGradient>
         <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d7bb8"/><stop offset="1" stop-color="#31b6d6"/></linearGradient>
         <linearGradient id="sand" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4dba4"/><stop offset="1" stop-color="#d8b071"/></linearGradient>`);
    }
    case 'city': {
      const buildings = Array.from({ length: 16 }, (_, i) => {
        const w = 60 + r() * 70, x = i * 100 - 10, h = 180 + r() * 380, y = 900 - h;
        let win = '';
        for (let wy = y + 18; wy < 900 - 30; wy += 30) {
          for (let wx = x + 10; wx < x + w - 14; wx += 22) {
            if (r() < 0.45) win += `<rect x="${wx}" y="${wy}" width="10" height="14" fill="${r() < 0.5 ? '#ffd166' : '#7dd3fc'}" opacity="${0.5 + r() * 0.5}"/>`;
          }
        }
        return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${['#0d1b33', '#12233f', '#162a4c', '#0a162b'][i % 4]}"/>${win}`;
      }).join('');
      const stars = Array.from({ length: 70 }, () => `<circle cx="${r() * 1600}" cy="${r() * 330}" r="${0.6 + r() * 1.6}" fill="#ffffff" opacity="${0.35 + r() * 0.6}"/>`).join('');
      return svgWrap(`
        <rect width="1600" height="900" fill="url(#s)"/>
        ${stars}
        <circle cx="1320" cy="140" r="58" fill="#fef3c7"/><circle cx="1342" cy="128" r="50" fill="#0b1730"/>
        <rect y="820" width="1600" height="80" fill="#0a1424"/>
        ${buildings}
        <rect y="815" width="1600" height="6" fill="#1d3b6b"/>
        <ellipse cx="820" cy="860" rx="360" ry="16" fill="#3b82f6" opacity="0.25"/>
        <g transform="translate(760 780) scale(0.9)" opacity="0.85">${Array.from({ length: 5 }, (_, i) => `<rect x="${i * 34}" y="${-i * 6}" width="26" height="${40 + i * 6}" fill="#0d1b33"/>`).join('')}</g>`,
        `<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#050a1e"/><stop offset="0.55" stop-color="#12234c"/><stop offset="1" stop-color="#2b4a86"/></linearGradient>`);
    }
    case 'forest': {
      const trees = Array.from({ length: 26 }, (_, i) => {
        const x = i * 66 - 30 + r() * 30, s = 0.7 + r() * 0.8, base = 900, h = 420 * s;
        return `<g transform="translate(${x} ${base})"><rect x="-9" y="${-h * 0.35}" width="18" height="${h * 0.35}" fill="#1c2d1a"/><path d="M0 ${-h} L${h * 0.26} ${-h * 0.55} L${h * 0.16} ${-h * 0.55} L${h * 0.32} ${-h * 0.22} L${h * 0.2} ${-h * 0.22} L${h * 0.4} ${h * 0.05} L${-h * 0.4} ${h * 0.05} L${-h * 0.2} ${-h * 0.22} L${-h * 0.32} ${-h * 0.22} L${-h * 0.16} ${-h * 0.55} L${-h * 0.26} ${-h * 0.55}Z" fill="${['#0f3d2e', '#14513c', '#1a644a', '#0c3226'][i % 4]}"/></g>`;
      }).join('');
      const rays = `<path d="M900 -100 L1250 -100 L900 700 L560 700Z" fill="#eaffd0" opacity="0.10"/><path d="M1050 -100 L1200 -100 L760 700 L600 700Z" fill="#eaffd0" opacity="0.08"/>`;
      return svgWrap(`
        <rect width="1600" height="900" fill="url(#s)"/>${rays}
        <circle cx="1050" cy="180" r="120" fill="#fef9c3" opacity="0.5"/>
        ${trees}
        <path d="M0 820 Q400 760 800 820 T1600 800 L1600 900 L0 900Z" fill="#0a241b"/>
        <ellipse cx="700" cy="820" rx="300" ry="22" fill="#b7e4a8" opacity="0.14"/>`,
        `<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b3b2e"/><stop offset="0.6" stop-color="#2f7d5a"/><stop offset="1" stop-color="#0f2a20"/></linearGradient>`);
    }
    case 'balloons': {
      const cols = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'];
      const balloons = Array.from({ length: 9 }, (_, i) => {
        const x = 120 + i * 168 + (r() - 0.5) * 90, y = 170 + r() * 460, s = 0.6 + r() * 0.75, c = cols[i % cols.length];
        return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 0 C-70 -10 -82 -120 0 -140 C82 -120 70 -10 0 0Z" fill="${c}"/><path d="M0 -140 C-40 -100 -46 -30 -22 -2 C-14 -8 -6 -10 0 -10 C6 -10 14 -8 22 -2 C46 -30 40 -100 0 -140Z" fill="#ffffff" opacity="0.18"/><path d="M-9 0 L9 0 L0 14Z" fill="${c}"/><path d="M0 14 Q18 90 -6 170" stroke="#ffffff" stroke-opacity="0.6" stroke-width="2.5" fill="none"/></g>`;
      }).join('');
      const cl = Array.from({ length: 4 }, () => { const x = r() * 1400, y = 80 + r() * 160, s = 0.7 + r() * 0.8; return `<g transform="translate(${x} ${y}) scale(${s})" fill="#fff" opacity="0.85"><ellipse rx="95" ry="30"/><ellipse cx="50" cy="-20" rx="60" ry="28"/><ellipse cx="-55" cy="-10" rx="55" ry="24"/></g>`; }).join('');
      return svgWrap(`<rect width="1600" height="900" fill="url(#s)"/>${cl}${balloons}`,
        `<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7dd3fc"/><stop offset="0.6" stop-color="#bfe3ff"/><stop offset="1" stop-color="#fff1f2"/></linearGradient>`);
    }
    case 'abstract': {
      const blobs = Array.from({ length: 7 }, (_, i) => {
        const x = 150 + r() * 1300, y = 100 + r() * 700, rr = 160 + r() * 260;
        return `<circle cx="${x}" cy="${y}" r="${rr}" fill="${['#3b82f6', '#8b5cf6', '#ec4899', '#06b6d4', '#f59e0b', '#22c55e', '#ef4444'][i]}" opacity="${0.35 + r() * 0.3}" filter="url(#b)"/>`;
      }).join('');
      return svgWrap(`<rect width="1600" height="900" fill="#0b1026"/>${blobs}<rect width="1600" height="900" fill="url(#v)"/>`,
        `<filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="70"/></filter>
         <radialGradient id="v" cx="0.5" cy="0.5" r="0.75"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.6"/></radialGradient>`);
    }
    case 'flowers': {
      const fl = Array.from({ length: 14 }, (_, i) => {
        const x = 90 + i * 110 + (r() - 0.5) * 60, base = 900, h = 240 + r() * 300, c = ['#f472b6', '#fb7185', '#facc15', '#a78bfa', '#f97316', '#ffffff'][i % 6];
        const petals = Array.from({ length: 6 }, (_, k) => `<ellipse cx="0" cy="-24" rx="13" ry="24" fill="${c}" transform="rotate(${k * 60})"/>`).join('');
        return `<g transform="translate(${x} ${base})"><path d="M0 0 Q${(r() - 0.5) * 60} ${-h * 0.5} 0 ${-h}" stroke="#2f7d4f" stroke-width="6" fill="none"/><path d="M-2 ${-h * 0.45} Q-50 ${-h * 0.5} -64 ${-h * 0.38} Q-30 ${-h * 0.36} -2 ${-h * 0.42}Z" fill="#3f9d62"/><g transform="translate(0 ${-h}) scale(${0.8 + r() * 0.8})">${petals}<circle r="11" fill="#fde68a"/></g></g>`;
      }).join('');
      return svgWrap(`<rect width="1600" height="900" fill="url(#s)"/><circle cx="1300" cy="160" r="110" fill="#fff7cc" opacity="0.6"/>${fl}<rect y="820" width="1600" height="80" fill="#1b4332" opacity="0.85"/>`,
        `<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#102a43"/><stop offset="0.5" stop-color="#1f6f78"/><stop offset="1" stop-color="#a7d9c4"/></linearGradient>`);
    }
    case 'road': {
      const lines = Array.from({ length: 9 }, (_, i) => { const y = 620 + i * i * 3.6 + i * 8; const w = 10 + i * 8; return `<rect x="${800 - w / 2}" y="${y}" width="${w}" height="${14 + i * 6}" fill="#fde68a" opacity="0.9"/>`; }).join('');
      return svgWrap(`
        <rect width="1600" height="900" fill="url(#s)"/>
        <circle cx="800" cy="520" r="230" fill="#ffd08a" opacity="0.35"/><circle cx="800" cy="520" r="120" fill="#ffe4b3"/>
        <path d="M0 560 L260 430 L470 560Z" fill="#3c2e63"/><path d="M1120 560 L1360 420 L1600 560Z" fill="#332654"/>
        <rect y="560" width="1600" height="340" fill="#141a2e"/>
        <path d="M760 560 L840 560 L1600 900 L0 900Z" fill="#2a3350"/>
        ${lines}
        <rect y="556" width="1600" height="10" fill="#0b1020"/>`,
        `<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a1b56"/><stop offset="0.6" stop-color="#c2568a"/><stop offset="1" stop-color="#ffb066"/></linearGradient>`);
    }
    case 'snow': {
      const flakes = Array.from({ length: 90 }, () => `<circle cx="${r() * 1600}" cy="${r() * 900}" r="${1.2 + r() * 3.4}" fill="#ffffff" opacity="${0.4 + r() * 0.6}"/>`).join('');
      return svgWrap(`
        <rect width="1600" height="900" fill="url(#s)"/>
        <circle cx="380" cy="180" r="74" fill="#f8fafc" opacity="0.85"/>
        <path d="M0 620 L340 400 L620 600 L900 380 L1240 640 L1600 470 L1600 900 L0 900Z" fill="#c7d9f2"/>
        <path d="M340 400 L410 470 L372 460 L340 492 L308 460 L286 466Z" fill="#ffffff"/>
        <path d="M900 380 L966 444 L928 436 L896 466 L866 436 L842 442Z" fill="#ffffff"/>
        <path d="M0 760 Q400 690 800 760 T1600 740 L1600 900 L0 900Z" fill="#f1f5fb"/>
        ${flakes}`,
        `<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1e3a8a"/><stop offset="0.6" stop-color="#60a5fa"/><stop offset="1" stop-color="#dbeeff"/></linearGradient>`);
    }
    case 'party': {
      const conf = Array.from({ length: 70 }, () => { const c = ['#fde047', '#f472b6', '#38bdf8', '#4ade80', '#fb923c', '#a78bfa'][Math.floor(r() * 6)]; return `<rect x="${r() * 1600}" y="${r() * 900}" width="${8 + r() * 14}" height="${5 + r() * 8}" rx="2" fill="${c}" transform="rotate(${r() * 180} ${r() * 1600} ${r() * 900})" opacity="${0.6 + r() * 0.4}"/>`; }).join('');
      const bunting = Array.from({ length: 15 }, (_, i) => { const x = 80 + i * 102; const y = 90 + Math.sin(i / 2.4) * 46; return `<path d="M${x} ${y} L${x + 44} ${y} L${x + 22} ${y + 52}Z" fill="${['#fde047', '#f472b6', '#38bdf8', '#4ade80', '#fb923c', '#a78bfa'][i % 6]}"/>`; }).join('');
      return svgWrap(`
        <rect width="1600" height="900" fill="url(#s)"/>
        <path d="M0 96 Q400 40 800 96 T1600 96" stroke="#fef3c7" stroke-width="4" fill="none" opacity="0.8"/>
        ${bunting}${conf}
        <g transform="translate(800 560)" opacity="0.9">
          <rect x="-150" y="-60" width="300" height="150" rx="18" fill="#ffffff" opacity="0.92"/>
          <rect x="-150" y="-60" width="300" height="46" rx="18" fill="#38bdf8"/>
          <circle cx="-80" cy="30" r="22" fill="#fde047"/><circle cx="0" cy="30" r="22" fill="#f472b6"/><circle cx="80" cy="30" r="22" fill="#4ade80"/>
        </g>`,
        `<linearGradient id="s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#312e81"/><stop offset="0.5" stop-color="#7c3aed"/><stop offset="1" stop-color="#db2777"/></linearGradient>`);
    }
    default:
      return svgWrap(`<rect width="1600" height="900" fill="url(#s)"/><circle cx="800" cy="450" r="280" fill="#ffffff" opacity="0.08"/>`,
        `<linearGradient id="s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1e3a8a"/><stop offset="1" stop-color="#0ea5e9"/></linearGradient>`);
  }
}

export function sceneDataUrl(kind) {
  return svgDataUrl(sceneSvg(kind));
}

// ------------------------------------------------------------
// Fundos, molduras e adesivos (PNG-less, via SVG com transparência)
// ------------------------------------------------------------
const BG_SVGS = {
  blueNight: `<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b1b3a"/><stop offset="0.55" stop-color="#17356b"/><stop offset="1" stop-color="#3b82f6"/></linearGradient><rect width="1600" height="900" fill="url(#g)"/><circle cx="1250" cy="240" r="420" fill="#60a5fa" opacity="0.18"/><circle cx="260" cy="760" r="360" fill="#a78bfa" opacity="0.16"/>`,
  sunset: `<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b0764"/><stop offset="0.5" stop-color="#db2777"/><stop offset="1" stop-color="#fbbf24"/></linearGradient><rect width="1600" height="900" fill="url(#g)"/><circle cx="800" cy="620" r="150" fill="#fef3c7" opacity="0.85"/><rect y="660" width="1600" height="240" fill="#7c2d12" opacity="0.35"/>`,
  ocean: `<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0e7490"/><stop offset="0.55" stop-color="#0891b2"/><stop offset="1" stop-color="#a5f3fc"/></linearGradient><rect width="1600" height="900" fill="url(#g)"/><path d="M0 600 Q200 560 400 600 T800 600 T1200 600 T1600 600 L1600 900 L0 900Z" fill="#155e75" opacity="0.5"/>`,
  forest: `<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#052e16"/><stop offset="0.6" stop-color="#166534"/><stop offset="1" stop-color="#86efac"/></linearGradient><rect width="1600" height="900" fill="url(#g)"/><circle cx="1200" cy="200" r="90" fill="#fef9c3" opacity="0.6"/>`,
  purple: `<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1e1b4b"/><stop offset="0.5" stop-color="#6d28d9"/><stop offset="1" stop-color="#c026d3"/></linearGradient><rect width="1600" height="900" fill="url(#g)"/><circle cx="400" cy="300" r="300" fill="#f0abfc" opacity="0.16"/><circle cx="1200" cy="650" r="340" fill="#818cf8" opacity="0.18"/>`,
  warm: `<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#78350f"/><stop offset="0.5" stop-color="#d97706"/><stop offset="1" stop-color="#fde68a"/></linearGradient><rect width="1600" height="900" fill="url(#g)"/><circle cx="800" cy="450" r="380" fill="#fff7ed" opacity="0.14"/>`,
  rose: `<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4c0519"/><stop offset="0.5" stop-color="#be123c"/><stop offset="1" stop-color="#fda4af"/></linearGradient><rect width="1600" height="900" fill="url(#g)"/><circle cx="1200" cy="300" r="340" fill="#ffe4e6" opacity="0.16"/>`,
  paper: `<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f8fafc"/><stop offset="1" stop-color="#e2e8f0"/></linearGradient><rect width="1600" height="900" fill="url(#g)"/><circle cx="1300" cy="200" r="300" fill="#93c5fd" opacity="0.25"/><circle cx="300" cy="750" r="320" fill="#fbcfe8" opacity="0.25"/>`,
};
export function backgroundDataUrl(id) {
  const body = BG_SVGS[id] || BG_SVGS.blueNight;
  return svgDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" width="1600" height="900" preserveAspectRatio="xMidYMid slice"><defs>${body.match(/<linearGradient[\s\S]*?<\/linearGradient>/g)?.join('') || ''}</defs>${body.replace(/<linearGradient[\s\S]*?<\/linearGradient>/g, '')}</svg>`);
}

const FRAME_SVGS = {
  white: (w) => `<rect x="${w / 2}" y="${w / 2}" width="${1600 - w}" height="${900 - w}" rx="26" fill="none" stroke="#ffffff" stroke-width="${w}"/>`,
  gold: (w) => `<rect x="${w / 2}" y="${w / 2}" width="${1600 - w}" height="${900 - w}" rx="14" fill="none" stroke="url(#au)" stroke-width="${w}"/><defs><linearGradient id="au" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fde68a"/><stop offset="0.5" stop-color="#d4a017"/><stop offset="1" stop-color="#fef3c7"/></linearGradient></defs>`,
  film: () => `<rect width="1600" height="900" fill="none"/><rect width="1600" height="86" fill="#0b0b0b"/><rect y="814" width="1600" height="86" fill="#0b0b0b"/>${Array.from({ length: 14 }, (_, i) => `<rect x="${40 + i * 112}" y="26" width="56" height="34" rx="8" fill="#f8fafc" opacity="0.9"/><rect x="${40 + i * 112}" y="840" width="56" height="34" rx="8" fill="#f8fafc" opacity="0.9"/>`).join('')}`,
  polaroid: () => `<rect width="1600" height="900" fill="none"/><path d="M0 0h1600v760H0Z" fill="#000" fill-rule="evenodd"/><rect x="0" y="0" width="1600" height="44" fill="#f8fafc"/><rect x="0" y="0" width="44" height="900" fill="#f8fafc"/><rect x="1556" y="0" width="44" height="900" fill="#f8fafc"/><rect x="0" y="730" width="1600" height="170" fill="#f8fafc"/>`,
};
function frameSvg(id) {
  const body = (FRAME_SVGS[id] || FRAME_SVGS.white)(40);
  // Para "polaroid" e "film", recorta o centro transparente usando máscara
  if (id === 'film') {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" width="1600" height="900" preserveAspectRatio="none"><mask id="m"><rect width="1600" height="900" fill="#fff"/><rect x="44" y="86" width="1512" height="728" fill="#000"/></mask><g mask="url(#m)">${body}</g></svg>`;
  }
  if (id === 'polaroid') {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" width="1600" height="900" preserveAspectRatio="none"><rect x="0" y="0" width="44" height="900" fill="#f8fafc"/><rect x="1556" y="0" width="44" height="900" fill="#f8fafc"/><rect x="0" y="0" width="1600" height="44" fill="#f8fafc"/><rect x="0" y="730" width="1600" height="170" fill="#f8fafc"/></svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" width="1600" height="900" preserveAspectRatio="none">${body.replace(/<defs>[\s\S]*?<\/defs>/, '')}<defs><linearGradient id="au" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fde68a"/><stop offset="0.5" stop-color="#d4a017"/><stop offset="1" stop-color="#fef3c7"/></linearGradient></defs></svg>`;
}
export function frameDataUrl(id) { return svgDataUrl(frameSvg(id)); }

const STICKER_SVGS = {
  star: `<path d="M100 12 L124 72 L190 78 L140 120 L155 184 L100 150 L45 184 L60 120 L10 78 L76 72Z"/>`,
  heart: `<path d="M100 176 C20 120 12 62 50 40 C76 24 96 40 100 58 C104 40 124 24 150 40 C188 62 180 120 100 176Z"/>`,
  badge: `<path d="M100 8 L118 40 L154 34 L154 70 L186 86 L168 116 L190 144 L160 164 L160 190 L122 184 L100 200 L78 184 L40 190 L40 164 L10 144 L32 116 L14 86 L46 70 L46 34 L82 40Z"/>`,
  burst: `<path d="M100 4 L122 64 L186 44 L152 100 L196 148 L132 144 L128 196 L100 154 L72 196 L68 144 L4 148 L48 100 L14 44 L78 64Z"/>`,
  arrow: `<path d="M14 78 H120 V38 L190 100 L120 162 V122 H14Z"/>`,
  underline: `<rect x="10" y="84" width="180" height="26" rx="13"/>`,
};
export function stickerDataUrl(shapeId, color = '#f59e0b') {
  const body = STICKER_SVGS[shapeId] || STICKER_SVGS.star;
  return svgDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="600" height="600"><g fill="${color}" stroke="#ffffff" stroke-width="7" stroke-linejoin="round">${body}</g></svg>`);
}

// ------------------------------------------------------------
// Áudio sintetizado (músicas e efeitos sonoros originais)
// ------------------------------------------------------------
export const SAMPLE_AUDIO = [
  { key: 'music-amanhecer', name: 'Amanhecer (animada)', kind: 'music', duration: 16, desc: 'Pop leve e positiva' },
  { key: 'music-chuva', name: 'Chuva Calma (ambiente)', kind: 'music', duration: 20, desc: 'Pads suaves para fundo' },
  { key: 'music-neon', name: 'Noite Neon (synthwave)', kind: 'music', duration: 16, desc: 'Sintetizador retrô' },
  { key: 'music-festa', name: 'Festa (comemoração)', kind: 'music', duration: 14, desc: 'Para aniversários e festas' },
  { key: 'sfx-whoosh', name: 'Whoosh (transição)', kind: 'sfx', duration: 0.9, desc: 'Deslize de transição' },
  { key: 'sfx-ding', name: 'Ding (sino)', kind: 'sfx', duration: 1.8, desc: 'Sino brilhante' },
  { key: 'sfx-pop', name: 'Pop', kind: 'sfx', duration: 0.35, desc: 'Estouro curto' },
  { key: 'sfx-chime', name: 'Carrilhão', kind: 'sfx', duration: 2.4, desc: 'Sequência de sinos' },
  { key: 'sfx-shutter', name: 'Câmera fotográfica', kind: 'sfx', duration: 0.5, desc: 'Clique do obturador' },
  { key: 'sfx-boom', name: 'Impacto', kind: 'sfx', duration: 1.6, desc: 'Grave cinematográfico' },
  { key: 'sfx-sparkle', name: 'Brilho mágico', kind: 'sfx', duration: 1.6, desc: 'Faíscas ascendentes' },
  { key: 'sfx-drumroll', name: 'Rufar de tambor', kind: 'sfx', duration: 1.6, desc: 'Tensão antes de revelar' },
];

const SR = 22050;
const midi = (n) => 440 * 2 ** ((n - 69) / 12);

function musicSamples(key) {
  const cfg = {
    'music-amanhecer': { dur: 16, bpm: 112, chords: [[60, 64, 67], [67, 71, 74], [69, 72, 76], [65, 69, 72]], style: 'pop', wave: 'triangle' },
    'music-chuva': { dur: 20, bpm: 72, chords: [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 55, 59]], style: 'ambient', wave: 'sine' },
    'music-neon': { dur: 16, bpm: 104, chords: [[57, 60, 64], [53, 57, 60], [50, 53, 57], [52, 55, 59]], style: 'synth', wave: 'sawtooth' },
    'music-festa': { dur: 14, bpm: 128, chords: [[60, 64, 67], [62, 65, 69], [60, 64, 67], [67, 71, 74]], style: 'party', wave: 'square' },
  }[key] || {};
  const dur = cfg.dur || 16;
  const n = Math.floor(dur * SR);
  const out = new Float32Array(n);
  const beat = 60 / (cfg.bpm || 100);
  const chordLen = beat * 4;
  const r = rng(key.length * 131 + 7);
  const osc = { sine: (p) => Math.sin(p), triangle: (p) => (2 / Math.PI) * Math.asin(Math.sin(p)), square: (p) => Math.sign(Math.sin(p)), sawtooth: (p) => 2 * ((p / (2 * Math.PI)) % 1) - 1 }[cfg.wave || 'sine'];

  const addEnvelope = (t0, len, freq, fn, amp, attack = 0.01, release = 0.08, detune = 0) => {
    const s0 = Math.max(0, Math.floor(t0 * SR));
    const s1 = Math.min(n, Math.floor((t0 + len) * SR));
    const w = 2 * Math.PI * (freq + detune) / SR;
    for (let i = s0; i < s1; i++) {
      const tt = (i - s0) / SR;
      let env = 1;
      if (tt < attack) env = tt / attack;
      const rem = (s1 - i) / SR;
      if (rem < release) env *= rem / release;
      out[i] += fn(w * i) * amp * env;
    }
  };
  const noiseHit = (t0, len, amp, decay = 18, lp = 0) => {
    const s0 = Math.floor(t0 * SR), s1 = Math.min(n, s0 + Math.floor(len * SR));
    let last = 0;
    for (let i = s0; i < s1; i++) {
      const tt = (i - s0) / SR;
      const white = r() * 2 - 1;
      last = lp ? last + lp * (white - last) : white;
      out[i] += last * amp * Math.exp(-decay * tt);
    }
  };

  const numChords = Math.ceil(dur / chordLen);
  for (let c = 0; c < numChords; c++) {
    const ch = cfg.chords[c % cfg.chords.length];
    const t0 = c * chordLen;
    // pad
    for (const note of ch) {
      addEnvelope(t0, chordLen, midi(note), osc, 0.055, 0.25, 0.4, 0.4);
      addEnvelope(t0, chordLen, midi(note), osc, 0.05, 0.25, 0.4, -0.4);
    }
    // baixo
    if (cfg.style !== 'ambient') {
      for (let b = 0; b < 4; b++) addEnvelope(t0 + b * beat, beat * 0.9, midi(ch[0] - 24), osc, 0.16, 0.01, 0.12);
    }
    // arpejo
    const steps = cfg.style === 'ambient' ? 4 : 8;
    for (let s = 0; s < steps; s++) {
      const note = ch[s % ch.length] + (s % 2 ? 12 : 0);
      if (cfg.style === 'ambient' && r() < 0.45) continue;
      addEnvelope(t0 + s * (chordLen / steps), (chordLen / steps) * 0.95, midi(note + 12), osc, cfg.style === 'ambient' ? 0.07 : 0.085, 0.008, 0.1);
    }
    // bateria
    if (cfg.style !== 'ambient') {
      for (let b = 0; b < 4; b++) {
        if (cfg.style === 'party' || cfg.style === 'pop') {
          noiseHit(t0 + b * beat, 0.16, 0.22, 26, 0.2);
          if (b % 2 === 1) noiseHit(t0 + b * beat, 0.1, 0.12, 40);
        } else {
          noiseHit(t0 + b * beat, 0.12, 0.14, 32, 0.3);
        }
      }
    }
  }
  // delay simples (efeito de ambiente) para estilos não-party
  if (cfg.style === 'ambient' || cfg.style === 'synth') {
    const d = Math.floor(SR * 0.28);
    for (let i = d; i < n; i++) out[i] += out[i - d] * 0.28;
  }
  // fade final
  const fade = Math.floor(SR * 0.6);
  for (let i = 0; i < fade; i++) out[n - 1 - i] *= i / fade;
  return { samples: out, dur };
}

function sfxSamples(key) {
  const r = rng(key.length * 977 + 3);
  const mk = (dur, fn) => {
    const n = Math.floor(dur * SR);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = fn(i / SR, dur);
    return { samples: out, dur };
  };
  const tone = (freq, amp, decay, t) => Math.sin(2 * Math.PI * freq * t) * amp * Math.exp(-decay * t);
  switch (key) {
    case 'sfx-whoosh':
      return mk(0.9, (t, d) => {
        const env = Math.sin(Math.PI * Math.min(1, t / d)) ** 2;
        const f = 300 + 7000 * (t / d) ** 2;
        return Math.sin(2 * Math.PI * f * t) * 0.3 * env * (0.6 + 0.4 * Math.sin(2 * Math.PI * 28 * t));
      });
    case 'sfx-ding':
      return mk(1.8, (t) => tone(1320, 0.5, 2.2, t) + tone(2640, 0.22, 3.5, t) + tone(1980, 0.2, 3, t));
    case 'sfx-pop':
      return mk(0.35, (t) => Math.sin(2 * Math.PI * (140 + 900 * Math.exp(-34 * t)) * t) * 0.6 * Math.exp(-16 * t));
    case 'sfx-chime':
      return mk(2.4, (t) => {
        let s = 0;
        [0, 0.28, 0.56, 0.84].forEach((off, i) => { if (t >= off) s += tone([1046, 1318, 1568, 2093][i], 0.38, 2.4, t - off); });
        return s;
      });
    case 'sfx-shutter':
      return mk(0.5, (t) => {
        let s = 0;
        [0, 0.09, 0.17].forEach((off) => { if (t >= off && t < off + 0.035) s += (r() * 2 - 1) * 0.7 * Math.exp(-90 * (t - off)); });
        return s;
      });
    case 'sfx-boom':
      return mk(1.6, (t) => Math.sin(2 * Math.PI * (48 + 55 * Math.exp(-7 * t)) * t) * 0.85 * Math.exp(-2.8 * t) + (r() * 2 - 1) * 0.18 * Math.exp(-16 * t));
    case 'sfx-sparkle':
      return mk(1.6, (t) => {
        let s = 0;
        for (let i = 0; i < 7; i++) { const off = i * 0.14; if (t >= off) s += tone(1800 + i * 520 + 200 * Math.sin(i), 0.16, 7, t - off); }
        return s;
      });
    case 'sfx-drumroll':
      return mk(1.6, (t, d) => {
        const env = Math.min(1, t / 0.3) * (t > d - 0.08 ? 0.3 : 1);
        const hits = Math.sin(2 * Math.PI * 19 * t) > 0.2 ? 1 : 0.25;
        return (r() * 2 - 1) * 0.35 * env * hits + Math.sin(2 * Math.PI * 110 * t) * 0.18 * env;
      });
    default:
      return mk(0.4, (t) => tone(880, 0.4, 8, t));
  }
}

/** Gera WAV (Blob) para uma chave de áudio de exemplo */
export function generateSampleWav(key) {
  const isMusic = key.startsWith('music-');
  const { samples, dur } = isMusic ? musicSamples(key) : sfxSamples(key);
  return { blob: encodeWav(samples, SR), duration: dur, sampleRate: SR };
}

export function encodeWav(samples, sampleRate = SR, channels = 1) {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2 * channels);
  const view = new DataView(buffer);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, 'RIFF'); view.setUint32(4, 36 + numSamples * 2 * channels, true); writeStr(8, 'WAVE');
  writeStr(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2 * channels, true);
  view.setUint16(32, 2 * channels, true); view.setUint16(34, 16, true);
  writeStr(36, 'data'); view.setUint32(40, numSamples * 2 * channels, true);
  let off = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    const v = s < 0 ? s * 0x8000 : s * 0x7fff;
    for (let c = 0; c < channels; c++) { view.setInt16(off, v, true); off += 2; }
  }
  return new Blob([view], { type: 'audio/wav' });
}

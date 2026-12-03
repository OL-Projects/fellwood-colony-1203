// FELLWOOD — a colony of seven.
// A complete, offline, keyboard-and-mouse colony sim: a top-down settlement of named colonists who
// haul, build, farm and sleep; resources with counts; a build menu over the map; a day/season clock;
// and a profit ledger. Static files only, no network, no libraries.

const Q = new URLSearchParams(location.search);
const SHOT = Q.get('shot') || 'play';
const SEED = Number(Q.get('seed') || 1) || 1;

const W = 1280, H = 720;
const COLS = 20, ROWS = 10, T = 56, OX = 80, OY = 112;

const canvas = document.getElementById('c');
const g = canvas.getContext('2d');

function fit() {
  const s = Math.min(window.innerWidth / W, window.innerHeight / H);
  document.getElementById('stage').style.transform = `scale(${s})`;
}
addEventListener('resize', fit);
fit();

// ---------- deterministic noise ----------
function mulberry(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry(SEED * 7919 + 13);
const simRand = mulberry(SEED * 977 + 3);   // the sim's own stream: seeded, so a shot frame is reproducible
const hash2 = (x, y) => {
  let h = Math.imul(x + 374761393, 668265263) ^ Math.imul(y + 1442695041, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// ---------- palette ----------
const P = {
  ink: '#0d0f0e',
  grass: '#35472f',
  grassLit: '#415737',
  grassDry: '#57603a',
  dirt: '#6a5638',
  dirtLit: '#7d6642',
  water: '#16333a',
  waterLit: '#245058',
  wood: '#6f5334',
  woodDark: '#4a3624',
  roof: '#3f3129',
  roofLit: '#5a4436',
  stone: '#7d8078',
  cream: '#efe6d2',
  creamDim: 'rgba(239,230,210,.55)',
  gold: '#e7c15a',
  copper: '#c98f52',
  red: '#c0574a',
  green: '#7fbf6e'
};

const BUILDINGS = [
  { id: 'hut', name: 'Hut', cost: { wood: 10 }, desc: 'Sleeps 2 colonists', w: 1, h: 1 },
  { id: 'farm', name: 'Farm plot', cost: { wood: 8, food: 2 }, desc: '+6 food each day', w: 2, h: 1 },
  { id: 'workshop', name: 'Workshop', cost: { wood: 15, stone: 5 }, desc: '+9 coin each day', w: 2, h: 2 },
  { id: 'well', name: 'Well', cost: { stone: 8 }, desc: 'Morale +8 colony-wide', w: 1, h: 1 },
  { id: 'store', name: 'Storehouse', cost: { wood: 12 }, desc: '+120 storage, faster hauling', w: 2, h: 2 }
];

const NAMES = ['Mira', 'Toma', 'Ilya', 'Sana', 'Pek', 'Rue', 'Ondrej'];
const ROLES = ['Builder', 'Farmer', 'Hauler', 'Cook', 'Woodcutter', 'Mason', 'Apprentice'];
const SKIN = ['#d8a878', '#c08a5e', '#e6bd93', '#a9734b', '#d9a273', '#bf8a63', '#e2b48a'];
const COAT = ['#c98f52', '#7fa3b8', '#b06b57', '#8fae7b', '#a487b8', '#c7b06a', '#7f8f9e'];

// ---------- world ----------
const world = {
  day: 34,
  season: 'Late autumn',
  hour: 15, minute: 40,
  paused: false,
  coin: 428, wood: 76, food: 132, stone: 41,
  morale: 72,
  income: { farm: 72, workshop: 306, trade: 94 },
  expense: { wages: 210, seed: 58, upkeep: 34 },
  selected: 0,
  build: false,
  buildIndex: 2,
  hover: null,
  particles: []
};

const buildings = [
  { type: 'hut', x: 3, y: 2 },
  { type: 'hut', x: 5, y: 2 },
  { type: 'hut', x: 13, y: 2 },
  { type: 'store', x: 8, y: 1 },
  { type: 'farm', x: 3, y: 6 },
  { type: 'farm', x: 6, y: 6 },
  { type: 'farm', x: 15, y: 6 },
  { type: 'workshop', x: 11, y: 6 },
  { type: 'well', x: 9, y: 4 }
];

const plots = [
  { x: 2, y: 2, w: 1, h: 1 }, { x: 4, y: 2, w: 1, h: 1 }, { x: 6, y: 2, w: 1, h: 1 },
  { x: 12, y: 2, w: 1, h: 1 }, { x: 14, y: 2, w: 1, h: 1 },
  { x: 2, y: 4, w: 1, h: 1 }, { x: 7, y: 4, w: 1, h: 1 }, { x: 11, y: 3, w: 1, h: 1 },
  { x: 2, y: 8, w: 2, h: 1 }, { x: 8, y: 8, w: 2, h: 1 }, { x: 12, y: 8, w: 2, h: 1 }
];

const colonists = [
  { name: 'Mira', role: 'Builder', x: 9.1, y: 5.2, task: 'Framing the storehouse', state: 'work', phase: 0.2, carry: 'plank' },
  { name: 'Toma', role: 'Farmer', x: 4.2, y: 6.9, task: 'Sowing the north field', state: 'work', phase: 1.1, carry: 'seed' },
  { name: 'Ilya', role: 'Hauler', x: 9.8, y: 4.6, task: 'Hauling stone to the well', state: 'walk', phase: 2.2, carry: 'stone' },
  { name: 'Sana', role: 'Cook', x: 8.4, y: 2.2, task: 'Cooking supper', state: 'work', phase: 0.7, carry: null },
  { name: 'Pek', role: 'Woodcutter', x: 16.4, y: 3.4, task: 'Felling an oak', state: 'work', phase: 1.7, carry: 'axe' },
  { name: 'Rue', role: 'Mason', x: 12.6, y: 7.4, task: 'Cutting stone for the workshop', state: 'work', phase: 2.9, carry: 'hammer' },
  { name: 'Ondrej', role: 'Apprentice', x: 6.6, y: 3.1, task: 'Carrying water', state: 'walk', phase: 0.4, carry: 'water' }
];

function tileAt(tx, ty) {
  if (tx >= 15 && ty <= 2) return 'water';
  if (ty === 5) return 'path';
  if (tx === 9) return 'path';
  if (ty === 9) return 'path';
  return 'grass';
}

function px(tx, ty) { return { x: OX + tx * T, y: OY + ty * T }; }

// ---------- helpers ----------
function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}
function shadow(ctx, x, y, rx, ry, a) {
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
function label(ctx, text, x, y, size, color, font, align) {
  ctx.font = `${size}px ${font || 'ui-sans-serif, -apple-system, "Helvetica Neue", Arial, sans-serif'}`;
  ctx.fillStyle = color;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, x, y);
}
function money(n) { return n.toLocaleString('en-US'); }

// ---------- ground ----------
function drawGround(ctx, t) {
  const grad = ctx.createLinearGradient(0, OY - 20, 0, OY + ROWS * T + 40);
  grad.addColorStop(0, '#33452f');
  grad.addColorStop(0.55, '#374a31');
  grad.addColorStop(1, '#2c3d31');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  for (let ty = 0; ty < ROWS; ty++) {
    for (let tx = 0; tx < COLS; tx++) {
      const p = px(tx, ty);
      const kind = tileAt(tx, ty);
      const n = hash2(tx, ty);
      if (kind === 'water') {
        const wg = ctx.createLinearGradient(p.x, p.y, p.x, p.y + T);
        wg.addColorStop(0, '#1b3c43');
        wg.addColorStop(1, '#123037');
        ctx.fillStyle = wg;
        ctx.fillRect(p.x, p.y, T, T);
        ctx.globalAlpha = 0.18;
        ctx.strokeStyle = '#8fd2d8';
        ctx.lineWidth = 1.5;
        for (let i = 0; i < 2; i++) {
          const yy = p.y + 16 + i * 16 + Math.sin(t * 0.8 + tx + i) * 2;
          ctx.beginPath();
          ctx.moveTo(p.x + 8 + i * 6, yy);
          ctx.bezierCurveTo(p.x + 22, yy - 4, p.x + 34, yy + 4, p.x + 48, yy);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      } else if (kind === 'path') {
        ctx.fillStyle = n > 0.5 ? P.dirt : P.dirtLit;
        ctx.globalAlpha = 0.92;
        ctx.fillRect(p.x, p.y, T, T);
        ctx.globalAlpha = 0.14;
        for (let i = 0; i < 5; i++) {
          const rx = p.x + hash2(tx * 7 + i, ty) * T;
          const ry = p.y + hash2(tx, ty * 5 + i) * T;
          ctx.fillStyle = '#2b2218';
          ctx.beginPath(); ctx.arc(rx, ry, 1.6, 0, 7); ctx.fill();
        }
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = n > 0.72 ? P.grassLit : (n < 0.14 ? '#26352a' : P.grass);
        ctx.fillRect(p.x, p.y, T, T);
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = n > 0.6 ? '#4b6242' : '#3a4c37';
        ctx.lineWidth = 1;
        for (let i = 0; i < 4; i++) {
          const bx = p.x + hash2(tx * 3 + i, ty * 11) * T;
          const by = p.y + hash2(tx * 13, ty * 3 + i) * T;
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + 1.5, by - 4 - hash2(i, tx) * 3);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
    }
  }
  // soft edge mask so the settlement sits in the dark
  const vg = ctx.createRadialGradient(W / 2, H * 0.52, 180, W / 2, H * 0.52, 820);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,.34)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
}

function treePositions() {
  const out = [];
  const r = mulberry(SEED * 31 + 5);
  for (let i = 0; i < 90; i++) {
    const tx = r() * COLS, ty = r() * ROWS;
    const kind = tileAt(Math.floor(tx), Math.floor(ty));
    if (kind !== 'grass') continue;
    let nearBuilding = false;
    for (const b of buildings) {
      const bw = BUILDINGS.find(x => x.id === b.type).w;
      if (tx > b.x - 1.2 && tx < b.x + bw + 0.2 && ty > b.y - 1.2 && ty < b.y + 1.2) nearBuilding = true;
    }
    for (const p of plots) if (tx > p.x - 0.8 && tx < p.x + p.w + 0.2 && ty > p.y - 0.8 && ty < p.y + p.h + 0.2) nearBuilding = true;
    if (nearBuilding) continue;
    out.push({ x: OX + tx * T, y: OY + ty * T, s: 0.75 + r() * 0.55, ysort: OY + ty * T });
  }
  return out;
}
const trees = treePositions();

function drawTree(ctx, tr, t) {
  const s = tr.s;
  shadow(ctx, tr.x, tr.y + 6 * s, 17 * s, 7 * s, 0.28);
  ctx.fillStyle = '#3b2c1f';
  ctx.fillRect(tr.x - 2.2 * s, tr.y - 26 * s, 4.4 * s, 26 * s);
  const sway = Math.sin(t * 0.6 + tr.x * 0.01) * 1.5 * s;
  const blobs = [
    [0, -40, 20, '#2f4a33'], [-12, -30, 14, '#35543a'], [12, -32, 13, '#2b442f'],
    [0, -52, 13, '#3d5f41'], [-6, -44, 10, '#436843']
  ];
  for (const [dx, dy, rad, col] of blobs) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(tr.x + dx * s + sway, tr.y + dy * s, rad * s, 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 0.25;
  ctx.fillStyle = '#9fca82';
  ctx.beginPath();
  ctx.arc(tr.x - 7 * s + sway, tr.y - 50 * s, 7 * s, 0, 7);
  ctx.fill();
  ctx.globalAlpha = 1;
}

// ---------- buildings ----------
function drawBuilding(ctx, b, t) {
  const def = BUILDINGS.find(x => x.id === b.type);
  const p = px(b.x, b.y);
  const w = def.w * T, h = def.h * T;
  const cx = p.x + w / 2, base = p.y + h;

  if (b.type === 'farm') {
    ctx.save();
    ctx.fillStyle = '#453520';
    rr(ctx, p.x + 3, p.y + 10, w - 6, h - 16, 6); ctx.fill();
    for (let i = 0; i < 4; i++) {
      const yy = p.y + 16 + i * 10;
      ctx.fillStyle = i % 2 ? '#6a4d26' : '#57401f';
      ctx.fillRect(p.x + 6, yy, w - 12, 5);
      ctx.fillStyle = '#8fae55';
      for (let k = 0; k < (w - 16) / 12; k++) {
        const xx = p.x + 10 + k * 12;
        ctx.beginPath();
        ctx.ellipse(xx, yy - 2, 2.6, 4.4, 0.3, 0, 7);
        ctx.fill();
      }
    }
    ctx.restore();
    label(ctx, 'farm', p.x + w / 2, base - 2, 10, 'rgba(239,230,210,.35)', undefined, 'center');
    return;
  }

  shadow(ctx, cx, base - 4, w * 0.44, h * 0.16, 0.32);

  if (b.type === 'well') {
    ctx.fillStyle = '#5e6159';
    ctx.beginPath(); ctx.ellipse(cx, base - 14, 18, 9, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#2a3336';
    ctx.beginPath(); ctx.ellipse(cx, base - 15, 12, 6, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#6f5334'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(cx - 14, base - 15); ctx.lineTo(cx - 14, base - 40); ctx.lineTo(cx + 14, base - 40); ctx.lineTo(cx + 14, base - 15); ctx.stroke();
    ctx.fillStyle = '#4a3624';
    ctx.beginPath(); ctx.moveTo(cx - 18, base - 40); ctx.lineTo(cx, base - 52); ctx.lineTo(cx + 18, base - 40); ctx.closePath(); ctx.fill();
    return;
  }

  // body
  const bodyH = h * 0.52;
  const bg = ctx.createLinearGradient(p.x, base - bodyH, p.x, base);
  bg.addColorStop(0, '#7a5c3b');
  bg.addColorStop(1, '#5c442b');
  ctx.fillStyle = bg;
  rr(ctx, p.x + 8, base - bodyH - 6, w - 16, bodyH, 3);
  ctx.fill();
  // timber frame
  ctx.strokeStyle = 'rgba(43,30,19,.55)';
  ctx.lineWidth = 2;
  for (let i = 1; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(p.x + 8 + ((w - 16) / 3) * i, base - bodyH - 6);
    ctx.lineTo(p.x + 8 + ((w - 16) / 3) * i, base);
    ctx.stroke();
  }
  // roof
  const roofH = h * 0.5;
  const rg = ctx.createLinearGradient(p.x, base - bodyH - roofH, p.x, base - bodyH);
  rg.addColorStop(0, '#6b4f3c');
  rg.addColorStop(1, '#3a2b22');
  ctx.fillStyle = rg;
  ctx.beginPath();
  ctx.moveTo(p.x + 2, base - bodyH - 4);
  ctx.lineTo(cx, base - bodyH - roofH - 8);
  ctx.lineTo(p.x + w - 2, base - bodyH - 4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(20,14,10,.6)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  if (b.type === 'workshop') {
    // chimney with smoke
    ctx.fillStyle = '#5a5148';
    ctx.fillRect(p.x + w - 26, base - bodyH - 34, 10, 30);
    ctx.globalAlpha = 0.14;
    for (let i = 0; i < 3; i++) {
      const yy = base - bodyH - 40 - i * 14 - ((t * 8) % 14);
      ctx.fillStyle = '#cfc8ba';
      ctx.beginPath(); ctx.arc(p.x + w - 21 + Math.sin(t + i) * 5, yy, 7 + i * 3, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  if (b.type === 'store') {
    ctx.fillStyle = '#6f5334';
    rr(ctx, p.x + 10, base - 16, w - 20, 14, 2); ctx.fill();
    ctx.fillStyle = '#8a6a43';
    for (let i = 0; i < 4; i++) ctx.fillRect(p.x + 14 + i * 12, base - 14, 6, 10);
  }
  // door + windows
  ctx.fillStyle = '#2c2118';
  rr(ctx, cx - 7, base - 22, 14, 18, 2); ctx.fill();
  const lit = world.hour >= 18 || world.hour < 7;
  ctx.fillStyle = lit ? 'rgba(255,196,110,.95)' : 'rgba(214,190,150,.35)';
  ctx.fillRect(cx - 22, base - bodyH + 2, 7, 7);
  ctx.fillRect(cx + 15, base - bodyH + 2, 7, 7);
  if (lit) {
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#ffbf6b';
    ctx.beginPath(); ctx.arc(cx, base - bodyH, 46, 0, 7); ctx.fill();
    ctx.restore();
  }
}

// ---------- colonists ----------
function drawColonist(ctx, c, t, selected) {
  const x = OX + c.x * T, y = OY + c.y * T;
  const bob = c.state === 'work' ? Math.sin(t * 8 + c.phase * 3) * 1.2 : Math.abs(Math.sin(t * 6 + c.phase)) * 1.6;
  shadow(ctx, x, y + 2, 9, 3.5, 0.35);

  if (selected) {
    ctx.save();
    ctx.strokeStyle = 'rgba(231,193,90,.95)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(x, y + 2, 15, 6.5, 0, 0, 7); ctx.stroke();
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = P.gold;
    ctx.beginPath(); ctx.ellipse(x, y + 2, 15, 6.5, 0, 0, 7); ctx.fill();
    ctx.restore();
  }

  const i = NAMES.indexOf(c.name);
  const coat = COAT[i % COAT.length];
  const skin = SKIN[i % SKIN.length];

  // legs
  ctx.fillStyle = '#3a3128';
  const legSwing = c.state === 'walk' ? Math.sin(t * 9 + c.phase * 5) * 3 : 0;
  ctx.fillRect(x - 4, y - 12 + bob, 3.2, 11);
  ctx.fillRect(x + 0.8 + legSwing, y - 12 + bob, 3.2, 11);

  // torso
  ctx.fillStyle = coat;
  rr(ctx, x - 6, y - 26 + bob, 12, 16, 4);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.13)';
  rr(ctx, x - 6, y - 26 + bob, 12, 5, 3);
  ctx.fill();

  // head
  ctx.fillStyle = skin;
  ctx.beginPath(); ctx.arc(x, y - 31 + bob, 5.4, 0, 7); ctx.fill();
  ctx.fillStyle = '#2a2019';
  ctx.beginPath(); ctx.arc(x, y - 33 + bob, 5.2, Math.PI, 0); ctx.fill();

  // carried item / tool
  if (c.carry === 'plank') {
    ctx.fillStyle = '#a67c4d';
    ctx.fillRect(x + 6, y - 24 + bob, 14, 3.4);
  } else if (c.carry === 'stone') {
    ctx.fillStyle = '#8b8d85';
    rr(ctx, x + 5, y - 22 + bob, 9, 8, 2); ctx.fill();
  } else if (c.carry === 'seed') {
    ctx.fillStyle = '#c2b06a';
    ctx.beginPath(); ctx.arc(x + 8, y - 20 + bob, 3.4, 0, 7); ctx.fill();
  } else if (c.carry === 'water') {
    ctx.fillStyle = '#7fa3b8';
    rr(ctx, x + 5, y - 22 + bob, 8, 9, 2); ctx.fill();
  } else if (c.carry === 'axe' || c.carry === 'hammer') {
    const swing = c.state === 'work' ? Math.sin(t * 9 + c.phase * 4) * 0.9 : 0;
    ctx.save();
    ctx.translate(x + 6, y - 22 + bob);
    ctx.rotate(-0.5 + swing);
    ctx.fillStyle = '#7a5a36';
    ctx.fillRect(0, -1.5, 14, 3);
    ctx.fillStyle = '#9aa0a0';
    ctx.fillRect(12, -4, 5, 8);
    ctx.restore();
  }

  // name chip
  ctx.save();
  ctx.font = '600 10px ui-sans-serif, -apple-system, "Helvetica Neue", Arial, sans-serif';
  const tw = ctx.measureText(c.name).width;
  ctx.globalAlpha = selected ? 0.95 : 0.62;
  ctx.fillStyle = 'rgba(10,12,11,.72)';
  rr(ctx, x - tw / 2 - 5, y - 50 + bob, tw + 10, 14, 7);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = selected ? P.cream : 'rgba(239,230,210,.82)';
  ctx.textAlign = 'center';
  ctx.fillText(c.name, x, y - 39 + bob);
  ctx.restore();

  // work progress arc
  if (c.state === 'work') {
    const prog = (Math.sin(t * 0.9 + c.phase) + 1) / 2;
    ctx.save();
    ctx.strokeStyle = 'rgba(231,193,90,.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y + 6, 11, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

// ---------- HUD ----------
function drawHUD(ctx, t) {
  const hg = ctx.createLinearGradient(0, 0, 0, 132);
  hg.addColorStop(0, 'rgba(9,11,10,.96)');
  hg.addColorStop(1, 'rgba(9,11,10,0)');
  ctx.fillStyle = hg;
  ctx.fillRect(0, 0, W, 132);

  // crest
  ctx.save();
  ctx.translate(48, 46);
  ctx.fillStyle = 'rgba(231,193,90,.14)';
  ctx.beginPath(); ctx.arc(0, 0, 20, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(231,193,90,.7)'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.arc(0, 0, 20, 0, 7); ctx.stroke();
  ctx.fillStyle = P.gold;
  ctx.beginPath();
  ctx.moveTo(0, -11); ctx.lineTo(4, -2); ctx.lineTo(13, 0); ctx.lineTo(4, 3);
  ctx.lineTo(0, 12); ctx.lineTo(-4, 3); ctx.lineTo(-13, 0); ctx.lineTo(-4, -2);
  ctx.closePath(); ctx.fill();
  ctx.restore();

  label(ctx, 'FELLWOOD', 80, 40, 21, P.cream, 'Georgia, "Times New Roman", serif');
  label(ctx, `Day ${world.day}  ·  ${world.season}`, 81, 59, 11.5, P.creamDim);

  // resource chips
  const chips = [
    { k: 'wood', v: world.wood, col: '#b08850' },
    { k: 'food', v: world.food, col: '#8fae5a' },
    { k: 'stone', v: world.stone, col: '#9aa0a0' },
    { k: 'coin', v: world.coin, col: P.gold }
  ];
  let cx = 420;
  for (const ch of chips) {
    ctx.fillStyle = 'rgba(255,255,255,.055)';
    rr(ctx, cx, 24, 118, 44, 10); ctx.fill();
    ctx.fillStyle = ch.col;
    ctx.beginPath(); ctx.arc(cx + 22, 46, 9, 0, 7); ctx.fill();
    // icon glyph
    ctx.fillStyle = 'rgba(0,0,0,.45)';
    if (ch.k === 'wood') { ctx.fillRect(cx + 18, 42, 8, 3); ctx.fillRect(cx + 18, 47, 8, 3); }
    if (ch.k === 'food') { ctx.beginPath(); ctx.ellipse(cx + 22, 46, 4, 6, 0.5, 0, 7); ctx.fill(); }
    if (ch.k === 'stone') { ctx.beginPath(); ctx.moveTo(cx + 22, 40); ctx.lineTo(cx + 28, 48); ctx.lineTo(cx + 22, 52); ctx.lineTo(cx + 16, 48); ctx.closePath(); ctx.fill(); }
    if (ch.k === 'coin') { ctx.font = '700 11px Georgia'; ctx.textAlign = 'center'; ctx.fillText('¢', cx + 22, 50); }
    label(ctx, ch.k, cx + 40, 41, 9.5, 'rgba(239,230,210,.45)');
    label(ctx, money(ch.v), cx + 40, 58, 16, P.cream, '600 16px ui-sans-serif, -apple-system, Arial');
    cx += 128;
  }

  // clock
  const cxp = 1112, cyp = 46;
  ctx.save();
  ctx.strokeStyle = 'rgba(239,230,210,.22)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cxp, cyp, 24, 0, 7); ctx.stroke();
  ctx.strokeStyle = 'rgba(239,230,210,.12)';
  ctx.beginPath(); ctx.arc(cxp, cyp, 18, 0, 7); ctx.stroke();
  const ang = ((world.hour + world.minute / 60) / 24) * Math.PI * 2 - Math.PI / 2;
  ctx.strokeStyle = P.gold; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(cxp, cyp); ctx.lineTo(cxp + Math.cos(ang) * 16, cyp + Math.sin(ang) * 16); ctx.stroke();
  ctx.fillStyle = P.gold;
  ctx.beginPath(); ctx.arc(cxp, cyp, 2.6, 0, 7); ctx.fill();
  ctx.restore();
  const hh = String(world.hour).padStart(2, '0'), mm = String(world.minute).padStart(2, '0');
  label(ctx, `${hh}:${mm}`, 1112, 98, 12, P.creamDim, undefined, 'center');

  label(ctx, '7 colonists', 1240, 44, 12, P.creamDim, undefined, 'right');
  label(ctx, `morale ${world.morale}`, 1240, 62, 12, world.morale > 65 ? P.green : P.copper, undefined, 'right');

  if (world.paused) {
    ctx.fillStyle = 'rgba(231,193,90,.12)';
    rr(ctx, 596, 92, 88, 24, 12); ctx.fill();
    label(ctx, 'PAUSED', 640, 108, 10.5, P.gold, undefined, 'center');
  }
}

function drawSelectionPanel(ctx) {
  const c = colonists[world.selected];
  if (!c) return;
  const x = 986, y = 148, w = 244, h = 196;
  ctx.save();
  ctx.fillStyle = 'rgba(12,15,13,.9)';
  rr(ctx, x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(239,230,210,.09)'; ctx.lineWidth = 1;
  rr(ctx, x, y, w, h, 14); ctx.stroke();

  const i = NAMES.indexOf(c.name);
  ctx.fillStyle = COAT[i % COAT.length];
  ctx.beginPath(); ctx.arc(x + 36, y + 40, 22, 0, 7); ctx.fill();
  ctx.fillStyle = SKIN[i % SKIN.length];
  ctx.beginPath(); ctx.arc(x + 36, y + 36, 11, 0, 7); ctx.fill();
  ctx.fillStyle = '#2a2019';
  ctx.beginPath(); ctx.arc(x + 36, y + 33, 11, Math.PI, 0); ctx.fill();

  label(ctx, c.name, x + 68, y + 34, 17, P.cream, '600 17px ui-sans-serif, -apple-system, Arial');
  label(ctx, c.role, x + 68, y + 52, 11.5, P.creamDim);
  label(ctx, c.task, x + 18, y + 82, 11.5, 'rgba(239,230,210,.8)');

  const bars = [
    ['rest', 0.78, P.gold], ['food', 0.64, P.green], ['spirit', 0.86, '#7fa3b8']
  ];
  let by = y + 102;
  for (const [name, v, col] of bars) {
    label(ctx, name, x + 18, by + 8, 9.5, 'rgba(239,230,210,.45)');
    ctx.fillStyle = 'rgba(255,255,255,.08)';
    rr(ctx, x + 66, by, 120, 6, 3); ctx.fill();
    ctx.fillStyle = col;
    rr(ctx, x + 66, by, 120 * v, 6, 3); ctx.fill();
    by += 20;
  }
  ctx.fillStyle = 'rgba(255,255,255,.05)';
  rr(ctx, x + 16, y + 164, w - 32, 22, 8); ctx.fill();
  label(ctx, 'Click a colonist to switch', x + w / 2, y + 179, 10, 'rgba(239,230,210,.42)', undefined, 'center');
  ctx.restore();
}

function drawBuildMenu(ctx, t) {
  const x = 60, y = 592, w = 1160, h = 108;
  ctx.save();
  ctx.fillStyle = 'rgba(11,14,12,.94)';
  rr(ctx, x, y, w, h, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(231,193,90,.22)'; ctx.lineWidth = 1;
  rr(ctx, x, y, w, h, 16); ctx.stroke();
  label(ctx, 'BUILD', x + 24, y + 30, 10.5, P.gold, '700 10.5px ui-sans-serif, Arial');
  label(ctx, 'pick one, then click a dashed plot', x + 24, y + 50, 10.5, 'rgba(239,230,210,.4)');

  let cx = x + 220;
  for (let i = 0; i < BUILDINGS.length; i++) {
    const b = BUILDINGS[i];
    const sel = i === world.buildIndex;
    const cw = 178, ch = 76;
    ctx.fillStyle = sel ? 'rgba(231,193,90,.14)' : 'rgba(255,255,255,.045)';
    rr(ctx, cx, y + 16, cw, ch, 10); ctx.fill();
    if (sel) {
      ctx.strokeStyle = 'rgba(231,193,90,.8)'; ctx.lineWidth = 1.6;
      rr(ctx, cx, y + 16, cw, ch, 10); ctx.stroke();
    }
    // icon
    ctx.save();
    ctx.translate(cx + 26, y + 54);
    ctx.fillStyle = sel ? P.gold : 'rgba(239,230,210,.55)';
    if (b.id === 'hut') { ctx.fillRect(-9, -6, 18, 12); ctx.beginPath(); ctx.moveTo(-12, -6); ctx.lineTo(0, -16); ctx.lineTo(12, -6); ctx.closePath(); ctx.fill(); }
    if (b.id === 'farm') { for (let k = 0; k < 3; k++) ctx.fillRect(-10, -8 + k * 6, 20, 2.6); }
    if (b.id === 'workshop') { ctx.fillRect(-10, -4, 20, 10); ctx.fillRect(-4, -12, 5, 9); }
    if (b.id === 'well') { ctx.beginPath(); ctx.ellipse(0, 4, 9, 4, 0, 0, 7); ctx.fill(); ctx.fillRect(-9, -8, 3, 12); ctx.fillRect(6, -8, 3, 12); ctx.fillRect(-9, -9, 18, 2.5); }
    if (b.id === 'store') { ctx.fillRect(-10, -6, 20, 12); ctx.fillStyle = 'rgba(0,0,0,.35)'; for (let k = 0; k < 3; k++) ctx.fillRect(-8 + k * 6, -4, 4, 8); }
    ctx.restore();

    label(ctx, b.name, cx + 46, y + 40, 12.5, P.cream, '600 12.5px ui-sans-serif, Arial');
    let costText = Object.entries(b.cost).map(([k, v]) => `${v} ${k}`).join(' · ');
    label(ctx, costText, cx + 46, y + 57, 9.5, 'rgba(239,230,210,.5)');
    label(ctx, b.desc, cx + 46, y + 72, 9.5, 'rgba(239,230,210,.36)');
    label(ctx, String(i + 1), cx + cw - 14, y + 30, 10, 'rgba(239,230,210,.3)', undefined, 'right');
    cx += cw + 12;
  }
  ctx.restore();
}

function drawLedger(ctx) {
  const x = 300, y = 116, w = 680, h = 448;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,.42)';
  ctx.fillRect(0, 0, W, H);
  const bg = ctx.createLinearGradient(x, y, x, y + h);
  bg.addColorStop(0, '#20261f');
  bg.addColorStop(1, '#171d16');
  ctx.fillStyle = bg;
  rr(ctx, x, y, w, h, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(231,193,90,.25)'; ctx.lineWidth = 1;
  rr(ctx, x, y, w, h, 18); ctx.stroke();

  label(ctx, 'LEDGER', x + 32, y + 44, 10.5, P.gold, '700 10.5px ui-sans-serif, Arial');
  label(ctx, `Day ${world.day} · ${world.season}`, x + 32, y + 72, 22, P.cream, 'Georgia, serif');
  label(ctx, 'season to date', x + w - 32, y + 44, 10.5, 'rgba(239,230,210,.4)', undefined, 'right');

  const inc = Object.values(world.income).reduce((a, b) => a + b, 0);
  const exp = Object.values(world.expense).reduce((a, b) => a + b, 0);
  const net = inc - exp;

  let ry = y + 112;
  label(ctx, 'INCOME', x + 32, ry, 9.5, 'rgba(239,230,210,.4)', '700 9.5px ui-sans-serif, Arial');
  ry += 26;
  for (const [k, v] of Object.entries(world.income)) {
    const name = k === 'farm' ? 'Farm produce' : k === 'workshop' ? 'Workshop goods' : 'Trade with the valley';
    label(ctx, name, x + 32, ry, 13, 'rgba(239,230,210,.85)');
    label(ctx, `+${money(v)}`, x + 420, ry, 13, P.green, '600 13px ui-sans-serif, Arial', 'right');
    ry += 24;
  }
  ry += 8;
  label(ctx, 'COSTS', x + 32, ry, 9.5, 'rgba(239,230,210,.4)', '700 9.5px ui-sans-serif, Arial');
  ry += 26;
  for (const [k, v] of Object.entries(world.expense)) {
    const name = k === 'wages' ? 'Wages' : k === 'seed' ? 'Seed & tools' : 'Upkeep';
    label(ctx, name, x + 32, ry, 13, 'rgba(239,230,210,.85)');
    label(ctx, `−${money(v)}`, x + 420, ry, 13, P.red, '600 13px ui-sans-serif, Arial', 'right');
    ry += 24;
  }

  // divider
  ctx.strokeStyle = 'rgba(239,230,210,.12)';
  ctx.beginPath(); ctx.moveTo(x + 32, ry + 8); ctx.lineTo(x + 448, ry + 8); ctx.stroke();

  label(ctx, 'Net this season', x + 32, ry + 36, 14, 'rgba(239,230,210,.75)');
  label(ctx, `${net >= 0 ? '+' : ''}${money(net)} coin`, x + 448, ry + 38, 20, net >= 0 ? P.gold : P.red, '600 20px ui-sans-serif, Arial', 'right');

  // treasury card
  const tx = x + 480, ty = y + 96, tw = 168, th = 300;
  ctx.fillStyle = 'rgba(255,255,255,.04)';
  rr(ctx, tx, ty, tw, th, 12); ctx.fill();
  label(ctx, 'TREASURY', tx + 16, ty + 26, 9.5, 'rgba(239,230,210,.4)', '700 9.5px ui-sans-serif, Arial');
  label(ctx, money(world.coin), tx + 16, ty + 62, 30, P.cream, '600 30px ui-sans-serif, Arial');
  label(ctx, 'coin on hand', tx + 16, ty + 80, 10, 'rgba(239,230,210,.4)');

  // sparkline
  const sx = tx + 16, sy = ty + 116, sw = tw - 32, sh = 84;
  ctx.strokeStyle = 'rgba(231,193,90,.8)'; ctx.lineWidth = 2;
  ctx.beginPath();
  const pts = [0.18, 0.26, 0.22, 0.34, 0.31, 0.42, 0.4, 0.52, 0.5, 0.62, 0.7, 0.66, 0.78, 0.86];
  for (let i = 0; i < pts.length; i++) {
    const px2 = sx + (i / (pts.length - 1)) * sw;
    const py2 = sy + sh - pts[i] * sh;
    if (i === 0) ctx.moveTo(px2, py2); else ctx.lineTo(px2, py2);
  }
  ctx.stroke();
  ctx.globalAlpha = 0.14;
  ctx.lineTo(sx + sw, sy + sh); ctx.lineTo(sx, sy + sh); ctx.closePath();
  ctx.fillStyle = P.gold; ctx.fill();
  ctx.globalAlpha = 1;

  // per-day bars
  const bx = tx + 16, by2 = ty + 230, bw = tw - 32;
  label(ctx, 'Profit by day', bx, by2 - 10, 9.5, 'rgba(239,230,210,.4)');
  const days = [0.35, 0.55, 0.4, 0.72, 0.61, 0.85, 0.7];
  for (let i = 0; i < days.length; i++) {
    const bwid = bw / days.length;
    ctx.fillStyle = i === days.length - 1 ? P.gold : 'rgba(231,193,90,.35)';
    const bh = days[i] * 44;
    rr(ctx, bx + i * bwid + 3, by2 + 44 - bh, bwid - 8, bh, 3); ctx.fill();
  }
  ctx.restore();
}

function drawTitle(ctx, t) {
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#14181a');
  sky.addColorStop(0.45, '#20251f');
  sky.addColorStop(1, '#0d100e');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // moon glow
  const mg = ctx.createRadialGradient(980, 150, 10, 980, 150, 260);
  mg.addColorStop(0, 'rgba(226,214,180,.22)');
  mg.addColorStop(1, 'rgba(226,214,180,0)');
  ctx.fillStyle = mg;
  ctx.fillRect(600, 0, 680, 420);
  ctx.fillStyle = 'rgba(238,231,208,.9)';
  ctx.beginPath(); ctx.arc(980, 150, 26, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(238,231,208,.12)';
  ctx.beginPath(); ctx.arc(980, 150, 44, 0, 7); ctx.fill();

  // horizon hills
  ctx.fillStyle = '#161c18';
  ctx.beginPath();
  ctx.moveTo(0, 520);
  ctx.bezierCurveTo(220, 470, 420, 540, 640, 500);
  ctx.bezierCurveTo(860, 460, 1080, 530, 1280, 486);
  ctx.lineTo(1280, 720); ctx.lineTo(0, 720); ctx.closePath(); ctx.fill();

  // huts silhouette
  ctx.fillStyle = '#0e1210';
  const huts = [[300, 560, 1.1], [420, 578, 0.9], [560, 552, 1.3], [760, 572, 0.95]];
  for (const [hx, hy, s] of huts) {
    ctx.fillRect(hx - 34 * s, hy - 40 * s, 68 * s, 40 * s);
    ctx.beginPath();
    ctx.moveTo(hx - 44 * s, hy - 40 * s);
    ctx.lineTo(hx, hy - 78 * s);
    ctx.lineTo(hx + 44 * s, hy - 40 * s);
    ctx.closePath(); ctx.fill();
    // window
    ctx.fillStyle = 'rgba(255,190,110,.85)';
    ctx.fillRect(hx - 8 * s, hy - 28 * s, 12 * s, 10 * s);
    ctx.fillStyle = '#0e1210';
  }
  // fire
  const fx = 660, fy = 600;
  const fg = ctx.createRadialGradient(fx, fy, 4, fx, fy, 130);
  fg.addColorStop(0, 'rgba(255,170,80,.55)');
  fg.addColorStop(1, 'rgba(255,170,80,0)');
  ctx.fillStyle = fg;
  ctx.fillRect(fx - 140, fy - 140, 280, 280);
  ctx.fillStyle = '#ffb457';
  ctx.beginPath();
  ctx.moveTo(fx - 10, fy + 8);
  ctx.quadraticCurveTo(fx - 2, fy - 22, fx + 3, fy - 8);
  ctx.quadraticCurveTo(fx + 12, fy - 26, fx + 11, fy + 8);
  ctx.closePath(); ctx.fill();

  // foreground trees
  ctx.fillStyle = '#0a0d0b';
  for (const [tx2, ts] of [[120, 1.6], [1160, 1.5], [1040, 1.1], [220, 1.0]]) {
    ctx.fillRect(tx2 - 5 * ts, 560, 10 * ts, 160);
    ctx.beginPath(); ctx.arc(tx2, 552, 46 * ts, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(tx2 - 30 * ts, 578, 32 * ts, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(tx2 + 32 * ts, 576, 34 * ts, 0, 7); ctx.fill();
  }

  // title
  ctx.textAlign = 'center';
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.85)';
  ctx.shadowBlur = 30;
  label(ctx, 'FELLWOOD', W / 2, 262, 92, P.cream, 'Georgia, "Times New Roman", serif', 'center');
  ctx.restore();
  label(ctx, 'a colony of seven', W / 2, 306, 20, 'rgba(239,230,210,.62)', 'Georgia, serif', 'center');

  ctx.strokeStyle = 'rgba(231,193,90,.55)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(W / 2 - 90, 330); ctx.lineTo(W / 2 + 90, 330); ctx.stroke();
  ctx.fillStyle = P.gold;
  ctx.beginPath();
  ctx.moveTo(W / 2, 324); ctx.lineTo(W / 2 + 6, 330); ctx.lineTo(W / 2, 336); ctx.lineTo(W / 2 - 6, 330);
  ctx.closePath(); ctx.fill();

  const pulse = 0.55 + Math.sin(t * 2) * 0.25;
  ctx.fillStyle = `rgba(239,230,210,${pulse})`;
  ctx.font = '13px ui-sans-serif, -apple-system, Arial';
  ctx.fillText('click to found your settlement', W / 2, 392);

  label(ctx, 'build · farm · haul · survive the winter', W / 2, 660, 11, 'rgba(239,230,210,.3)', undefined, 'center');
}

// ---------- render ----------
function drawParticles(ctx, t) {
  for (const p of world.particles) {
    ctx.globalAlpha = Math.max(0, 1 - p.age / p.life) * 0.5;
    ctx.fillStyle = p.col;
    ctx.beginPath();
    ctx.arc(p.x, p.y - p.age * 12, p.r, 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function render(t) {
  g.clearRect(0, 0, W, H);
  if (SHOT === 'start' || world.screen === 'title') {
    drawTitle(g, t);
    return;
  }
  drawGround(g, t);

  // dashed build plots
  if (world.build) {
    for (const p of plots) {
      const pp = px(p.x, p.y);
      g.save();
      g.setLineDash([6, 5]);
      g.strokeStyle = 'rgba(231,193,90,.5)';
      g.lineWidth = 1.4;
      rr(g, pp.x + 4, pp.y + 4, p.w * T - 8, p.h * T - 8, 6);
      g.stroke();
      g.restore();
    }
  }

  // y-sorted draw list
  const list = [];
  for (const tr of trees) list.push({ y: tr.y, fn: () => drawTree(g, tr, t) });
  for (const b of buildings) list.push({ y: OY + (b.y + BUILDINGS.find(x => x.id === b.type).h) * T, fn: () => drawBuilding(g, b, t) });
  colonists.forEach((c, i) => list.push({ y: OY + c.y * T, fn: () => drawColonist(g, c, t, i === world.selected && SHOT === 'play') }));
  list.sort((a, b) => a.y - b.y);
  for (const d of list) d.fn();

  // build ghost
  if (world.build && world.hover) {
    const b = BUILDINGS[world.buildIndex];
    const p = px(world.hover.x, world.hover.y);
    g.save();
    g.globalAlpha = 0.42;
    g.fillStyle = P.gold;
    rr(g, p.x + 4, p.y + 4, b.w * T - 8, b.h * T - 8, 6);
    g.fill();
    g.restore();
  }

  drawParticles(g, t);

  // dusk tint
  const hour = world.hour + world.minute / 60;
  let tint = 0;
  if (hour > 18) tint = Math.min(0.34, (hour - 18) / 6 * 0.34);
  else if (hour < 7) tint = 0.3;
  if (tint > 0) {
    g.fillStyle = `rgba(20,32,58,${tint})`;
    g.fillRect(0, 0, W, H);
  }

  drawHUD(g, t);
  if (SHOT === 'play') drawSelectionPanel(g);
  if (world.build) drawBuildMenu(g, t);
  if (SHOT === 'ledger') drawLedger(g);
}

// ---------- scene setup ----------
function setupShot() {
  if (SHOT === 'start') {
    world.screen = 'title';
    return;
  }
  world.screen = 'game';
  world.build = SHOT === 'build';
  world.selected = 0;
  if (SHOT === 'ledger') world.selected = -1;
  if (SHOT === 'build') {
    world.hover = { x: 7, y: 4 };
    world.buildIndex = 2;
  }
}

// ---------- interaction ----------
canvas.addEventListener('mousemove', (e) => {
  const r = canvas.getBoundingClientRect();
  const sx = (e.clientX - r.left) * (W / r.width);
  const sy = (e.clientY - r.top) * (H / r.height);
  const tx = Math.floor((sx - OX) / T), ty = Math.floor((sy - OY) / T);
  world.hover = (tx >= 0 && ty >= 0 && tx < COLS && ty < ROWS) ? { x: tx, y: ty } : null;
});
canvas.addEventListener('click', (e) => {
  const r = canvas.getBoundingClientRect();
  const sx = (e.clientX - r.left) * (W / r.width);
  const sy = (e.clientY - r.top) * (H / r.height);
  if (world.screen === 'title') { world.screen = 'game'; return; }
  const tx = Math.floor((sx - OX) / T), ty = Math.floor((sy - OY) / T);
  if (world.build) {
    const b = BUILDINGS[world.buildIndex];
    const ok = Object.entries(b.cost).every(([k, v]) => world[k] >= v);
    if (ok && tx >= 0 && ty >= 0 && tx + b.w <= COLS && ty + b.h <= ROWS) {
      for (const [k, v] of Object.entries(b.cost)) world[k] -= v;
      buildings.push({ type: b.id, x: tx, y: ty });
      world.particles.push({ x: OX + tx * T + T / 2, y: OY + ty * T, age: 0, life: 1.2, r: 5, col: P.gold });
      world.build = false;
    }
    return;
  }
  // select nearest colonist
  let best = -1, bd = 1e9;
  colonists.forEach((c, i) => {
    const cx = OX + c.x * T, cy = OY + c.y * T;
    const d = (cx - sx) ** 2 + (cy - sy) ** 2;
    if (d < bd) { bd = d; best = i; }
  });
  if (bd < 60 * 60) world.selected = best;
});
addEventListener('keydown', (e) => {
  if (e.key === 'b' || e.key === 'B') world.build = !world.build;
  if (e.key === 'p' || e.key === 'P') world.screen = world.screen === 'ledger' ? 'game' : 'ledger';
  if (e.key === ' ') world.paused = !world.paused;
  if (e.key >= '1' && e.key <= '5') { world.buildIndex = Number(e.key) - 1; world.build = true; }
});

// ---------- simulation ----------
let last = performance.now();
function simulate(dt) {
  if (world.paused || SHOT !== 'play') return;
  world.minute += dt * 1.6;
  while (world.minute >= 60) { world.minute -= 60; world.hour += 1; }
  if (world.hour >= 24) {
    world.hour -= 24; world.day += 1;
    world.coin += 170;
    if (world.day % 8 === 0) {
      const s = ['Late autumn', 'Winter', 'Thaw', 'Spring', 'High summer', 'Harvest'];
      world.season = s[Math.floor(world.day / 8) % s.length];
    }
  }
  for (const c of colonists) {
    const sp = 0.55 * dt;
    if (c.state === 'walk') {
      c.x += Math.cos(c.phase) * sp * 0.4;
      c.y += Math.sin(c.phase) * sp * 0.2;
      c.phase += 0.02;
      if (c.x < 1.4 || c.x > 17.6) c.phase += Math.PI;
      if (c.y < 1.4 || c.y > 8.6) c.phase += Math.PI;
    } else if (simRand() < 0.004) {
      c.state = c.state === 'work' ? 'walk' : 'work';
    }
  }
  for (const p of world.particles) p.age += dt;
  world.particles = world.particles.filter(p => p.age < p.life);
}

// A shot is a frozen frame: the scene advances a fixed number of fixed-length steps and stops, so
// the same seed always renders the same pixels. Without ?shot the game runs live.
const FROZEN = Q.has('shot');
let steps = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!FROZEN) simulate(dt);
  // A shot catches up to its frozen frame on the first tick, then every later frame renders the
  // same instant: the capture cannot depend on how many rAF ticks Chrome delivered.
  else while (steps < 90) { simulate(1 / 60); steps += 1; }
  render(FROZEN ? 1.5 : now / 1000);
  requestAnimationFrame(frame);
}

setupShot();
requestAnimationFrame(frame);

import * as THREE from 'three';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
}

export interface ProceduralTextures {
  asphaltWet: PbrTextureSet;
  concreteWall: PbrTextureSet;
  brick: PbrTextureSet;
  rustedMetal: PbrTextureSet;
  ufoMetal: PbrTextureSet;
  crateWood: PbrTextureSet;
  clothFabric: PbrTextureSet;
  helipad: PbrTextureSet;
  alienChitin: PbrTextureSet;
  cityFacade: { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture };
  softGlow: THREE.CanvasTexture;
  smokePuff: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
}

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D context.');
  return [canvas, ctx];
}

/** Generate a real tangent-space normal map from a grayscale height canvas using Sobel differences. */
function buildNormalCanvas(heightCanvas: HTMLCanvasElement, strength: number): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext('2d')!;
  const src = hCtx.getImageData(0, 0, w, h).data;

  const [outCanvas, outCtx] = makeCanvas(w, h);
  const dstImg = outCtx.createImageData(w, h);
  const dst = dstImg.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const u = sample(x, y - 1);
      const d = sample(x, y + 1);
      const ul = sample(x - 1, y - 1);
      const ur = sample(x + 1, y - 1);
      const dl = sample(x - 1, y + 1);
      const dr = sample(x + 1, y + 1);

      const dx = ((ur + 2 * r + dr) - (ul + 2 * l + dl)) * strength;
      const dy = ((dl + 2 * d + dr) - (ul + 2 * u + ur)) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, dz);

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  outCtx.putImageData(dstImg, 0, 0);
  return outCanvas;
}

function toTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
  anisotropy: number,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(4, anisotropy);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createWetAsphalt(anisotropy: number): PbrTextureSet {
  const size = 512;
  const rng = seededRandom(112233);
  const [cCol, col] = makeCanvas(size, size);
  const [cHeight, hCtx] = makeCanvas(size, size);
  const [cRough, rough] = makeCanvas(size, size);

  col.fillStyle = '#1f2329';
  col.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#7e7e7e';
  hCtx.fillRect(0, 0, size, size);
  rough.fillStyle = '#c8c8c8';
  rough.fillRect(0, 0, size, size);

  // Fine mineral aggregate
  for (let i = 0; i < 14000; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const s = 0.8 + rng() * 2.1;
    const v = 22 + Math.floor(rng() * 34);
    col.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    col.fillRect(x, y, s, s);
    const hv = 85 + Math.floor(rng() * 90);
    hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hCtx.fillRect(x, y, s, s);
    const rv = 155 + Math.floor(rng() * 75);
    rough.fillStyle = `rgb(${rv},${rv},${rv})`;
    rough.fillRect(x, y, s, s);
  }

  // Expansion joint tar seams
  const step = size / 2;
  col.strokeStyle = 'rgba(8, 10, 13, 0.88)';
  col.lineWidth = 5;
  hCtx.strokeStyle = '#1c1c1c';
  hCtx.lineWidth = 5;
  rough.strokeStyle = '#3c3c3c';
  rough.lineWidth = 6;
  for (let i = 0; i <= 2; i++) {
    const p = i * step;
    col.beginPath();
    col.moveTo(p, 0);
    col.lineTo(p, size);
    col.moveTo(0, p);
    col.lineTo(size, p);
    col.stroke();
    hCtx.beginPath();
    hCtx.moveTo(p, 0);
    hCtx.lineTo(p, size);
    hCtx.moveTo(0, p);
    hCtx.lineTo(size, p);
    hCtx.stroke();
    rough.beginPath();
    rough.moveTo(p, 0);
    rough.lineTo(p, size);
    rough.moveTo(0, p);
    rough.lineTo(size, p);
    rough.stroke();
  }

  // Organic rain puddles: low roughness (mirror-like wet sky/lightning/flare reflections!) + flat height
  for (let p = 0; p < 5; p++) {
    const bx = 60 + rng() * (size - 120);
    const by = 60 + rng() * (size - 120);
    for (let l = 0; l < 12; l++) {
      const cx = bx + (rng() - 0.5) * 150;
      const cy = by + (rng() - 0.5) * 135;
      const r = 26 + rng() * 62;
      const rg = rough.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
      rg.addColorStop(0, 'rgba(6,6,6,0.97)');
      rg.addColorStop(0.58, 'rgba(22,22,22,0.78)');
      rg.addColorStop(1, 'rgba(180,180,180,0)');
      rough.fillStyle = rg;
      rough.beginPath();
      rough.arc(cx, cy, r, 0, Math.PI * 2);
      rough.fill();

      const cg = col.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
      cg.addColorStop(0, 'rgba(8,12,18,0.56)');
      cg.addColorStop(1, 'rgba(12,15,20,0)');
      col.fillStyle = cg;
      col.beginPath();
      col.arc(cx, cy, r, 0, Math.PI * 2);
      col.fill();

      const hg = hCtx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
      hg.addColorStop(0, 'rgba(128,128,128,0.95)');
      hg.addColorStop(1, 'rgba(128,128,128,0)');
      hCtx.fillStyle = hg;
      hCtx.beginPath();
      hCtx.arc(cx, cy, r, 0, Math.PI * 2);
      hCtx.fill();
    }
  }

  return {
    map: toTexture(cCol, 3, 3, true, anisotropy),
    normalMap: toTexture(buildNormalCanvas(cHeight, 2.2), 3, 3, false, anisotropy),
    roughnessMap: toTexture(cRough, 3, 3, false, anisotropy),
  };
}

function createConcreteWall(anisotropy: number): PbrTextureSet {
  const size = 256;
  const rng = seededRandom(44551);
  const [cCol, col] = makeCanvas(size, size);
  const [cHeight, hCtx] = makeCanvas(size, size);
  const [cRough, rough] = makeCanvas(size, size);

  col.fillStyle = '#363b42';
  col.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  rough.fillStyle = '#d4d4d4';
  rough.fillRect(0, 0, size, size);

  // Horizontal formwork panel lines
  col.fillStyle = 'rgba(12,14,18,0.45)';
  hCtx.fillStyle = '#3c3c3c';
  for (let y = 0; y < size; y += 64) {
    col.fillRect(0, y, size, 2);
    hCtx.fillRect(0, y, size, 3);
  }

  // Vertical rain grime streaks
  for (let i = 0; i < 160; i++) {
    const x = rng() * size;
    const len = 30 + rng() * 210;
    const a = 0.08 + rng() * 0.2;
    col.fillStyle = `rgba(14, 17, 22, ${a})`;
    col.fillRect(x, 0, 1 + rng() * 4, len);
    rough.fillStyle = `rgba(60, 60, 60, ${a * 1.4})`;
    rough.fillRect(x, 0, 2 + rng() * 3, len);
  }

  for (let i = 0; i < 2800; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const v = 38 + Math.floor(rng() * 36);
    col.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    col.fillRect(x, y, 2, 2);
    const hv = 95 + Math.floor(rng() * 68);
    hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hCtx.fillRect(x, y, 2, 2);
  }

  return {
    map: toTexture(cCol, 2, 1, true, anisotropy),
    normalMap: toTexture(buildNormalCanvas(cHeight, 2.0), 2, 1, false, anisotropy),
    roughnessMap: toTexture(cRough, 2, 1, false, anisotropy),
  };
}

function createBrickTexture(anisotropy: number): PbrTextureSet {
  const size = 256;
  const rng = seededRandom(77319);
  const [cCol, col] = makeCanvas(size, size);
  const [cHeight, hCtx] = makeCanvas(size, size);
  const [cRough, rough] = makeCanvas(size, size);

  // Dark weathered industrial concrete & corrugated steel cladding (zero red brick!)
  col.fillStyle = '#20242a';
  col.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#7a7a7a';
  hCtx.fillRect(0, 0, size, size);
  rough.fillStyle = '#c8c8c8';
  rough.fillRect(0, 0, size, size);

  // Subtle vertical corrugated metal seams
  for (let x = 0; x < size; x += 16) {
    col.fillStyle = x % 32 === 0 ? 'rgba(10,12,16,0.45)' : 'rgba(62,70,80,0.16)';
    col.fillRect(x, 0, 5, size);
    hCtx.fillStyle = x % 32 === 0 ? '#505050' : '#a8a8a8';
    hCtx.fillRect(x, 0, 6, size);
    rough.fillStyle = x % 32 === 0 ? '#b2b2b2' : '#969696';
    rough.fillRect(x, 0, 5, size);
  }

  // Horizontal panel joint lines + rivets
  for (let y = 0; y < size; y += 128) {
    col.fillStyle = 'rgba(6,8,12,0.75)';
    col.fillRect(0, y, size, 3);
    hCtx.fillStyle = '#202020';
    hCtx.fillRect(0, y, size, 4);
  }

  // Rain grime, damp darkening, subtle muted rust streaks
  for (let i = 0; i < 85; i++) {
    const x = rng() * size;
    const len = 45 + rng() * 210;
    const rust = rng() > 0.78;
    col.fillStyle = rust
      ? `rgba(62, 42, 32, ${0.14 + rng() * 0.14})`
      : `rgba(8, 11, 15, ${0.12 + rng() * 0.22})`;
    col.fillRect(x, 0, 2 + rng() * 5, len);
    rough.fillStyle = rust ? 'rgba(210,210,210,0.35)' : 'rgba(55,55,55,0.42)';
    rough.fillRect(x, 0, 2 + rng() * 5, len);
  }

  for (let i = 0; i < 2000; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const v = 24 + Math.floor(rng() * 26);
    col.fillStyle = `rgb(${v},${v + 3},${v + 6})`;
    col.fillRect(x, y, 2, 2);
  }

  return {
    map: toTexture(cCol, 2, 1, true, anisotropy),
    normalMap: toTexture(buildNormalCanvas(cHeight, 2.5), 2, 1, false, anisotropy),
    roughnessMap: toTexture(cRough, 2, 1, false, anisotropy),
  };
}

function createRustedMetal(anisotropy: number): PbrTextureSet {
  const size = 256;
  const rng = seededRandom(55901);
  const [cCol, col] = makeCanvas(size, size);
  const [cHeight, hCtx] = makeCanvas(size, size);
  const [cRough, rough] = makeCanvas(size, size);

  col.fillStyle = '#333b44';
  col.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#888888';
  hCtx.fillRect(0, 0, size, size);
  rough.fillStyle = '#888888';
  rough.fillRect(0, 0, size, size);

  // Rust oxidation blotches
  for (let i = 0; i < 38; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const rad = 10 + rng() * 34;
    const g = col.createRadialGradient(cx, cy, 2, cx, cy, rad);
    g.addColorStop(0, `rgba(${88 + Math.floor(rng() * 34)}, ${44 + Math.floor(rng() * 18)}, 26, 0.72)`);
    g.addColorStop(1, 'rgba(60, 35, 22, 0)');
    col.fillStyle = g;
    col.beginPath();
    col.arc(cx, cy, rad, 0, Math.PI * 2);
    col.fill();

    rough.fillStyle = 'rgba(218,218,218,0.45)';
    rough.beginPath();
    rough.arc(cx, cy, rad * 0.85, 0, Math.PI * 2);
    rough.fill();

    hCtx.fillStyle = 'rgba(175,175,175,0.22)';
    hCtx.beginPath();
    hCtx.arc(cx, cy, rad * 0.65, 0, Math.PI * 2);
    hCtx.fill();
  }

  // Scratches
  for (let i = 0; i < 240; i++) {
    const x = rng() * size;
    const y = rng() * size;
    col.fillStyle = 'rgba(160, 170, 182, 0.16)';
    col.fillRect(x, y, 4 + rng() * 14, 1);
    rough.fillStyle = 'rgba(42,42,42,0.5)';
    rough.fillRect(x, y, 4 + rng() * 14, 1);
    hCtx.fillStyle = '#404040';
    hCtx.fillRect(x, y, 4 + rng() * 14, 1);
  }

  return {
    map: toTexture(cCol, 1, 1, true, anisotropy),
    normalMap: toTexture(buildNormalCanvas(cHeight, 2.4), 1, 1, false, anisotropy),
    roughnessMap: toTexture(cRough, 1, 1, false, anisotropy),
  };
}

function createUfoSeamlessMetal(anisotropy: number): PbrTextureSet {
  const size = 256;
  const rng = seededRandom(99871);
  const [cCol, col] = makeCanvas(size, size);
  const [cHeight, hCtx] = makeCanvas(size, size);
  const [cRough, rough] = makeCanvas(size, size);

  col.fillStyle = '#1b1f26';
  col.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  rough.fillStyle = '#484848';
  rough.fillRect(0, 0, size, size);

  // Subtle brushed aerospace titanium / seamless metallic sheen (NO neon cartoon lines!)
  for (let i = 0; i < 900; i++) {
    const y = rng() * size;
    const alpha = 0.04 + rng() * 0.06;
    const shade = 24 + Math.floor(rng() * 34);
    col.fillStyle = `rgba(${shade},${shade + 4},${shade + 8},${alpha})`;
    col.fillRect(0, y, size, 1 + rng() * 2);

    const rv = 42 + Math.floor(rng() * 68);
    rough.fillStyle = `rgba(${rv},${rv},${rv},${alpha * 2.2})`;
    rough.fillRect(0, y, size, 2);

    const hv = 116 + Math.floor(rng() * 26);
    hCtx.fillStyle = `rgba(${hv},${hv},${hv},${alpha * 2})`;
    hCtx.fillRect(0, y, size, 1);
  }

  return {
    map: toTexture(cCol, 2, 1, true, anisotropy),
    normalMap: toTexture(buildNormalCanvas(cHeight, 0.9), 2, 1, false, anisotropy),
    roughnessMap: toTexture(cRough, 2, 1, false, anisotropy),
  };
}

function createCrateWood(anisotropy: number): PbrTextureSet {
  const size = 256;
  const rng = seededRandom(55103);
  const [cCol, col] = makeCanvas(size, size);
  const [cHeight, hCtx] = makeCanvas(size, size);
  const [cRough, rough] = makeCanvas(size, size);

  col.fillStyle = '#4b3b2d';
  col.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  rough.fillStyle = '#cbcbcb';
  rough.fillRect(0, 0, size, size);

  const ph = size / 6;
  for (let i = 0; i < 6; i++) {
    const y = i * ph;
    const t = (rng() - 0.5) * 14;
    col.fillStyle = `rgb(${78 + t},${60 + t * 0.8},${45 + t * 0.6})`;
    col.fillRect(0, y + 2, size, ph - 3);
    col.fillStyle = '#1b140d';
    col.fillRect(0, y, size, 3);
    hCtx.fillStyle = '#242424';
    hCtx.fillRect(0, y, size, 4);

    for (let g = 0; g < 16; g++) {
      col.fillStyle = rng() > 0.5 ? 'rgba(20,14,8,0.22)' : 'rgba(120,96,70,0.12)';
      col.fillRect(0, y + 4 + rng() * (ph - 8), size, 1.3);
    }
  }

  col.strokeStyle = '#5c4837';
  col.lineWidth = 24;
  col.strokeRect(12, 12, size - 24, size - 24);
  hCtx.strokeStyle = '#d4d4d4';
  hCtx.lineWidth = 22;
  hCtx.strokeRect(12, 12, size - 24, size - 24);

  col.beginPath();
  col.moveTo(22, size - 22);
  col.lineTo(size - 22, 22);
  col.stroke();

  col.fillStyle = '#20262e';
  for (const [cx, cy] of [[0, 0], [size - 26, 0], [0, size - 26], [size - 26, size - 26]]) {
    col.fillRect(cx, cy, 26, 26);
    rough.fillStyle = '#4c4c4c';
    rough.fillRect(cx, cy, 26, 26);
  }

  return {
    map: toTexture(cCol, 1, 1, true, anisotropy),
    normalMap: toTexture(buildNormalCanvas(cHeight, 2.8), 1, 1, false, anisotropy),
    roughnessMap: toTexture(cRough, 1, 1, false, anisotropy),
  };
}

function createClothFabric(anisotropy: number): PbrTextureSet {
  const size = 128;
  const [cCol, col] = makeCanvas(size, size);
  const [cHeight, hCtx] = makeCanvas(size, size);
  const [cRough, rough] = makeCanvas(size, size);

  col.fillStyle = '#45515e';
  col.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#707070';
  hCtx.fillRect(0, 0, size, size);
  rough.fillStyle = '#dedede';
  rough.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 4) {
    for (let x = 0; x < size; x += 4) {
      const alt = ((x + y) / 4) % 2 === 0;
      col.fillStyle = alt ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
      col.fillRect(x, y, 2, 4);
      hCtx.fillStyle = alt ? '#b8b8b8' : '#585858';
      hCtx.fillRect(x, y, 3, 2);
    }
  }

  return {
    map: toTexture(cCol, 3, 3, true, anisotropy),
    normalMap: toTexture(buildNormalCanvas(cHeight, 2.1), 3, 3, false, anisotropy),
    roughnessMap: toTexture(cRough, 3, 3, false, anisotropy),
  };
}

function createHelipadTexture(anisotropy: number): PbrTextureSet {
  const size = 512;
  const rng = seededRandom(8842);
  const [cCol, col] = makeCanvas(size, size);
  const [cHeight, hCtx] = makeCanvas(size, size);
  const [cRough, rough] = makeCanvas(size, size);

  col.fillStyle = '#20242a';
  col.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  rough.fillStyle = '#c4c4c4';
  rough.fillRect(0, 0, size, size);

  for (let i = 0; i < 8000; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const v = 25 + Math.floor(rng() * 32);
    col.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
    col.fillRect(x, y, 2, 2);
    const hv = 95 + Math.floor(rng() * 64);
    hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hCtx.fillRect(x, y, 2, 2);
  }

  // Weathered painted helipad circle + H
  col.strokeStyle = 'rgba(205, 165, 86, 0.72)';
  col.lineWidth = 18;
  col.beginPath();
  col.arc(size / 2, size / 2, 188, 0, Math.PI * 2);
  col.stroke();

  col.fillStyle = 'rgba(218, 222, 228, 0.76)';
  col.fillRect(184, 152, 28, 208);
  col.fillRect(300, 152, 28, 208);
  col.fillRect(184, 242, 144, 28);

  // Damp glossy patches
  for (let i = 0; i < 14; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 34 + rng() * 56;
    const rg = rough.createRadialGradient(x, y, 4, x, y, r);
    rg.addColorStop(0, 'rgba(18,18,18,0.88)');
    rg.addColorStop(1, 'rgba(180,180,180,0)');
    rough.fillStyle = rg;
    rough.beginPath();
    rough.arc(x, y, r, 0, Math.PI * 2);
    rough.fill();
  }

  return {
    map: toTexture(cCol, 1, 1, true, anisotropy),
    normalMap: toTexture(buildNormalCanvas(cHeight, 1.8), 1, 1, false, anisotropy),
    roughnessMap: toTexture(cRough, 1, 1, false, anisotropy),
  };
}

function createCityFacade(anisotropy: number): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
  const width = 256;
  const height = 512;
  const rng = seededRandom(42071);
  const [cCol, col] = makeCanvas(width, height);
  const [cEmis, emis] = makeCanvas(width, height);

  col.fillStyle = '#0b1017';
  col.fillRect(0, 0, width, height);
  emis.fillStyle = '#000000';
  emis.fillRect(0, 0, width, height);

  const cols = 24;
  const rows = 62;
  const cw = width / cols;
  const rh = height / rows;

  for (let r = 1; r < rows - 1; r++) {
    const isMech = r % 12 === 0;
    const litChance = isMech ? 0 : rng() > 0.6 ? 0.055 : 0.015;
    for (let c = 1; c < cols - 1; c++) {
      const x = c * cw + 2;
      const y = r * rh + 2.2;
      col.fillStyle = isMech ? '#06080c' : '#0b1017';
      col.fillRect(x, y, cw - 4, rh - 4.4);

      if (rng() < litChance) {
        const warm = rng() > 0.35;
        const a = 0.18 + rng() * 0.28;
        emis.fillStyle = warm
          ? `rgba(215, ${160 + Math.floor(rng() * 32)}, ${105 + Math.floor(rng() * 24)}, ${a})`
          : `rgba(130, ${160 + Math.floor(rng() * 24)}, 192, ${a})`;
        emis.fillRect(x, y, cw - 4, rh - 4.4);
      }
    }
  }

  return {
    map: toTexture(cCol, 1, 1, true, anisotropy),
    emissiveMap: toTexture(cEmis, 1, 1, true, anisotropy),
  };
}

function createRadialSprite(inner: string, mid: string): THREE.CanvasTexture {
  const size = 128;
  const [canvas, ctx] = makeCanvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.38, mid);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createAlienChitin(anisotropy: number): PbrTextureSet {
  const size = 256;
  const rng = seededRandom(77319);
  const [cCol, col] = makeCanvas(size, size);
  const [cHeight, hCtx] = makeCanvas(size, size);
  const [cRough, rough] = makeCanvas(size, size);

  // Dark organic matte-damp charcoal skin — ZERO white/cyan grid lines or glowing veins!
  col.fillStyle = '#15181e';
  col.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#787878';
  hCtx.fillRect(0, 0, size, size);
  rough.fillStyle = '#686868';
  rough.fillRect(0, 0, size, size);

  // Subtle organic mottling and fine skin pores
  for (let i = 0; i < 160; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const r = 6 + rng() * 22;
    const g = col.createRadialGradient(cx, cy, 1, cx, cy, r);
    const s = 14 + Math.floor(rng() * 14);
    g.addColorStop(0, `rgba(${s},${s + 2},${s + 4},0.35)`);
    g.addColorStop(1, 'rgba(18,21,26,0)');
    col.fillStyle = g;
    col.beginPath();
    col.arc(cx, cy, r, 0, Math.PI * 2);
    col.fill();

    const rg = rough.createRadialGradient(cx, cy, 1, cx, cy, r);
    const rv = 55 + Math.floor(rng() * 95);
    rg.addColorStop(0, `rgba(${rv},${rv},${rv},0.42)`);
    rg.addColorStop(1, 'rgba(104,104,104,0)');
    rough.fillStyle = rg;
    rough.beginPath();
    rough.arc(cx, cy, r, 0, Math.PI * 2);
    rough.fill();
  }

  for (let i = 0; i < 3200; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const hv = 90 + Math.floor(rng() * 72);
    hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hCtx.fillRect(x, y, 2, 2);
  }

  return {
    map: toTexture(cCol, 1, 1, true, anisotropy),
    normalMap: toTexture(buildNormalCanvas(cHeight, 1.4), 1, 1, false, anisotropy),
    roughnessMap: toTexture(cRough, 1, 1, false, anisotropy),
  };
}

export function createProceduralTextures(renderer: THREE.WebGLRenderer): ProceduralTextures {
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  return {
    asphaltWet: createWetAsphalt(anisotropy),
    concreteWall: createConcreteWall(anisotropy),
    brick: createBrickTexture(anisotropy),
    rustedMetal: createRustedMetal(anisotropy),
    ufoMetal: createUfoSeamlessMetal(anisotropy),
    crateWood: createCrateWood(anisotropy),
    clothFabric: createClothFabric(anisotropy),
    helipad: createHelipadTexture(anisotropy),
    alienChitin: createAlienChitin(anisotropy),
    cityFacade: createCityFacade(anisotropy),
    softGlow: createRadialSprite('rgba(255,255,255,0.95)', 'rgba(195,220,245,0.32)'),
    smokePuff: createRadialSprite('rgba(220,226,232,0.72)', 'rgba(155,165,178,0.28)'),
    contactShadow: createRadialSprite('rgba(0,0,0,0.68)', 'rgba(0,0,0,0.28)'),
  };
}

import * as THREE from 'three';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
}

export interface ProceduralTextures {
  deck: PbrTextureSet;
  parapet: PbrTextureSet;
  alienHull: PbrTextureSet;
  barrelRed: PbrTextureSet;
  barrelSteel: PbrTextureSet;
  crate: PbrTextureSet;
  concreteDebris: PbrTextureSet;
  energyBattery: PbrTextureSet;
  cityFacade: { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture };
  glowSprite: THREE.CanvasTexture;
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
  if (!ctx) {
    throw new Error('Could not initialize 2D context for procedural texture.');
  }
  return [canvas, ctx];
}

function configureTexture(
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

function createConcreteDeck(anisotropy: number): PbrTextureSet {
  const size = 512;
  const rng = seededRandom(104729);
  const [cCol, col] = makeCanvas(size, size);
  const [cRough, rough] = makeCanvas(size, size);
  const [cBump, bump] = makeCanvas(size, size);

  col.fillStyle = '#252a33';
  col.fillRect(0, 0, size, size);
  rough.fillStyle = '#d4d4d4';
  rough.fillRect(0, 0, size, size);
  bump.fillStyle = '#808080';
  bump.fillRect(0, 0, size, size);

  // Subtle aggregate grain
  for (let i = 0; i < 6500; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 0.8 + rng() * 2.2;
    const shade = 28 + Math.floor(rng() * 34);
    col.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 10})`;
    col.fillRect(x, y, r, r);

    const b = 100 + Math.floor(rng() * 60);
    bump.fillStyle = `rgb(${b},${b},${b})`;
    bump.fillRect(x, y, r, r);

    const rg = 175 + Math.floor(rng() * 65);
    rough.fillStyle = `rgb(${rg},${rg},${rg})`;
    rough.fillRect(x, y, r + 1, r + 1);
  }

  // Expansion concrete slab seams (4x4 grid)
  const step = size / 4;
  col.strokeStyle = 'rgba(10, 13, 18, 0.85)';
  col.lineWidth = 3;
  bump.strokeStyle = '#252525';
  bump.lineWidth = 4;
  rough.strokeStyle = '#707070';
  rough.lineWidth = 3;

  for (let i = 0; i <= 4; i++) {
    const p = i * step;
    col.beginPath();
    col.moveTo(p, 0);
    col.lineTo(p, size);
    col.moveTo(0, p);
    col.lineTo(size, p);
    col.stroke();

    bump.beginPath();
    bump.moveTo(p, 0);
    bump.lineTo(p, size);
    bump.moveTo(0, p);
    bump.lineTo(size, p);
    bump.stroke();

    rough.beginPath();
    rough.moveTo(p, 0);
    rough.lineTo(p, size);
    rough.moveTo(0, p);
    rough.lineTo(size, p);
    rough.stroke();
  }

  // Organic irregular rain-dampened patches (smooth low-roughness puddles without polka-dot ovals)
  for (let i = 0; i < 4; i++) {
    const baseCx = 80 + rng() * (size - 160);
    const baseCy = 80 + rng() * (size - 160);
    const lobes = 7;
    for (let l = 0; l < lobes; l++) {
      const cx = baseCx + (rng() - 0.5) * 95;
      const cy = baseCy + (rng() - 0.5) * 75;
      const rad = 28 + rng() * 52;

      const rGrad = rough.createRadialGradient(cx, cy, rad * 0.1, cx, cy, rad);
      rGrad.addColorStop(0, 'rgba(32, 32, 32, 0.72)');
      rGrad.addColorStop(0.55, 'rgba(72, 72, 72, 0.42)');
      rGrad.addColorStop(1, 'rgba(180, 180, 180, 0)');
      rough.fillStyle = rGrad;
      rough.beginPath();
      rough.arc(cx, cy, rad, 0, Math.PI * 2);
      rough.fill();

      const cGrad = col.createRadialGradient(cx, cy, rad * 0.1, cx, cy, rad);
      cGrad.addColorStop(0, 'rgba(14, 18, 25, 0.34)');
      cGrad.addColorStop(1, 'rgba(14, 18, 25, 0)');
      col.fillStyle = cGrad;
      col.beginPath();
      col.arc(cx, cy, rad, 0, Math.PI * 2);
      col.fill();

      const bGrad = bump.createRadialGradient(cx, cy, rad * 0.1, cx, cy, rad);
      bGrad.addColorStop(0, 'rgba(128,128,128,0.65)');
      bGrad.addColorStop(1, 'rgba(128,128,128,0)');
      bump.fillStyle = bGrad;
      bump.beginPath();
      bump.arc(cx, cy, rad, 0, Math.PI * 2);
      bump.fill();
    }
  }

  // Painted yellow/amber rooftop deck markings along tile edges
  col.fillStyle = 'rgba(218, 158, 52, 0.22)';
  col.fillRect(0, step * 2 - 6, size, 4);

  return {
    map: configureTexture(cCol, 2, 2, true, anisotropy),
    roughnessMap: configureTexture(cRough, 2, 2, false, anisotropy),
    bumpMap: configureTexture(cBump, 2, 2, false, anisotropy),
  };
}

function createParapetConcrete(anisotropy: number): PbrTextureSet {
  const size = 256;
  const rng = seededRandom(20031);
  const [cCol, col] = makeCanvas(size, size);
  const [cRough, rough] = makeCanvas(size, size);
  const [cBump, bump] = makeCanvas(size, size);

  col.fillStyle = '#303642';
  col.fillRect(0, 0, size, size);
  rough.fillStyle = '#d8d8d8';
  rough.fillRect(0, 0, size, size);
  bump.fillStyle = '#808080';
  bump.fillRect(0, 0, size, size);

  // Vertical rain streaks
  for (let i = 0; i < 140; i++) {
    const x = rng() * size;
    const w = 1 + rng() * 4;
    const len = 40 + rng() * 200;
    const alpha = 0.08 + rng() * 0.18;
    col.fillStyle = `rgba(12, 16, 22, ${alpha})`;
    col.fillRect(x, 0, w, len);
    rough.fillStyle = `rgba(80, 80, 80, ${alpha})`;
    rough.fillRect(x, 0, w, len);
  }

  // Speckles
  for (let i = 0; i < 2000; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const v = 35 + Math.floor(rng() * 38);
    col.fillStyle = `rgb(${v},${v + 4},${v + 10})`;
    col.fillRect(x, y, 2, 2);
    const b = 100 + Math.floor(rng() * 56);
    bump.fillStyle = `rgb(${b},${b},${b})`;
    bump.fillRect(x, y, 2, 2);
  }

  return {
    map: configureTexture(cCol, 6, 1, true, anisotropy),
    roughnessMap: configureTexture(cRough, 6, 1, false, anisotropy),
    bumpMap: configureTexture(cBump, 6, 1, false, anisotropy),
  };
}

function createAlienHull(anisotropy: number): PbrTextureSet {
  const size = 512;
  const rng = seededRandom(88919);
  const [cCol, col] = makeCanvas(size, size);
  const [cRough, rough] = makeCanvas(size, size);
  const [cBump, bump] = makeCanvas(size, size);
  const [cEmis, emis] = makeCanvas(size, size);

  col.fillStyle = '#18202c';
  col.fillRect(0, 0, size, size);
  rough.fillStyle = '#6c6c6c';
  rough.fillRect(0, 0, size, size);
  bump.fillStyle = '#7c7c7c';
  bump.fillRect(0, 0, size, size);
  emis.fillStyle = '#000000';
  emis.fillRect(0, 0, size, size);

  // Armored geometric hull panels
  for (let i = 0; i < 26; i++) {
    const x = Math.floor(rng() * 8) * (size / 8);
    const y = Math.floor(rng() * 8) * (size / 8);
    const w = (1 + Math.floor(rng() * 3)) * (size / 8);
    const h = (1 + Math.floor(rng() * 2)) * (size / 8);
    const shade = 20 + Math.floor(rng() * 22);
    col.fillStyle = `rgb(${shade}, ${shade + 8}, ${shade + 18})`;
    col.fillRect(x + 2, y + 2, w - 4, h - 4);

    const rg = 65 + Math.floor(rng() * 85);
    rough.fillStyle = `rgb(${rg},${rg},${rg})`;
    rough.fillRect(x + 2, y + 2, w - 4, h - 4);

    const bh = 110 + Math.floor(rng() * 60);
    bump.fillStyle = `rgb(${bh},${bh},${bh})`;
    bump.fillRect(x + 3, y + 3, w - 6, h - 6);

    col.strokeStyle = '#090d14';
    col.lineWidth = 3;
    col.strokeRect(x + 1, y + 1, w - 2, h - 2);
    bump.strokeStyle = '#202020';
    bump.lineWidth = 4;
    bump.strokeRect(x + 1, y + 1, w - 2, h - 2);
  }

  // Fine concentric conduit lines and alien glyphs
  for (let i = 0; i < 24; i++) {
    const y = Math.floor(rng() * 32) * (size / 32);
    col.fillStyle = 'rgba(10, 14, 22, 0.65)';
    col.fillRect(0, y, size, 2);
    bump.fillStyle = '#383838';
    bump.fillRect(0, y, size, 2);

    if (rng() > 0.72) {
      const segX = Math.floor(rng() * size);
      const segW = 14 + rng() * 48;
      emis.fillStyle = rng() > 0.25 ? '#4fd2ff' : '#f29f38';
      emis.fillRect(segX, y + 1, segW, 2);
    }
  }

  return {
    map: configureTexture(cCol, 4, 2, true, anisotropy),
    roughnessMap: configureTexture(cRough, 4, 2, false, anisotropy),
    bumpMap: configureTexture(cBump, 4, 2, false, anisotropy),
    emissiveMap: configureTexture(cEmis, 4, 2, true, anisotropy),
  };
}

function createBarrelTexture(baseHex: string, bandHex: string, seed: number, anisotropy: number): PbrTextureSet {
  const size = 256;
  const rng = seededRandom(seed);
  const [cCol, col] = makeCanvas(size, size);
  const [cRough, rough] = makeCanvas(size, size);
  const [cBump, bump] = makeCanvas(size, size);

  col.fillStyle = baseHex;
  col.fillRect(0, 0, size, size);
  rough.fillStyle = '#909090';
  rough.fillRect(0, 0, size, size);
  bump.fillStyle = '#808080';
  bump.fillRect(0, 0, size, size);

  // Center hazard/identity band
  col.fillStyle = bandHex;
  col.fillRect(0, size * 0.4, size, size * 0.2);

  // Diagonal hazard stripes on thin edge
  col.fillStyle = 'rgba(20, 22, 26, 0.8)';
  for (let x = -size; x < size * 2; x += 28) {
    col.beginPath();
    col.moveTo(x, size * 0.4);
    col.lineTo(x + 12, size * 0.4);
    col.lineTo(x + 2, size * 0.45);
    col.lineTo(x - 10, size * 0.45);
    col.closePath();
    col.fill();
  }

  // Embossed drum ribs
  for (const ry of [size * 0.26, size * 0.74]) {
    col.fillStyle = 'rgba(255,255,255,0.12)';
    col.fillRect(0, ry - 4, size, 3);
    col.fillStyle = 'rgba(0,0,0,0.28)';
    col.fillRect(0, ry, size, 4);

    bump.fillStyle = '#e0e0e0';
    bump.fillRect(0, ry - 4, size, 6);
    bump.fillStyle = '#404040';
    bump.fillRect(0, ry + 2, size, 4);
  }

  // Scratches and grime
  for (let i = 0; i < 650; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const w = 1 + rng() * 10;
    const h = 1 + rng() * 2;
    const light = rng() > 0.65;
    col.fillStyle = light ? 'rgba(210, 218, 228, 0.14)' : 'rgba(20, 14, 10, 0.22)';
    col.fillRect(x, y, w, h);
    rough.fillStyle = light ? 'rgba(55,55,55,0.4)' : 'rgba(215,215,215,0.3)';
    rough.fillRect(x, y, w, h);
  }

  return {
    map: configureTexture(cCol, 1, 1, true, anisotropy),
    roughnessMap: configureTexture(cRough, 1, 1, false, anisotropy),
    bumpMap: configureTexture(cBump, 1, 1, false, anisotropy),
  };
}

function createCrateTexture(anisotropy: number): PbrTextureSet {
  const size = 256;
  const rng = seededRandom(55103);
  const [cCol, col] = makeCanvas(size, size);
  const [cRough, rough] = makeCanvas(size, size);
  const [cBump, bump] = makeCanvas(size, size);

  col.fillStyle = '#5f4934';
  col.fillRect(0, 0, size, size);
  rough.fillStyle = '#ccCccc';
  rough.fillRect(0, 0, size, size);
  bump.fillStyle = '#808080';
  bump.fillRect(0, 0, size, size);

  // Horizontal planks
  const planks = 6;
  const ph = size / planks;
  for (let i = 0; i < planks; i++) {
    const y = i * ph;
    const tint = (rng() - 0.5) * 18;
    col.fillStyle = `rgb(${96 + tint}, ${74 + tint * 0.8}, ${52 + tint * 0.6})`;
    col.fillRect(0, y + 2, size, ph - 3);
    col.fillStyle = '#241a10';
    col.fillRect(0, y, size, 3);
    bump.fillStyle = '#2a2a2a';
    bump.fillRect(0, y, size, 4);

    // Grain lines
    for (let g = 0; g < 18; g++) {
      const gy = y + 4 + rng() * (ph - 8);
      col.fillStyle = rng() > 0.5 ? 'rgba(30,20,10,0.22)' : 'rgba(145,112,78,0.18)';
      col.fillRect(0, gy, size, 1.4);
    }
  }

  // Outer bracing frame + diagonal slat
  col.strokeStyle = '#73573d';
  col.lineWidth = 26;
  col.strokeRect(13, 13, size - 26, size - 26);
  bump.strokeStyle = '#d0d0d0';
  bump.lineWidth = 24;
  bump.strokeRect(12, 12, size - 24, size - 24);

  col.strokeStyle = '#6a5038';
  col.lineWidth = 22;
  col.beginPath();
  col.moveTo(22, size - 22);
  col.lineTo(size - 22, 22);
  col.stroke();

  bump.strokeStyle = '#c8c8c8';
  bump.lineWidth = 20;
  bump.beginPath();
  bump.moveTo(22, size - 22);
  bump.lineTo(size - 22, 22);
  bump.stroke();

  // Corner metal brackets
  col.fillStyle = '#2f3742';
  for (const [cx, cy] of [
    [0, 0],
    [size - 26, 0],
    [0, size - 26],
    [size - 26, size - 26],
  ]) {
    col.fillRect(cx, cy, 26, 26);
    rough.fillStyle = '#555555';
    rough.fillRect(cx, cy, 26, 26);
  }

  // Stencil mark
  col.fillStyle = 'rgba(22, 18, 12, 0.55)';
  col.font = 'bold 26px ui-monospace, monospace';
  col.fillText('04-B', 58, 72);

  return {
    map: configureTexture(cCol, 1, 1, true, anisotropy),
    roughnessMap: configureTexture(cRough, 1, 1, false, anisotropy),
    bumpMap: configureTexture(cBump, 1, 1, false, anisotropy),
  };
}

function createDebrisTexture(anisotropy: number): PbrTextureSet {
  const size = 256;
  const rng = seededRandom(71233);
  const [cCol, col] = makeCanvas(size, size);
  const [cRough, rough] = makeCanvas(size, size);
  const [cBump, bump] = makeCanvas(size, size);

  col.fillStyle = '#555b63';
  col.fillRect(0, 0, size, size);
  rough.fillStyle = '#ededed';
  rough.fillRect(0, 0, size, size);
  bump.fillStyle = '#808080';
  bump.fillRect(0, 0, size, size);

  for (let i = 0; i < 3600; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 1 + rng() * 3.5;
    const v = 58 + Math.floor(rng() * 58);
    col.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    col.fillRect(x, y, r, r);

    const b = 60 + Math.floor(rng() * 140);
    bump.fillStyle = `rgb(${b},${b},${b})`;
    bump.fillRect(x, y, r, r);
  }

  // Cracks
  col.strokeStyle = 'rgba(18, 20, 24, 0.72)';
  bump.strokeStyle = '#181818';
  for (let i = 0; i < 6; i++) {
    let x = rng() * size;
    let y = rng() * size;
    col.lineWidth = 1.5 + rng() * 1.5;
    bump.lineWidth = 2.5;
    col.beginPath();
    bump.beginPath();
    col.moveTo(x, y);
    bump.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      x += (rng() - 0.5) * 60;
      y += (rng() - 0.5) * 60;
      col.lineTo(x, y);
      bump.lineTo(x, y);
    }
    col.stroke();
    bump.stroke();
  }

  return {
    map: configureTexture(cCol, 1, 1, true, anisotropy),
    roughnessMap: configureTexture(cRough, 1, 1, false, anisotropy),
    bumpMap: configureTexture(cBump, 1, 1, false, anisotropy),
  };
}

function createEnergyBatteryTexture(anisotropy: number): PbrTextureSet {
  const size = 256;
  const [cCol, col] = makeCanvas(size, size);
  const [cRough, rough] = makeCanvas(size, size);
  const [cBump, bump] = makeCanvas(size, size);
  const [cEmis, emis] = makeCanvas(size, size);

  col.fillStyle = '#18222e';
  col.fillRect(0, 0, size, size);
  rough.fillStyle = '#404040';
  rough.fillRect(0, 0, size, size);
  bump.fillStyle = '#808080';
  bump.fillRect(0, 0, size, size);
  emis.fillStyle = '#000000';
  emis.fillRect(0, 0, size, size);

  // Dark brushed alloy ribs with bright plasma windows
  for (let i = 0; i < 6; i++) {
    const x = i * (size / 6);
    col.fillStyle = '#253344';
    col.fillRect(x, 0, 14, size);
    bump.fillStyle = '#d8d8d8';
    bump.fillRect(x, 0, 14, size);

    const glowGrad = emis.createLinearGradient(0, 36, 0, size - 36);
    glowGrad.addColorStop(0, '#10a6e6');
    glowGrad.addColorStop(0.5, '#9bf0ff');
    glowGrad.addColorStop(1, '#10a6e6');
    emis.fillStyle = glowGrad;
    emis.fillRect(x + 17, 40, 20, size - 80);

    // Horizontal cell bars
    emis.fillStyle = '#05080d';
    for (let y = 62; y < size - 50; y += 26) {
      emis.fillRect(x + 15, y, 24, 5);
    }
  }

  // Brass/steel end caps
  col.fillStyle = '#9aa7b8';
  col.fillRect(0, 0, size, 28);
  col.fillRect(0, size - 28, size, 28);

  return {
    map: configureTexture(cCol, 1, 1, true, anisotropy),
    roughnessMap: configureTexture(cRough, 1, 1, false, anisotropy),
    bumpMap: configureTexture(cBump, 1, 1, false, anisotropy),
    emissiveMap: configureTexture(cEmis, 1, 1, true, anisotropy),
  };
}

function createCityFacade(anisotropy: number): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
  const width = 256;
  const height = 512;
  const rng = seededRandom(42071);
  const [cCol, col] = makeCanvas(width, height);
  const [cEmis, emis] = makeCanvas(width, height);

  col.fillStyle = '#0c121e';
  col.fillRect(0, 0, width, height);
  emis.fillStyle = '#000000';
  emis.fillRect(0, 0, width, height);

  const cols = 22;
  const rows = 58;
  const cw = width / cols;
  const rh = height / rows;

  for (let r = 1; r < rows - 1; r++) {
    const isMechFloor = r % 15 === 0;
    const floorLitChance = isMechFloor ? 0.0 : rng() > 0.3 ? 0.32 : 0.07;
    for (let c = 1; c < cols - 1; c++) {
      const x = c * cw + 1.5;
      const y = r * rh + 1.8;
      const w = cw - 3;
      const h = rh - 3.6;
      col.fillStyle = isMechFloor ? '#090e18' : '#121b2b';
      col.fillRect(x, y, w, h);

      if (rng() < floorLitChance) {
        const warm = rng() > 0.34;
        const alpha = 0.42 + rng() * 0.56;
        if (warm) {
          emis.fillStyle = `rgba(255, ${188 + Math.floor(rng() * 42)}, ${112 + Math.floor(rng() * 35)}, ${alpha})`;
        } else {
          emis.fillStyle = `rgba(145, ${206 + Math.floor(rng() * 40)}, 255, ${alpha})`;
        }
        emis.fillRect(x, y, w, h);
      }
    }
  }

  return {
    map: configureTexture(cCol, 1, 1, true, anisotropy),
    emissiveMap: configureTexture(cEmis, 1, 1, true, anisotropy),
  };
}

function createGlowSprite(): THREE.CanvasTexture {
  const size = 128;
  const [canvas, ctx] = makeCanvas(size, size);
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(220, 248, 255, 1)');
  grad.addColorStop(0.22, 'rgba(110, 215, 255, 0.8)');
  grad.addColorStop(0.55, 'rgba(40, 145, 220, 0.25)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(renderer: THREE.WebGLRenderer): ProceduralTextures {
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  return {
    deck: createConcreteDeck(anisotropy),
    parapet: createParapetConcrete(anisotropy),
    alienHull: createAlienHull(anisotropy),
    barrelRed: createBarrelTexture('#6f2824', '#d49a38', 3011, anisotropy),
    barrelSteel: createBarrelTexture('#3a4a5e', '#7fb9d9', 3019, anisotropy),
    crate: createCrateTexture(anisotropy),
    concreteDebris: createDebrisTexture(anisotropy),
    energyBattery: createEnergyBatteryTexture(anisotropy),
    cityFacade: createCityFacade(anisotropy),
    glowSprite: createGlowSprite(),
  };
}

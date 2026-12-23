import * as THREE from 'three';
import { DIFFICULTIES, type DifficultyId, type TimeMode } from './types';

export type HoloButtonAction = DifficultyId | 'toggle_time' | 'rewind';

interface HoloButtonMesh {
  action: HoloButtonAction;
  mesh: THREE.Mesh;
  baseZ: number;
  hovered: boolean;
}

export interface HoloPanelHandle {
  group: THREE.Group;
  buttonMeshes: THREE.Mesh[];
  getActionByMesh: (obj: THREE.Object3D) => HoloButtonAction | null;
  setHoveredAction: (action: HoloButtonAction | null) => void;
  updateState: (difficulty: DifficultyId, timeMode: TimeMode) => void;
  update: (elapsed: number) => void;
  dispose: () => void;
}

const CANVAS_W = 640;
const CANVAS_H = 540;

export function createHoloDifficultyPanel(): HoloPanelHandle {
  const group = new THREE.Group();
  group.name = 'holographic_difficulty_panel';

  // Pedestal placement front-left, tilted toward player at (0, 1.5, 0)
  group.position.set(-1.72, 0, -2.05);
  group.lookAt(0, 0, 0.35);

  const metalMat = new THREE.MeshStandardMaterial({
    color: '#1b2432',
    roughness: 0.42,
    metalness: 0.85,
  });

  // Heavy deck pedestal
  const basePlate = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.08, 12), metalMat);
  basePlate.position.y = 0.04;
  basePlate.castShadow = true;
  basePlate.receiveShadow = true;
  group.add(basePlate);

  const stem = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.92, 0.14), metalMat);
  stem.position.y = 0.52;
  stem.castShadow = true;
  group.add(stem);

  // Floating angled holographic console head
  const panelPivot = new THREE.Group();
  panelPivot.position.set(0, 1.24, 0.06);
  panelPivot.rotation.x = -0.18;
  group.add(panelPivot);

  // Emitter bar
  const emitter = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.045, 0.08), metalMat);
  emitter.position.set(0, -0.39, -0.02);
  panelPivot.add(emitter);

  // Dynamic high-contrast hologram canvas
  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  const panelW = 1.02;
  const panelH = 0.86;
  const screenMat = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity: 0.96,
    side: THREE.DoubleSide,
  });
  const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(panelW, panelH), screenMat);
  panelPivot.add(screenMesh);

  // Back frame border rim
  const backRim = new THREE.Mesh(
    new THREE.BoxGeometry(panelW + 0.04, panelH + 0.04, 0.015),
    new THREE.MeshBasicMaterial({ color: '#0d2233', transparent: true, opacity: 0.55 }),
  );
  backRim.position.z = -0.014;
  panelPivot.add(backRim);

  // Invisible slightly raised raycast/poke slabs aligned accurately with canvas buttons
  const buttons: HoloButtonMesh[] = [];
  const makeButtonHitbox = (
    action: HoloButtonAction,
    cx: number,
    cy: number,
    bw: number,
    bh: number,
  ): THREE.Mesh => {
    const mat = new THREE.MeshBasicMaterial({
      color: '#7fd4ff',
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.04), mat);
    mesh.position.set(cx, cy, 0.02);
    mesh.userData.holoAction = action;
    panelPivot.add(mesh);
    buttons.push({ action, mesh, baseZ: 0.02, hovered: false });
    return mesh;
  };

  // Convert canvas normalized coords into local PlaneGeometry coords
  const cxToX = (px: number) => (px / CANVAS_W - 0.5) * panelW;
  const cyToY = (py: number) => (0.5 - py / CANVAS_H) * panelH;
  const pw = (px: number) => (px / CANVAS_W) * panelW;
  const ph = (py: number) => (py / CANVAS_H) * panelH;

  const buttonMeshes: THREE.Mesh[] = [
    makeButtonHitbox('story', cxToX(320), cyToY(146), pw(540), ph(74)),
    makeButtonHitbox('realism', cxToX(320), cyToY(234), pw(540), ph(74)),
    makeButtonHitbox('hardcore', cxToX(320), cyToY(322), pw(540), ph(74)),
    makeButtonHitbox('toggle_time', cxToX(185), cyToY(418), pw(262), ph(62)),
    makeButtonHitbox('rewind', cxToX(455), cyToY(418), pw(262), ph(62)),
  ];

  let curDifficulty: DifficultyId = 'realism';
  let curMode: TimeMode = 'frozen';
  let hoveredAction: HoloButtonAction | null = null;

  const drawRoundRect = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  };

  const redraw = () => {
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    // Translucent dark obsidian hologram backing
    drawRoundRect(8, 8, CANVAS_W - 16, CANVAS_H - 16, 22);
    const bgGrad = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
    bgGrad.addColorStop(0, 'rgba(8, 22, 38, 0.90)');
    bgGrad.addColorStop(1, 'rgba(5, 13, 24, 0.94)');
    ctx.fillStyle = bgGrad;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(116, 212, 255, 0.58)';
    ctx.stroke();

    // Header
    ctx.fillStyle = '#7fd4ff';
    ctx.font = '700 22px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('РЕЖИМ СЛОЖНОСТИ', CANVAS_W / 2, 56);

    ctx.fillStyle = 'rgba(170, 205, 230, 0.72)';
    ctx.font = '500 17px system-ui, -apple-system, sans-serif';
    ctx.fillText('Выбери лучом или коснись рукой', CANVAS_W / 2, 84);

    // Difficulty slabs
    const ids: DifficultyId[] = ['story', 'realism', 'hardcore'];
    const rowY = [109, 197, 285];
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const cfg = DIFFICULTIES[id];
      const selected = curDifficulty === id;
      const hovered = hoveredAction === id;

      drawRoundRect(50, rowY[i], 540, 74, 14);
      ctx.fillStyle = selected
        ? 'rgba(55, 165, 220, 0.34)'
        : hovered
          ? 'rgba(120, 200, 245, 0.16)'
          : 'rgba(255, 255, 255, 0.045)';
      ctx.fill();
      ctx.lineWidth = selected ? 3 : 1.5;
      ctx.strokeStyle = selected
        ? cfg.accentHex
        : hovered
          ? 'rgba(180, 232, 255, 0.7)'
          : 'rgba(130, 180, 215, 0.28)';
      ctx.stroke();

      // Active accent pip
      if (selected) {
        ctx.fillStyle = cfg.accentHex;
        ctx.beginPath();
        ctx.arc(82, rowY[i] + 37, 8, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.textAlign = 'left';
      ctx.fillStyle = selected ? '#f4fbff' : '#c8d8e8';
      ctx.font = '700 26px system-ui, -apple-system, sans-serif';
      ctx.fillText(cfg.label, 108, rowY[i] + 34);

      ctx.fillStyle = selected ? cfg.accentHex : 'rgba(160, 188, 212, 0.85)';
      ctx.font = '500 18px system-ui, -apple-system, sans-serif';
      ctx.fillText(cfg.subtitle, 108, rowY[i] + 58);

      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(215, 235, 252, 0.82)';
      ctx.font = '600 20px ui-monospace, monospace';
      ctx.fillText(`${cfg.timeLimit} с`, 566, rowY[i] + 45);
    }

    // Secondary action row (Run/Pause + Rewind directly on console too!)
    const drawActionBtn = (x: number, y: number, w: number, h: number, label: string, activeCol: string, isHover: boolean) => {
      drawRoundRect(x, y, w, h, 12);
      ctx.fillStyle = isHover ? 'rgba(127, 212, 255, 0.24)' : 'rgba(12, 30, 48, 0.85)';
      ctx.fill();
      ctx.lineWidth = isHover ? 2.5 : 1.6;
      ctx.strokeStyle = activeCol;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = activeCol;
      ctx.font = '700 22px system-ui, -apple-system, sans-serif';
      ctx.fillText(label, x + w / 2, y + 39);
    };

    const playLabel = curMode === 'running' ? 'ЗАМОРОЗИТЬ' : 'ЗАПУСТИТЬ';
    const playCol = curMode === 'running' ? '#ff968f' : '#7fd4ff';
    drawActionBtn(54, 387, 262, 62, playLabel, playCol, hoveredAction === 'toggle_time');
    drawActionBtn(324, 387, 262, 62, 'ПЕРЕМОТАТЬ', '#f2a944', hoveredAction === 'rewind');

    // Bottom hint line
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(170, 200, 224, 0.72)';
    ctx.font = '500 16px ui-monospace, monospace';
    ctx.fillText('A/X: Пуск/Пауза · B/Y: Перемотка · Grip/Trigger: Захват', CANVAS_W / 2, 496);

    // Subtle scanline overlay
    ctx.fillStyle = 'rgba(150, 220, 255, 0.03)';
    for (let y = 16; y < CANVAS_H - 16; y += 6) {
      ctx.fillRect(14, y, CANVAS_W - 28, 2);
    }

    texture.needsUpdate = true;
  };

  redraw();

  const updateState = (difficulty: DifficultyId, timeMode: TimeMode) => {
    if (difficulty === curDifficulty && timeMode === curMode) return;
    curDifficulty = difficulty;
    curMode = timeMode;
    redraw();
  };

  const setHoveredAction = (action: HoloButtonAction | null) => {
    if (action === hoveredAction) return;
    hoveredAction = action;
    for (const b of buttons) {
      b.hovered = b.action === action;
    }
    redraw();
  };

  const getActionByMesh = (obj: THREE.Object3D): HoloButtonAction | null => {
    return (obj.userData.holoAction as HoloButtonAction | undefined) ?? null;
  };

  const update = (elapsed: number) => {
    // Gentle holographic breathing bob
    panelPivot.position.y = 1.24 + Math.sin(elapsed * 1.45) * 0.012;
    for (const b of buttons) {
      const targetZ = b.hovered ? b.baseZ + 0.025 : b.baseZ;
      b.mesh.position.z = THREE.MathUtils.lerp(b.mesh.position.z, targetZ, 0.25);
    }
  };

  const dispose = () => {
    texture.dispose();
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
  };

  return { group, buttonMeshes, getActionByMesh, setHoveredAction, updateState, update, dispose };
}

import * as THREE from 'three';
import { DIFFICULTIES, type DifficultyId, type GameMode, type SandboxAction, type WeatherMode } from './types';

export type HoloAction = DifficultyId | SandboxAction | 'mode_story' | 'mode_sandbox';

export interface HoloPanelHandle {
  group: THREE.Group;
  buttonMeshes: THREE.Mesh[];
  getActionByMesh: (obj: THREE.Object3D) => HoloAction | null;
  setHoveredAction: (action: HoloAction | null) => void;
  setVisible: (visible: boolean) => void;
  toggleNearPlayer: (playerPos: THREE.Vector3, lookDir: THREE.Vector3) => void;
  isVisible: () => boolean;
  updateState: (gameMode: GameMode, difficulty: DifficultyId, weather: WeatherMode) => void;
  update: (elapsed: number) => void;
  dispose: () => void;
}

const CW = 700;
const CH = 540;
const tmpTarget = new THREE.Vector3();

export function createHoloPanel(): HoloPanelHandle {
  const group = new THREE.Group();
  group.name = 'quick_command_panel';
  group.position.set(-2.3, 0, -2.0);
  group.lookAt(0, 0, 0.8);

  const standMat = new THREE.MeshStandardMaterial({ color: '#1b2026', roughness: 0.45, metalness: 0.85 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.07, 12), standMat);
  base.position.y = 0.035;
  group.add(base);
  const pole = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.92, 0.1), standMat);
  pole.position.y = 0.49;
  group.add(pole);

  const pivot = new THREE.Group();
  pivot.position.set(0, 1.24, 0.04);
  pivot.rotation.x = -0.12;
  group.add(pivot);

  const canvas = document.createElement('canvas');
  canvas.width = CW;
  canvas.height = CH;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;

  const PW = 1.14;
  const PH = 0.88;
  const screenMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.94, side: THREE.DoubleSide });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), screenMat);
  pivot.add(screen);

  const buttonMeshes: THREE.Mesh[] = [];
  const addHit = (action: HoloAction, px: number, py: number, w: number, h: number) => {
    const cx = (px / CW - 0.5) * PW;
    const cy = (0.5 - py / CH) * PH;
    const m = new THREE.Mesh(
      new THREE.BoxGeometry((w / CW) * PW, (h / CH) * PH, 0.04),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    );
    m.position.set(cx, cy, 0.02);
    m.userData.holoAction = action;
    pivot.add(m);
    buttonMeshes.push(m);
  };

  addHit('mode_story', 185, 56, 310, 52);
  addHit('mode_sandbox', 515, 56, 310, 52);
  addHit('story', 130, 126, 200, 48);
  addHit('realism', 350, 126, 200, 48);
  addHit('hardcore', 570, 126, 200, 48);

  const spawners: [HoloAction, string][] = [
    ['spawn_water', 'ВОДА'],
    ['spawn_cloth', 'ТКАНИНА'],
    ['spawn_soft', "М'ЯКЕ"],
    ['spawn_glass', 'СКЛО'],
    ['spawn_extinguisher', 'ВОГНЕГАС.'],
    ['spawn_flashlight', 'ЛІХТАРИК'],
    ['spawn_flare', 'ШАШКА'],
    ['clear_spawned', 'ОЧИСТИТИ'],
  ];
  for (let i = 0; i < spawners.length; i++) {
    addHit(spawners[i][0], 112 + (i % 4) * 158, 224 + Math.floor(i / 4) * 68, 146, 54);
  }
  addHit('event_flyover', 120, 386, 178, 52);
  addHit('event_aliens', 306, 386, 178, 52);
  addHit('event_scan', 492, 386, 178, 52);
  addHit('toggle_weather', 628, 386, 86, 52);

  let curMode: GameMode = 'story';
  let curDiff: DifficultyId = 'realism';
  let curWeather: WeatherMode = 'storm';
  let hovered: HoloAction | null = null;

  const drawBtn = (cx: number, cy: number, w: number, h: number, label: string, active: boolean, isHover: boolean, accent = '#9dc4de') => {
    ctx.beginPath();
    ctx.roundRect(cx - w / 2, cy - h / 2, w, h, 9);
    ctx.fillStyle = active ? 'rgba(130,175,205,0.28)' : isHover ? 'rgba(160,195,220,0.16)' : 'rgba(20,26,34,0.84)';
    ctx.fill();
    ctx.lineWidth = active || isHover ? 2.4 : 1.2;
    ctx.strokeStyle = active ? accent : isHover ? '#d8e8f5' : 'rgba(155,178,198,0.26)';
    ctx.stroke();

    ctx.fillStyle = active ? '#f5f8fc' : '#c6d2dc';
    ctx.font = '700 18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, cy + 6);
  };

  const redraw = () => {
    ctx.clearRect(0, 0, CW, CH);
    ctx.beginPath();
    ctx.roundRect(8, 8, CW - 16, CH - 16, 18);
    ctx.fillStyle = 'rgba(9, 13, 19, 0.94)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(145, 175, 198, 0.42)';
    ctx.stroke();

    drawBtn(185, 56, 310, 52, 'СЮЖЕТ: КОНТАКТ', curMode === 'story', hovered === 'mode_story', '#e8a24a');
    drawBtn(515, 56, 310, 52, 'ВІЛЬНА ГРА', curMode === 'sandbox', hovered === 'mode_sandbox', '#9dc4de');

    drawBtn(130, 126, 200, 48, 'СЮЖЕТ', curDiff === 'story', hovered === 'story', DIFFICULTIES.story.accentHex);
    drawBtn(350, 126, 200, 48, 'РЕАЛІЗМ', curDiff === 'realism', hovered === 'realism', DIFFICULTIES.realism.accentHex);
    drawBtn(570, 126, 200, 48, 'ХАРДКОР', curDiff === 'hardcore', hovered === 'hardcore', DIFFICULTIES.hardcore.accentHex);

    ctx.fillStyle = 'rgba(180,198,212,0.72)';
    ctx.font = '600 14px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('ПРЕДМЕТИ ТА ГАДЖЕТИ', CW / 2, 178);

    for (let i = 0; i < spawners.length; i++) {
      const accent = spawners[i][0] === 'clear_spawned' ? '#d88c55' : '#9dc4de';
      drawBtn(112 + (i % 4) * 158, 224 + Math.floor(i / 4) * 68, 146, 54, spawners[i][1], false, hovered === spawners[i][0], accent);
    }

    ctx.fillStyle = 'rgba(180,198,212,0.72)';
    ctx.fillText('ПОДІЇ ТА ПОГОДА', CW / 2, 344);

    drawBtn(120, 386, 178, 52, 'ПРОЛІТ НЛО', false, hovered === 'event_flyover', '#d9a157');
    drawBtn(306, 386, 178, 52, 'ПРИБУЛЬЦІ', false, hovered === 'event_aliens', '#d9a157');
    drawBtn(492, 386, 178, 52, 'ПРОМІНЬ', false, hovered === 'event_scan', '#d9a157');
    drawBtn(628, 386, 86, 52, curWeather === 'storm' ? 'ЗЛИВА' : 'ШТИЛЬ', true, hovered === 'toggle_weather');

    ctx.fillStyle = 'rgba(175,194,210,0.84)';
    ctx.font = '500 14px ui-monospace, monospace';
    ctx.fillText('Л-Стік: Ходьба (клік: Біг) · П-Стік: Поворот · A: Стрибок · B: Присісти', CW / 2, 462);
    ctx.fillText('X: Меню · Y: Мікрофон · Grip/Trigger: Хват, гаджети, поштовхи Euphoria', CW / 2, 492);
    tex.needsUpdate = true;
  };

  redraw();

  return {
    group,
    buttonMeshes,
    getActionByMesh: (obj) => (obj.userData.holoAction as HoloAction | undefined) ?? null,
    setHoveredAction: (a) => {
      if (a === hovered) return;
      hovered = a;
      redraw();
    },
    setVisible: (v) => {
      group.visible = v;
    },
    toggleNearPlayer: (playerPos, lookDir) => {
      if (group.visible) {
        group.visible = false;
        return;
      }
      tmpTarget.set(lookDir.x, 0, lookDir.z);
      if (tmpTarget.lengthSq() < 0.01) tmpTarget.set(0, 0, -1);
      tmpTarget.normalize();
      group.position.set(playerPos.x + tmpTarget.x * 1.9, 0, playerPos.z + tmpTarget.z * 1.9);
      group.lookAt(playerPos.x, 0, playerPos.z);
      group.visible = true;
    },
    isVisible: () => group.visible,
    updateState: (mode, diff, weather) => {
      if (mode === curMode && diff === curDiff && weather === curWeather) return;
      curMode = mode;
      curDiff = diff;
      curWeather = weather;
      redraw();
    },
    update: (elapsed) => {
      if (!group.visible) return;
      pivot.position.y = 1.24 + Math.sin(elapsed * 1.1) * 0.008;
    },
    dispose: () => {
      tex.dispose();
      screenMat.dispose();
      standMat.dispose();
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
    },
  };
}

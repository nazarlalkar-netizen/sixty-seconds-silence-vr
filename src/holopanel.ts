import * as THREE from 'three';
import { DIFFICULTIES, type DifficultyId, type GameMode, type PostureMode, type SandboxAction, type WeatherMode } from './types';

export type HoloAction =
  | DifficultyId
  | SandboxAction
  | 'mode_story'
  | 'mode_sandbox'
  | 'posture_standing'
  | 'posture_sitting'
  | 'posture_lying'
  | 'recenter_view';

export interface HoloPanelHandle {
  group: THREE.Group;
  buttonMeshes: THREE.Mesh[];
  getActionByMesh: (obj: THREE.Object3D) => HoloAction | null;
  setHoveredAction: (action: HoloAction | null) => void;
  setVisible: (visible: boolean) => void;
  toggleNearPlayer: (playerPos: THREE.Vector3, lookDir: THREE.Vector3) => void;
  isVisible: () => boolean;
  updateState: (gameMode: GameMode, difficulty: DifficultyId, weather: WeatherMode, posture?: PostureMode) => void;
  update: (elapsed: number) => void;
  dispose: () => void;
}

const CW = 720;
const CH = 590;
const tmpTarget = new THREE.Vector3();

export function createHoloPanel(): HoloPanelHandle {
  const group = new THREE.Group();
  group.name = 'quick_command_panel';
  group.position.set(-2.3, 0, -2.0);
  group.lookAt(0, 0, 0.8);

  const pivot = new THREE.Group();
  pivot.position.set(0, 1.38, 0.04);
  pivot.rotation.x = -0.08;
  group.add(pivot);

  const canvas = document.createElement('canvas');
  canvas.width = CW;
  canvas.height = CH;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;

  const PW = 1.16;
  const PH = 0.95;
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

  addHit('mode_story', 188, 52, 320, 48);
  addHit('mode_sandbox', 532, 52, 320, 48);

  addHit('story', 130, 114, 200, 44);
  addHit('realism', 360, 114, 200, 44);
  addHit('hardcore', 590, 114, 200, 44);

  // Posture controls right inside VR quick menu!
  addHit('posture_standing', 110, 180, 152, 46);
  addHit('posture_sitting', 274, 180, 152, 46);
  addHit('posture_lying', 438, 180, 152, 46);
  addHit('recenter_view', 610, 180, 168, 46);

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
    addHit(spawners[i][0], 116 + (i % 4) * 162, 268 + Math.floor(i / 4) * 62, 150, 50);
  }
  addHit('event_flyover', 122, 412, 180, 48);
  addHit('event_aliens', 312, 412, 180, 48);
  addHit('event_scan', 502, 412, 180, 48);
  addHit('toggle_weather', 642, 412, 90, 48);

  let curMode: GameMode = 'story';
  let curDiff: DifficultyId = 'realism';
  let curWeather: WeatherMode = 'storm';
  let curPosture: PostureMode = 'standing';
  let hovered: HoloAction | null = null;

  const drawBtn = (cx: number, cy: number, w: number, h: number, label: string, active: boolean, isHover: boolean, accent = '#9dc4de') => {
    ctx.beginPath();
    ctx.roundRect(cx - w / 2, cy - h / 2, w, h, 9);
    ctx.fillStyle = active ? 'rgba(130,175,205,0.28)' : isHover ? 'rgba(160,195,220,0.16)' : 'rgba(20,26,34,0.86)';
    ctx.fill();
    ctx.lineWidth = active || isHover ? 2.4 : 1.2;
    ctx.strokeStyle = active ? accent : isHover ? '#d8e8f5' : 'rgba(155,178,198,0.26)';
    ctx.stroke();

    ctx.fillStyle = active ? '#f5f8fc' : '#c6d2dc';
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, cy + 6);
  };

  const redraw = () => {
    ctx.clearRect(0, 0, CW, CH);
    ctx.beginPath();
    ctx.roundRect(8, 8, CW - 16, CH - 16, 18);
    ctx.fillStyle = 'rgba(8, 12, 18, 0.94)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(145, 175, 198, 0.42)';
    ctx.stroke();

    drawBtn(188, 52, 320, 48, 'СЮЖЕТ: КОНТАКТ', curMode === 'story', hovered === 'mode_story', '#e8a24a');
    drawBtn(532, 52, 320, 48, 'ВІЛЬНА ГРА', curMode === 'sandbox', hovered === 'mode_sandbox', '#9dc4de');

    drawBtn(130, 114, 200, 44, 'СЮЖЕТ', curDiff === 'story', hovered === 'story', DIFFICULTIES.story.accentHex);
    drawBtn(360, 114, 200, 44, 'РЕАЛІЗМ', curDiff === 'realism', hovered === 'realism', DIFFICULTIES.realism.accentHex);
    drawBtn(590, 114, 200, 44, 'ХАРДКОР', curDiff === 'hardcore', hovered === 'hardcore', DIFFICULTIES.hardcore.accentHex);

    drawBtn(110, 180, 152, 46, 'СТОЯЧИ', curPosture === 'standing', hovered === 'posture_standing', '#7ae3a8');
    drawBtn(274, 180, 152, 46, 'СИДЯЧИ', curPosture === 'sitting', hovered === 'posture_sitting', '#7ae3a8');
    drawBtn(438, 180, 152, 46, 'ЛЕЖАЧИ', curPosture === 'lying', hovered === 'posture_lying', '#7ae3a8');
    drawBtn(610, 180, 168, 46, 'ЦЕНТРУВАТИ', false, hovered === 'recenter_view', '#e8a24a');

    ctx.fillStyle = 'rgba(180,198,212,0.7)';
    ctx.font = '600 13px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('ПРЕДМЕТИ ТА ГАДЖЕТИ (ВІЛЬНА ГРА)', CW / 2, 228);

    for (let i = 0; i < spawners.length; i++) {
      const accent = spawners[i][0] === 'clear_spawned' ? '#d88c55' : '#9dc4de';
      drawBtn(116 + (i % 4) * 162, 268 + Math.floor(i / 4) * 62, 150, 50, spawners[i][1], false, hovered === spawners[i][0], accent);
    }

    ctx.fillStyle = 'rgba(180,198,212,0.7)';
    ctx.fillText('ПОДІЇ ТА ПОГОДА', CW / 2, 372);

    drawBtn(122, 412, 180, 48, 'ПРОЛІТ НЛО', false, hovered === 'event_flyover', '#d9a157');
    drawBtn(312, 412, 180, 48, 'ПРИБУЛЬЦІ', false, hovered === 'event_aliens', '#d9a157');
    drawBtn(502, 412, 180, 48, 'ПРОМІНЬ', false, hovered === 'event_scan', '#d9a157');
    drawBtn(642, 412, 90, 48, curWeather === 'storm' ? 'ЗЛИВА' : 'ШТИЛЬ', true, hovered === 'toggle_weather');

    ctx.fillStyle = 'rgba(175,194,210,0.86)';
    ctx.font = '500 13px ui-monospace, monospace';
    ctx.fillText('Grip: В долоню / ривок до себе · Тримай Y або Л-Trigger: ГОВОРИТИ', CW / 2, 476);
    ctx.fillText('Л-Стік: Ходьба · П-Стік: Поворот · A: Стрибок · B: Присісти · X: Меню', CW / 2, 506);
    ctx.fillText('Порада: обери «ЛЕЖАЧИ» + «ЦЕНТРУВАТИ» для гри з ліжка', CW / 2, 538);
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
      group.position.set(playerPos.x + tmpTarget.x * 1.8, 0, playerPos.z + tmpTarget.z * 1.8);
      pivot.position.y = Math.max(1.1, Math.min(1.65, playerPos.y - 0.12));
      group.lookAt(playerPos.x, 0, playerPos.z);
      group.visible = true;
    },
    isVisible: () => group.visible,
    updateState: (mode, diff, weather, posture = curPosture) => {
      if (mode === curMode && diff === curDiff && weather === curWeather && posture === curPosture) return;
      curMode = mode;
      curDiff = diff;
      curWeather = weather;
      curPosture = posture;
      redraw();
    },
    update: (elapsed) => {
      if (!group.visible) return;
      pivot.rotation.x = -0.06 + Math.sin(elapsed * 0.9) * 0.01;
    },
    dispose: () => {
      tex.dispose();
      screenMat.dispose();
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
    },
  };
}

import * as THREE from 'three';
import type { MicStatus } from './npcBrain';
import type { SpotTimeAction, TimeMode } from './types';

export interface WristwatchHandle {
  group: THREE.Group;
  toggleButtonWorldPos: THREE.Vector3;
  rewindButtonWorldPos: THREE.Vector3;
  updateDisplay: (
    remainingTime: number,
    timeLimit: number,
    mode: TimeMode,
    spotMode: SpotTimeAction,
    micLevel?: number,
    micStatus?: MicStatus,
  ) => void;
  pressFeedback: (which: 'toggle' | 'rewind') => void;
  dispose: () => void;
}

export function createWristwatch(): WristwatchHandle {
  const group = new THREE.Group();
  group.name = 'left_wrist_chronometer';
  group.position.set(0.0, 0.048, 0.088);
  group.rotation.set(-0.62, 0.0, 0.0);

  const casingMat = new THREE.MeshStandardMaterial({ color: '#1f262e', roughness: 0.35, metalness: 0.9 });
  const strap = new THREE.Mesh(
    new THREE.TorusGeometry(0.046, 0.011, 6, 18),
    new THREE.MeshStandardMaterial({ color: '#101418', roughness: 0.9 }),
  );
  strap.scale.set(1, 0.82, 0.72);
  strap.rotation.y = Math.PI / 2;
  strap.position.y = -0.025;
  group.add(strap);

  group.add(new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.041, 0.018, 24), casingMat));
  const ringMat = new THREE.MeshBasicMaterial({ color: '#9dc4de' });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.039, 0.0022, 6, 28), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.0095;
  group.add(ring);

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const dial = new THREE.Mesh(new THREE.CircleGeometry(0.037, 24), new THREE.MeshBasicMaterial({ map: tex }));
  dial.rotation.x = -Math.PI / 2;
  dial.position.y = 0.01;
  group.add(dial);

  const toggleBtnMat = new THREE.MeshBasicMaterial({ color: '#9dc4de' });
  const toggleBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.014, 12), toggleBtnMat);
  toggleBtn.rotation.z = Math.PI / 2;
  toggleBtn.position.set(0.048, 0.002, -0.012);
  group.add(toggleBtn);

  const rewindBtnMat = new THREE.MeshBasicMaterial({ color: '#e8a24a' });
  const rewindBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.013, 12), rewindBtnMat);
  rewindBtn.rotation.z = Math.PI / 2;
  rewindBtn.position.set(0.048, 0.002, 0.016);
  group.add(rewindBtn);

  const toggleButtonWorldPos = new THREE.Vector3();
  const rewindButtonWorldPos = new THREE.Vector3();
  let lastKey = '';
  let tToggle = 0;
  let tRewind = 0;

  return {
    group,
    toggleButtonWorldPos,
    rewindButtonWorldPos,
    updateDisplay: (remaining, limit, mode, spotMode, micLevel = 0, micStatus = 'off') => {
      toggleBtn.getWorldPosition(toggleButtonWorldPos);
      rewindBtn.getWorldPosition(rewindButtonWorldPos);
      if (tToggle > 0) { tToggle -= 0.016; toggleBtn.position.x = 0.042; } else toggleBtn.position.x = 0.048;
      if (tRewind > 0) { tRewind -= 0.016; rewindBtn.position.x = 0.042; } else rewindBtn.position.x = 0.048;

      const accent = mode === 'running' ? (remaining < 10 ? '#e8a24a' : '#e07a72') : mode === 'rewinding' ? '#e8a24a' : '#9dc4de';
      ringMat.color.set(micStatus === 'listening' ? '#7ae3a8' : accent);
      toggleBtnMat.color.set(mode === 'running' ? '#e07a72' : '#9dc4de');

      const txt = remaining.toFixed(1);
      const micStep = Math.round(micLevel * 12);
      const key = `${txt}_${mode}_${spotMode}_${micStep}_${micStatus}`;
      if (key === lastKey) return;
      lastKey = key;

      ctx.fillStyle = '#090e14';
      ctx.fillRect(0, 0, 256, 256);

      const ratio = Math.max(0, Math.min(1, remaining / Math.max(1, limit)));
      ctx.lineWidth = 10;
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.arc(128, 128, 108, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = accent;
      ctx.beginPath();
      ctx.arc(128, 128, 108, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
      ctx.stroke();

      ctx.fillStyle = '#eef3f7';
      ctx.textAlign = 'center';
      ctx.font = '700 58px ui-monospace, monospace';
      ctx.fillText(txt, 128, 134);

      ctx.fillStyle = accent;
      ctx.font = '700 18px system-ui, sans-serif';
      ctx.fillText(mode === 'running' ? 'ХІД' : mode === 'rewinding' ? 'ВІДМОТ.' : 'ПАУЗА', 128, 162);

      // Live microphone VU bar!
      const barW = 136;
      const barX = 128 - barW / 2;
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      ctx.fillRect(barX, 178, barW, 12);
      ctx.fillStyle = micStatus === 'listening' ? '#7ae3a8' : micStatus === 'thinking' ? '#e8a24a' : '#7fd4ff';
      ctx.fillRect(barX, 178, barW * Math.min(1, micLevel), 12);

      const mLabel =
        micStatus === 'listening' ? 'МІК: СЛУХАЄ...' :
        micStatus === 'thinking' ? 'МІК: ДУМАЄ...' :
        micStatus === 'ready' ? 'МІК: АВТО (VAD)' : 'МІК: ВИМК.';
      ctx.fillStyle = micStatus === 'listening' ? '#7ae3a8' : 'rgba(195,212,226,0.86)';
      ctx.font = '700 14px ui-monospace, monospace';
      ctx.fillText(mLabel, 128, 212);

      const spotLabel = spotMode === 'freeze' ? 'ЗАМ.' : spotMode === 'accelerate' ? 'ПРИСК.' : 'ВІДМ.';
      ctx.fillStyle = 'rgba(180,200,218,0.75)';
      ctx.fillText(`ПРОМІНЬ: ${spotLabel}`, 128, 76);
      tex.needsUpdate = true;
    },
    pressFeedback: (w) => {
      if (w === 'toggle') tToggle = 0.16;
      else tRewind = 0.16;
    },
    dispose: () => { tex.dispose(); },
  };
}

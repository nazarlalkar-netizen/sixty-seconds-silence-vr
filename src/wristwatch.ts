import * as THREE from 'three';
import type { MicStatus } from './npcBrain';

export interface WristMonitorHandle {
  group: THREE.Group;
  updateDisplay: (micLevel: number, micStatus: MicStatus, diagDetail: string, objectiveShort?: string) => void;
  dispose: () => void;
}

/** Sleek left-wrist tactical OLED showing crystal-clear Quest 3 Mic diagnostics & current goal. */
export function createWristwatch(): WristMonitorHandle {
  const group = new THREE.Group();
  group.name = 'left_wrist_mic_monitor';
  group.position.set(0.0, 0.048, 0.085);
  group.rotation.set(-0.6, 0.0, 0.0);

  const casingMat = new THREE.MeshStandardMaterial({ color: '#1a2028', roughness: 0.4, metalness: 0.85 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.039, 0.015, 16), casingMat);
  group.add(body);

  const ringMat = new THREE.MeshBasicMaterial({ color: '#7fd4ff' });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.037, 0.0022, 5, 20), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.008;
  group.add(ring);

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const dial = new THREE.Mesh(new THREE.CircleGeometry(0.035, 16), new THREE.MeshBasicMaterial({ map: tex }));
  dial.rotation.x = -Math.PI / 2;
  dial.position.y = 0.0085;
  group.add(dial);

  let lastKey = '';

  return {
    group,
    updateDisplay: (micLevel, micStatus, diagDetail, objectiveShort = '') => {
      const micStep = Math.round(micLevel * 10);
      const key = `${micStep}_${micStatus}_${diagDetail}_${objectiveShort}`;
      if (key === lastKey) return;
      lastKey = key;

      const accent =
        micStatus === 'listening' ? '#5fe39a' :
        micStatus === 'thinking' ? '#e8a24a' :
        micStatus === 'ok' ? '#7ae3a8' :
        micStatus === 'error' ? '#e85f56' :
        micStatus === 'ready' ? '#7fd4ff' : '#7b8a99';
      ringMat.color.set(accent);

      ctx.fillStyle = '#080c12';
      ctx.fillRect(0, 0, 256, 256);

      ctx.lineWidth = 8;
      ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      ctx.beginPath();
      ctx.arc(128, 128, 108, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = accent;
      ctx.beginPath();
      ctx.arc(128, 128, 108, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.08, micLevel));
      ctx.stroke();

      const header =
        micStatus === 'listening' ? 'ЗАПИС...' :
        micStatus === 'thinking' ? 'ВІДПРАВКА...' :
        micStatus === 'ok' ? 'МІКР: ОК' :
        micStatus === 'error' ? 'ПОМИЛКА' :
        micStatus === 'ready' ? 'МІКР: ГОТОВО' : 'МІКР: ВИМК';

      ctx.fillStyle = accent;
      ctx.font = '700 26px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(header, 128, 96);

      // Live horizontal VU bar
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(46, 114, 164, 16);
      ctx.fillStyle = accent;
      ctx.fillRect(46, 114, Math.max(6, Math.round(164 * micLevel)), 16);

      ctx.fillStyle = 'rgba(220, 232, 242, 0.85)';
      ctx.font = '600 17px system-ui, sans-serif';
      const detail = (diagDetail || objectiveShort || 'Тримай Y: голос').slice(0, 20);
      ctx.fillText(detail, 128, 162);

      if (objectiveShort && diagDetail) {
        ctx.fillStyle = 'rgba(155, 178, 198, 0.72)';
        ctx.font = '500 14px system-ui, sans-serif';
        ctx.fillText(objectiveShort.slice(0, 22), 128, 190);
      }

      tex.needsUpdate = true;
    },
    dispose: () => {
      tex.dispose();
      casingMat.dispose();
      ringMat.dispose();
      group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    },
  };
}

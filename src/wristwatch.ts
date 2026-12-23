import * as THREE from 'three';
import type { MicStatus } from './npcBrain';

export interface WristMonitorHandle {
  group: THREE.Group;
  updateDisplay: (micLevel: number, micStatus: MicStatus, crouching: boolean, sprinting: boolean) => void;
  dispose: () => void;
}

/** Sleek left-wrist tactical OLED mic & stance monitor (zero chrono/timer clutter). */
export function createWristwatch(): WristMonitorHandle {
  const group = new THREE.Group();
  group.name = 'left_wrist_mic_monitor';
  group.position.set(0.0, 0.048, 0.085);
  group.rotation.set(-0.6, 0.0, 0.0);

  const casingMat = new THREE.MeshStandardMaterial({ color: '#1b2129', roughness: 0.38, metalness: 0.88 });
  const strapMat = new THREE.MeshStandardMaterial({ color: '#0f1318', roughness: 0.9 });
  const strap = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.01, 6, 16), strapMat);
  strap.scale.set(1, 0.8, 0.7);
  strap.rotation.y = Math.PI / 2;
  strap.position.y = -0.024;
  group.add(strap);

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.039, 0.016, 20), casingMat);
  group.add(body);

  const ringMat = new THREE.MeshBasicMaterial({ color: '#7fd4ff' });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.037, 0.002, 6, 24), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.0086;
  group.add(ring);

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const dial = new THREE.Mesh(new THREE.CircleGeometry(0.035, 20), new THREE.MeshBasicMaterial({ map: tex }));
  dial.rotation.x = -Math.PI / 2;
  dial.position.y = 0.009;
  group.add(dial);

  let lastKey = '';

  return {
    group,
    updateDisplay: (micLevel, micStatus, crouching, sprinting) => {
      const micStep = Math.round(micLevel * 12);
      const stance = crouching ? 'crouch' : sprinting ? 'sprint' : 'stand';
      const key = `${micStep}_${micStatus}_${stance}`;
      if (key === lastKey) return;
      lastKey = key;

      const accent =
        micStatus === 'listening' ? '#7ae3a8' :
        micStatus === 'thinking' ? '#e8a24a' :
        micStatus === 'ready' ? '#7fd4ff' : '#7b8a99';
      ringMat.color.set(accent);

      ctx.fillStyle = '#090e14';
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

      // Microphone label
      const label =
        micStatus === 'listening' ? 'СЛУХАЄ' :
        micStatus === 'thinking' ? 'ДУМАЄ...' :
        micStatus === 'ready' ? 'МІКР. АВТО' : 'МІКР. ВИМК.';
      ctx.fillStyle = accent;
      ctx.textAlign = 'center';
      ctx.font = '700 22px system-ui, sans-serif';
      ctx.fillText(label, 128, 96);

      // Live VU bar
      const barW = 148;
      const barX = 128 - barW / 2;
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(barX, 118, barW, 18);
      ctx.fillStyle = accent;
      ctx.fillRect(barX, 118, barW * Math.min(1, micLevel), 18);

      // Stance readout (stealth / sprint!)
      ctx.fillStyle = crouching ? '#7ae3a8' : sprinting ? '#e8a24a' : '#d2e0ec';
      ctx.font = '700 20px ui-monospace, monospace';
      ctx.fillText(crouching ? 'ТИХО · ПРИСІВ' : sprinting ? 'СПРИНТ' : 'СТОЯЧИ', 128, 176);

      tex.needsUpdate = true;
    },
    dispose: () => {
      tex.dispose();
      casingMat.dispose();
      strapMat.dispose();
      ringMat.dispose();
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
    },
  };
}

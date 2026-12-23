import * as THREE from 'three';
import type { TimeMode } from './types';

export interface WristwatchHandle {
  group: THREE.Group;
  toggleButtonWorldPos: THREE.Vector3;
  rewindButtonWorldPos: THREE.Vector3;
  updateDisplay: (remainingTime: number, timeLimit: number, mode: TimeMode) => void;
  pressFeedback: (which: 'toggle' | 'rewind') => void;
  dispose: () => void;
}

export function createWristwatch(): WristwatchHandle {
  const group = new THREE.Group();
  group.name = 'left_wrist_chronometer';

  // Positioned naturally atop the left Quest 3 wrist controller facing the user's eyes
  group.position.set(0.0, 0.048, 0.088);
  group.rotation.set(-0.62, 0.0, 0.0);

  const titaniumMat = new THREE.MeshStandardMaterial({
    color: '#222b36',
    roughness: 0.32,
    metalness: 0.9,
  });

  const strapMat = new THREE.MeshStandardMaterial({
    color: '#10151c',
    roughness: 0.85,
    metalness: 0.1,
  });

  // Watch strap cuff
  const strap = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.011, 6, 18), strapMat);
  strap.scale.set(1.0, 0.82, 0.72);
  strap.rotation.y = Math.PI / 2;
  strap.position.set(0, -0.025, 0);
  group.add(strap);

  // Housing bezel
  const casing = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.041, 0.018, 24), titaniumMat);
  group.add(casing);

  // Emissive status ring encircling the glass dial
  const statusRingMat = new THREE.MeshBasicMaterial({ color: '#7fd4ff' });
  const statusRing = new THREE.Mesh(new THREE.TorusGeometry(0.039, 0.0022, 6, 28), statusRingMat);
  statusRing.rotation.x = Math.PI / 2;
  statusRing.position.y = 0.0095;
  group.add(statusRing);

  // High-contrast OLED dial canvas
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  const dial = new THREE.Mesh(
    new THREE.CircleGeometry(0.037, 24),
    new THREE.MeshBasicMaterial({ map: texture }),
  );
  dial.rotation.x = -Math.PI / 2;
  dial.position.y = 0.01;
  group.add(dial);

  // Physical side button: Play / Pause (cyan/red crown)
  const toggleBtnMat = new THREE.MeshBasicMaterial({ color: '#7fd4ff' });
  const toggleBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.014, 12), toggleBtnMat);
  toggleBtn.rotation.z = Math.PI / 2;
  toggleBtn.position.set(0.048, 0.002, -0.012);
  group.add(toggleBtn);

  // Physical side button: Rewind (amber crown)
  const rewindBtnMat = new THREE.MeshBasicMaterial({ color: '#f2a944' });
  const rewindBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.013, 12), rewindBtnMat);
  rewindBtn.rotation.z = Math.PI / 2;
  rewindBtn.position.set(0.048, 0.002, 0.016);
  group.add(rewindBtn);

  const toggleButtonWorldPos = new THREE.Vector3();
  const rewindButtonWorldPos = new THREE.Vector3();
  let lastDrawText = '';
  let pressTimerToggle = 0;
  let pressTimerRewind = 0;

  const updateDisplay = (remainingTime: number, timeLimit: number, mode: TimeMode) => {
    toggleBtn.getWorldPosition(toggleButtonWorldPos);
    rewindBtn.getWorldPosition(rewindButtonWorldPos);

    if (pressTimerToggle > 0) {
      pressTimerToggle -= 0.016;
      toggleBtn.position.x = 0.042;
    } else {
      toggleBtn.position.x = 0.048;
    }
    if (pressTimerRewind > 0) {
      pressTimerRewind -= 0.016;
      rewindBtn.position.x = 0.042;
    } else {
      rewindBtn.position.x = 0.048;
    }

    const accent =
      mode === 'running'
        ? remainingTime < 10
          ? '#f2a944'
          : '#ff7d75'
        : mode === 'rewinding'
          ? '#f2a944'
          : '#7fd4ff';

    statusRingMat.color.set(accent);
    toggleBtnMat.color.set(mode === 'running' ? '#ff7d75' : '#7fd4ff');

    const timeText = remainingTime.toFixed(1);
    const cacheKey = `${timeText}_${mode}`;
    if (cacheKey === lastDrawText) return;
    lastDrawText = cacheKey;

    ctx.fillStyle = '#060c14';
    ctx.fillRect(0, 0, 256, 256);

    // Circular progress arc
    const ratio = Math.max(0, Math.min(1, remainingTime / Math.max(1, timeLimit)));
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.arc(128, 128, 108, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.arc(128, 128, 108, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
    ctx.stroke();

    // Big crisp digits
    ctx.fillStyle = '#f2f7fc';
    ctx.textAlign = 'center';
    ctx.font = '700 66px ui-monospace, monospace';
    ctx.fillText(timeText, 128, 146);

    // Status label
    ctx.fillStyle = accent;
    ctx.font = '700 22px system-ui, sans-serif';
    const label = mode === 'running' ? 'ХОД' : mode === 'rewinding' ? 'ОТМОТКА' : 'ПАУЗА';
    ctx.fillText(label, 128, 188);

    ctx.fillStyle = 'rgba(180,210,235,0.75)';
    ctx.font = '600 16px ui-monospace, monospace';
    ctx.fillText('ПУСК / СБРОС', 128, 86);

    texture.needsUpdate = true;
  };

  const pressFeedback = (which: 'toggle' | 'rewind') => {
    if (which === 'toggle') pressTimerToggle = 0.16;
    else pressTimerRewind = 0.16;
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

  return {
    group,
    toggleButtonWorldPos,
    rewindButtonWorldPos,
    updateDisplay,
    pressFeedback,
    dispose,
  };
}

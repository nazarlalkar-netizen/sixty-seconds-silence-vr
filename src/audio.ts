import type { PropKind, TimeMode } from './types';

function createSoftClipper(ctx: AudioContext): WaveShaperNode {
  const shaper = ctx.createWaveShaper();
  const samples = 1024;
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * 1.4);
  }
  shaper.curve = curve;
  shaper.oversample = '2x';
  return shaper;
}

function createHallImpulse(ctx: AudioContext, durationSec: number, decay: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * durationSec);
  const impulse = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const env = Math.pow(1 - i / length, decay);
      data[i] = (Math.random() * 2 - 1) * env * 0.6;
    }
  }
  return impulse;
}

export class SilenceAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private organGain: GainNode | null = null;
  private organFilter: BiquadFilterNode | null = null;
  private ufoGain: GainNode | null = null;
  private ufoOscLow: OscillatorNode | null = null;
  private ufoOscSub: OscillatorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private unlocked = false;
  private muted = false;
  private currentMode: TimeMode = 'frozen';
  private tickAccumulator = 0;
  private tickParity = false;
  private pulsePhase = 0;
  private ufoPulseLevel = 0.35;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      this.ctx = new AudioCtor();
      this.buildGraph(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.unlocked = true;
    this.updateMixForMode(this.currentMode, 0.25);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public isUnlocked(): boolean {
    return this.unlocked;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.78, this.ctx.currentTime, 0.08);
    }
  }

  public getUfoPulseLevel(): number {
    return this.ufoPulseLevel;
  }

  private buildGraph(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.78;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.015;
    compressor.release.value = 0.22;

    master.connect(compressor);
    compressor.connect(ctx.destination);
    this.masterGain = master;

    // Shared white noise buffer for stopwatch transients & concrete impacts
    const nLen = Math.floor(ctx.sampleRate * 1.2);
    const nBuf = ctx.createBuffer(1, nLen, ctx.sampleRate);
    const nData = nBuf.getChannelData(0);
    for (let i = 0; i < nLen; i++) {
      nData[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = nBuf;

    // Lush synthetic cathedral/rooftop convolution reverb
    const reverb = ctx.createConvolver();
    reverb.buffer = createHallImpulse(ctx, 2.8, 2.4);
    const reverbGain = ctx.createGain();
    reverbGain.gain.value = 0.34;
    reverb.connect(reverbGain);
    reverbGain.connect(master);

    // 1. Hans Zimmer–inspired Organ / Dark Brass Stack (D minor pedal chord)
    const organFilter = ctx.createBiquadFilter();
    organFilter.type = 'lowpass';
    organFilter.frequency.value = 180;
    organFilter.Q.value = 1.6;

    const organGain = ctx.createGain();
    organGain.gain.value = 0.08;

    const clipper = createSoftClipper(ctx);
    organFilter.connect(clipper);
    clipper.connect(organGain);
    organGain.connect(master);
    organGain.connect(reverb);

    // D1, D2, F2 (minor 3rd), A2 (5th), D3
    const chordSpecs: { freq: number; detune: number; type: OscillatorType; gain: number }[] = [
      { freq: 36.71, detune: -4, type: 'sawtooth', gain: 0.24 },
      { freq: 36.71, detune: 5, type: 'triangle', gain: 0.22 },
      { freq: 73.42, detune: -7, type: 'sawtooth', gain: 0.22 },
      { freq: 73.42, detune: 6, type: 'sawtooth', gain: 0.19 },
      { freq: 87.31, detune: -4, type: 'sawtooth', gain: 0.11 }, // F2 ominous minor
      { freq: 110.0, detune: 3, type: 'sawtooth', gain: 0.16 }, // A2 fifth
      { freq: 146.83, detune: -3, type: 'triangle', gain: 0.1 }, // D3 organ pipe
    ];

    for (const spec of chordSpecs) {
      const osc = ctx.createOscillator();
      osc.type = spec.type;
      osc.frequency.value = spec.freq;
      osc.detune.value = spec.detune;
      const g = ctx.createGain();
      g.gain.value = spec.gain;
      osc.connect(g);
      g.connect(organFilter);
      osc.start();
    }
    this.organFilter = organFilter;
    this.organGain = organGain;

    // 2. Massive UFO Sub-Bass Heartbeat / Drone
    const ufoOscLow = ctx.createOscillator();
    ufoOscLow.type = 'sine';
    ufoOscLow.frequency.value = 39.5;
    const ufoOscSub = ctx.createOscillator();
    ufoOscSub.type = 'triangle';
    ufoOscSub.frequency.value = 58.9; // eerie tritone/fifth beating overtone

    const ufoSubMix = ctx.createGain();
    ufoSubMix.gain.value = 0.2;
    const ufoFilter = ctx.createBiquadFilter();
    ufoFilter.type = 'lowpass';
    ufoFilter.frequency.value = 115;

    const ufoGain = ctx.createGain();
    ufoGain.gain.value = 0.16;

    const ufoClip = createSoftClipper(ctx);
    ufoOscLow.connect(ufoFilter);
    ufoOscSub.connect(ufoSubMix);
    ufoSubMix.connect(ufoFilter);
    ufoFilter.connect(ufoClip);
    ufoClip.connect(ufoGain);
    ufoGain.connect(master);

    ufoOscLow.start();
    ufoOscSub.start();

    this.ufoOscLow = ufoOscLow;
    this.ufoOscSub = ufoOscSub;
    this.ufoGain = ufoGain;
  }

  public setTimeMode(mode: TimeMode): void {
    if (this.currentMode === mode) return;
    this.currentMode = mode;
    this.tickAccumulator = 0;
    this.updateMixForMode(mode, mode === 'running' ? 0.65 : 0.4);

    if (this.unlocked && this.ctx) {
      if (mode === 'running') {
        this.playBraamSting();
      } else if (mode === 'rewinding') {
        this.playRewindSweep();
      } else {
        this.playFreezeClick();
      }
    }
  }

  private updateMixForMode(mode: TimeMode, rampSec: number): void {
    if (!this.ctx || !this.organFilter || !this.organGain) return;
    const now = this.ctx.currentTime;
    if (mode === 'running') {
      this.organFilter.frequency.setTargetAtTime(980, now, rampSec);
      this.organGain.gain.setTargetAtTime(0.32, now, rampSec);
    } else if (mode === 'rewinding') {
      this.organFilter.frequency.setTargetAtTime(480, now, 0.25);
      this.organGain.gain.setTargetAtTime(0.22, now, 0.2);
    } else {
      this.organFilter.frequency.setTargetAtTime(165, now, 0.45);
      this.organGain.gain.setTargetAtTime(0.11, now, 0.45);
    }
  }

  public update(delta: number, remainingTime: number): void {
    // Organic ~0.34 Hz UFO breathing pulse (runs even before audio unlock so visuals + haptics stay alive!)
    this.pulsePhase += delta * (this.currentMode === 'running' ? 2.45 : 1.85);
    const waveA = Math.pow(0.5 + 0.5 * Math.sin(this.pulsePhase), 1.8);
    const waveB = 0.5 + 0.5 * Math.sin(this.pulsePhase * 0.43 + 1.2);
    this.ufoPulseLevel = Math.min(1, Math.max(0.08, waveA * 0.72 + waveB * 0.28));

    if (!this.unlocked || !this.ctx) return;

    const now = this.ctx.currentTime;
    if (this.ufoGain && this.ufoOscLow && this.ufoOscSub) {
      const baseVol = this.currentMode === 'running' ? 0.28 : 0.2;
      this.ufoGain.gain.setTargetAtTime(baseVol * (0.55 + this.ufoPulseLevel * 0.75), now, 0.08);
      this.ufoOscLow.frequency.setTargetAtTime(36.5 + this.ufoPulseLevel * 7.5, now, 0.1);
      this.ufoOscSub.frequency.setTargetAtTime(54.5 + this.ufoPulseLevel * 10.5, now, 0.1);
    }

    // Rhythmic stopwatch ticking (crisp Hans Zimmer tension!)
    this.tickAccumulator += delta;
    if (this.currentMode === 'running') {
      const interval = remainingTime < 10 ? 0.5 : 1.0;
      if (this.tickAccumulator >= interval) {
        this.tickAccumulator -= interval;
        this.playTick(this.tickParity, remainingTime < 10 ? 0.58 : 0.42);
        this.tickParity = !this.tickParity;
      }
    } else if (this.currentMode === 'rewinding') {
      if (this.tickAccumulator >= 0.11) {
        this.tickAccumulator = 0;
        this.playTick(this.tickParity, 0.22, true);
        this.tickParity = !this.tickParity;
      }
    } else {
      // Distant muted heartbeat tick every 2s in frozen silence
      if (this.tickAccumulator >= 2.0) {
        this.tickAccumulator -= 2.0;
        this.playTick(this.tickParity, 0.1);
        this.tickParity = !this.tickParity;
      }
    }
  }

  private playTick(high: boolean, volume: number, reverse = false): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Noise click transient
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = reverse ? (high ? 1300 : 980) : high ? 2650 : 1920;
    filter.Q.value = 5.5;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(volume, now + 0.0025);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.048);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    src.start(now, Math.random() * 0.4, 0.06);

    // Subtle crisp metallic body resonance
    const tone = this.ctx.createOscillator();
    tone.type = 'triangle';
    tone.frequency.setValueAtTime(high ? 1180 : 880, now);
    tone.frequency.exponentialRampToValueAtTime(high ? 520 : 390, now + 0.025);
    const tEnv = this.ctx.createGain();
    tEnv.gain.setValueAtTime(volume * 0.16, now);
    tEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);
    tone.connect(tEnv);
    tEnv.connect(this.masterGain);
    tone.start(now);
    tone.stop(now + 0.032);
  }

  private playBraamSting(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'sawtooth';
    osc1.frequency.setValueAtTime(73.42, now);
    osc2.frequency.setValueAtTime(74.1, now);

    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(1400, now);
    filt.frequency.exponentialRampToValueAtTime(180, now + 1.35);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.28, now + 0.03);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 1.45);

    osc1.connect(filt);
    osc2.connect(filt);
    filt.connect(env);
    env.connect(this.masterGain);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 1.5);
    osc2.stop(now + 1.5);
  }

  private playFreezeClick(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.28);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.24, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  private playRewindSweep(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(120, now);
    osc.frequency.exponentialRampToValueAtTime(660, now + 0.45);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.18, now + 0.22);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.6);
  }

  public playThawShimmer(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.exponentialRampToValueAtTime(1040, now + 0.14);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.055, now + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playUiClick(accent = false): void {
    if (!this.unlocked || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(accent ? 880 : 620, now);
    osc.frequency.exponentialRampToValueAtTime(accent ? 1320 : 440, now + 0.075);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.12, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playImpact(kind: PropKind, speed: number): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const strength = Math.min(1, Math.max(0.08, speed / 9.5));
    const now = this.ctx.currentTime;

    if (kind === 'glass') {
      // Bright crystalline chime burst
      for (const f of [1980, 2760, 3510]) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f + Math.random() * 140, now);
        const env = this.ctx.createGain();
        env.gain.setValueAtTime(strength * 0.08, now);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
        osc.connect(env);
        env.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + 0.18);
      }
      return;
    }

    if (kind === 'battery') {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(125, now + 0.25);
      const env = this.ctx.createGain();
      env.gain.setValueAtTime(strength * 0.2, now);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.28);
      return;
    }

    if (kind === 'barrel') {
      // Hollow metallic clang
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      const base = 165 + Math.random() * 35;
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.exponentialRampToValueAtTime(base * 0.72, now + 0.22);
      const env = this.ctx.createGain();
      env.gain.setValueAtTime(strength * 0.24, now);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.25);
    }

    // Thud noise for concrete/crate/barrel body
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = kind === 'debris' ? 240 : kind === 'crate' ? 420 : 680;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(strength * 0.26, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    src.connect(filt);
    filt.connect(env);
    env.connect(this.masterGain);
    src.start(now, Math.random() * 0.2, 0.16);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}

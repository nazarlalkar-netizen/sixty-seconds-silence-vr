import type { PropKind, TimeMode, WeatherMode } from './types';

function createSoftClipper(ctx: AudioContext): WaveShaperNode {
  const shaper = ctx.createWaveShaper();
  const samples = 1024;
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    curve[i] = Math.tanh(((i * 2) / samples - 1) * 1.45);
  }
  shaper.curve = curve;
  shaper.oversample = '2x';
  return shaper;
}

function createHallImpulse(ctx: AudioContext, durationSec: number, decay: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * durationSec);
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay) * 0.58;
    }
  }
  return buf;
}

export class SilenceAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private organFilter: BiquadFilterNode | null = null;
  private organGain: GainNode | null = null;
  private ufoGain: GainNode | null = null;
  private ufoOscLow: OscillatorNode | null = null;
  private rainGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private unlocked = false;
  private muted = false;
  private ducked = false;
  private currentMode: TimeMode = 'frozen';
  private weather: WeatherMode = 'storm';
  private tickAcc = 0;
  private tickParity = false;
  private pulsePhase = 0;
  private ufoPulseLevel = 0.25;
  private tensionBoost = 0;

  public unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.buildGraph(this.ctx);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    this.unlocked = true;
    this.updateMix(this.currentMode, 0.3);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.08);
    }
  }

  /** Smoothly duck background ambience (rain, thunder, UFO hum, organ) by ~62% while a character speaks. */
  public setSpeechDucking(ducked: boolean): void {
    this.ducked = ducked;
    if (this.ambienceBus && this.ctx) {
      const target = ducked ? 0.38 : 1.0;
      const tau = ducked ? 0.14 : 0.42;
      this.ambienceBus.gain.setTargetAtTime(target, this.ctx.currentTime, tau);
    }
  }

  public setWeather(w: WeatherMode): void {
    this.weather = w;
    if (this.rainGain && this.ctx) {
      const target = w === 'storm' && this.currentMode !== 'frozen' ? 0.14 : 0.02;
      this.rainGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.4);
    }
  }

  public setStoryTension(t: number): void {
    this.tensionBoost = Math.max(0, Math.min(1, t));
  }

  public getUfoPulseLevel(): number {
    return this.ufoPulseLevel;
  }

  private buildGraph(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.85;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    master.connect(comp);
    comp.connect(ctx.destination);
    this.masterGain = master;

    // Unified duckable ambience bus (rain, thunder, UFO hum, organ & reverb!)
    const ambienceBus = ctx.createGain();
    ambienceBus.gain.value = this.ducked ? 0.38 : 1.0;
    ambienceBus.connect(master);
    this.ambienceBus = ambienceBus;

    // Shared noise buffer for rain, stopwatch, radio static & impacts
    const nLen = Math.floor(ctx.sampleRate * 2.0);
    const nBuf = ctx.createBuffer(1, nLen, ctx.sampleRate);
    const nData = nBuf.getChannelData(0);
    for (let i = 0; i < nLen; i++) nData[i] = Math.random() * 2 - 1;
    this.noiseBuffer = nBuf;

    // Looping atmospheric night rain bed (bandpass-filtered pink-ish hiss)
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = nBuf;
    rainSrc.loop = true;
    const rainFilt = ctx.createBiquadFilter();
    rainFilt.type = 'bandpass';
    rainFilt.frequency.value = 1150;
    rainFilt.Q.value = 0.55;
    const rainGain = ctx.createGain();
    rainGain.gain.value = 0.02;
    rainSrc.connect(rainFilt);
    rainFilt.connect(rainGain);
    rainGain.connect(ambienceBus);
    rainSrc.start();
    this.rainGain = rainGain;

    // Procedural hall reverb
    const reverb = ctx.createConvolver();
    reverb.buffer = createHallImpulse(ctx, 2.8, 2.3);
    const revG = ctx.createGain();
    revG.gain.value = 0.34;
    reverb.connect(revG);
    revG.connect(ambienceBus);

    // Hans Zimmer–inspired dark D minor organ/brass stack
    const organFilt = ctx.createBiquadFilter();
    organFilt.type = 'lowpass';
    organFilt.frequency.value = 180;
    organFilt.Q.value = 1.5;
    const organGain = ctx.createGain();
    organGain.gain.value = 0.09;
    organFilt.connect(createSoftClipper(ctx));
    organFilt.connect(organGain);
    organGain.connect(ambienceBus);
    organGain.connect(reverb);

    for (const [freq, det, type, g] of [
      [36.71, -4, 'sawtooth', 0.24],
      [73.42, 5, 'sawtooth', 0.22],
      [87.31, -4, 'sawtooth', 0.12],
      [110.0, 3, 'sawtooth', 0.16],
      [146.83, -2, 'triangle', 0.1],
    ] as [number, number, OscillatorType, number][]) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      osc.detune.value = det;
      const gn = ctx.createGain();
      gn.gain.value = g;
      osc.connect(gn);
      gn.connect(organFilt);
      osc.start();
    }
    this.organFilter = organFilt;
    this.organGain = organGain;

    // Realistic eerie UFO low-frequency hum
    const ufoOsc = ctx.createOscillator();
    ufoOsc.type = 'sine';
    ufoOsc.frequency.value = 41.2;
    const ufoFilt = ctx.createBiquadFilter();
    ufoFilt.type = 'lowpass';
    ufoFilt.frequency.value = 95;
    const ufoGain = ctx.createGain();
    ufoGain.gain.value = 0.12;
    ufoOsc.connect(ufoFilt);
    ufoFilt.connect(ufoGain);
    ufoGain.connect(ambienceBus);
    ufoOsc.start();
    this.ufoOscLow = ufoOsc;
    this.ufoGain = ufoGain;
  }

  public setTimeMode(mode: TimeMode): void {
    if (mode === this.currentMode) return;
    this.currentMode = mode;
    this.tickAcc = 0;
    this.updateMix(mode, mode === 'running' ? 0.6 : 0.35);
    if (this.unlocked && this.ctx) {
      if (mode === 'running') this.playBraam();
      else if (mode === 'rewinding') this.playSweep(140, 620, 0.45);
      else this.playSweep(480, 65, 0.28);
    }
  }

  private updateMix(mode: TimeMode, ramp: number): void {
    if (!this.ctx || !this.organFilter || !this.organGain || !this.rainGain) return;
    const now = this.ctx.currentTime;
    const targetFilt = mode === 'running' ? 520 + this.tensionBoost * 780 : mode === 'rewinding' ? 420 : 155;
    const targetGain = mode === 'running' ? 0.18 + this.tensionBoost * 0.2 : mode === 'rewinding' ? 0.18 : 0.08;
    this.organFilter.frequency.setTargetAtTime(targetFilt, now, ramp);
    this.organGain.gain.setTargetAtTime(targetGain, now, ramp);
    const rainTarget = this.weather === 'storm' && mode === 'running' ? 0.14 : this.weather === 'storm' ? 0.02 : 0;
    this.rainGain.gain.setTargetAtTime(rainTarget, now, 0.3);
  }

  public update(delta: number, remainingTime: number, ufoProximity = 0.3): void {
    this.pulsePhase += delta * (this.currentMode === 'running' ? 2.2 : 1.5);
    const basePulse = Math.pow(0.5 + 0.5 * Math.sin(this.pulsePhase), 1.8);
    this.ufoPulseLevel = Math.min(1, Math.max(0.08, basePulse * (0.45 + ufoProximity * 0.65)));

    if (!this.unlocked || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (this.ufoGain && this.ufoOscLow) {
      const targetVol = (0.08 + ufoProximity * 0.28) * (0.5 + this.ufoPulseLevel * 0.7);
      this.ufoGain.gain.setTargetAtTime(targetVol, now, 0.12);
      this.ufoOscLow.frequency.setTargetAtTime(34 + this.ufoPulseLevel * 9 + ufoProximity * 8, now, 0.12);
    }

    this.tickAcc += delta;
    if (this.currentMode === 'running') {
      const interval = remainingTime < 10 ? 0.5 : 1.0;
      if (this.tickAcc >= interval) {
        this.tickAcc -= interval;
        this.playTick(this.tickParity, remainingTime < 10 ? 0.52 : 0.34);
        this.tickParity = !this.tickParity;
      }
    } else if (this.currentMode === 'rewinding') {
      if (this.tickAcc >= 0.12) {
        this.tickAcc = 0;
        this.playTick(this.tickParity, 0.2);
        this.tickParity = !this.tickParity;
      }
    } else if (this.tickAcc >= 2.2) {
      this.tickAcc = 0;
      this.playTick(this.tickParity, 0.08);
      this.tickParity = !this.tickParity;
    }
  }

  private playTick(high: boolean, vol: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = high ? 2500 : 1850;
    f.Q.value = 5.5;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    src.connect(f);
    f.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 0.5, 0.05);
  }

  private playBraam(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    for (const freq of [73.42, 74.1]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(1180, now);
      filt.frequency.exponentialRampToValueAtTime(160, now + 1.3);
      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.24, now + 0.03);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 1.35);
      osc.connect(filt);
      filt.connect(env);
      env.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 1.4);
    }
  }

  private playSweep(fromHz: number, toHz: number, dur: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(fromHz, now);
    osc.frequency.exponentialRampToValueAtTime(toHz, now + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur + 0.05);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.08);
  }

  public playRadioCrackle(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1800;
    f.Q.value = 2.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.22, now + 0.04);
    g.gain.linearRampToValueAtTime(0.08, now + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);
    src.connect(f);
    f.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 0.4, 0.7);
    this.playSweep(1420, 1420, 0.07);
  }

  public playGlassShatter(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    for (const f of [1950, 2680, 3420, 4190]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f + Math.random() * 320, now + Math.random() * 0.06);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22 + Math.random() * 0.14);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.38);
    }
  }

  public playChronoOpen(): void {
    this.playSweep(680, 95, 0.75);
  }

  public playThunder(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(195, now);
    filt.frequency.exponentialRampToValueAtTime(52, now + 2.4);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.42, now + 0.14);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 2.8);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.ambienceBus ?? this.masterGain);
    src.start(now, Math.random() * 0.2, 1.8);
  }

  public playHighFiveSlap(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    // Crisp high-mid clap transient
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1650, now);
    bp.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.45, now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 0.3, 0.1);
    this.playSweep(320, 120, 0.06);
  }

  public playTouchThud(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain) return;
    this.playSweep(180, 72, 0.08);
  }

  public playAlienHiss(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2400, now);
    bp.frequency.exponentialRampToValueAtTime(920, now + 0.45);
    bp.Q.value = 4.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 0.25, 0.55);
  }

  public playSparkCrackle(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 3200;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
    src.connect(f);
    f.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 0.3, 0.09);
  }

  public playUiClick(accent = false): void {
    this.playSweep(accent ? 760 : 540, accent ? 1120 : 380, 0.07);
  }

  public playThawShimmer(): void {
    this.playSweep(620, 960, 0.14);
  }

  public playImpact(kind: PropKind | 'shard', speed: number): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (kind === 'glass_bottle' || kind === 'glass_lamp' || kind === 'shard') {
      this.playSweep(2100 + Math.random() * 400, 1600, 0.08);
      return;
    }
    const vol = Math.min(0.28, Math.max(0.04, speed / 22));
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = kind === 'debris' ? 220 : kind === 'barrel' ? 540 : 360;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    src.connect(f);
    f.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 0.2, 0.16);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}

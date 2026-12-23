export type CharacterId = 'zhenya' | 'viktor' | 'yaroslav';

export type NpcAction =
  | 'idle'
  | 'follow_player'
  | 'come_to_player'
  | 'hide_in_booth'
  | 'go_to_bridge'
  | 'go_to_helipad'
  | 'point_at_ufo'
  | 'pick_up_nearest_item'
  | 'bring_item_to_player'
  | 'throw_item_at_alien'
  | 'use_flashlight'
  | 'cover_head'
  | 'argue_with_viktor'
  | 'high_five'
  | 'inspect_console'
  | 'help_up'
  | 'sneak_cover'
  | 'check_radio'
  | 'refuse';

export type NpcEmotion = 'neutral' | 'warm' | 'happy' | 'scared' | 'angry' | 'surprised' | 'suspicious';

export type MicStatus = 'off' | 'ready' | 'listening' | 'thinking' | 'ok' | 'error';

export interface NpcBrainResponse {
  ok: boolean;
  mode: 'gemini' | 'local_fallback';
  target_character: CharacterId;
  reply: string;
  heard_text?: string;
  emotion: NpcEmotion;
  action: NpcAction;
  target_object: string | null;
  fallback_clip: string;
  audio_base64: string | null;
  audio_mime?: string | null;
  tts_status?: string;
  needs_gemini_key?: boolean;
}

const SUPABASE_FUNCTION_URL = 'https://eakspuwzlmxfncimyzgc.supabase.co/functions/v1/npc-brain';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_lwoEpDfNE0MdaSIIEZbeIg_5Q3g81ze';

function getSessionId(): string {
  try {
    const key = 'silence_vr_session_id';
    let id = localStorage.getItem(key);
    if (!id) {
      id = `vr_${Math.random().toString(36).slice(2, 10)}_${Date.now()}`;
      localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return 'guest_session';
  }
}

/** Encode Float32 PCM chunks directly to a valid 16-bit mono RIFF WAV Base64 payload (guaranteed Quest 3 fallback!). */
function encodePcmChunksToWavBase64(chunks: Float32Array[], sourceSampleRate: number): { base64: string; bytesLen: number } {
  const targetRate = 16000;
  let totalLen = 0;
  for (let i = 0; i < chunks.length; i++) totalLen += chunks[i].length;
  const merged = new Float32Array(totalLen);
  let off = 0;
  for (let i = 0; i < chunks.length; i++) {
    merged.set(chunks[i], off);
    off += chunks[i].length;
  }
  const ratio = sourceSampleRate / targetRate;
  const outLen = Math.max(1, Math.floor(merged.length / ratio));
  const buf = new ArrayBuffer(44 + outLen * 2);
  const view = new DataView(buf);
  const writeStr = (p: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(p + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + outLen * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, outLen * 2, true);

  for (let i = 0; i < outLen; i++) {
    const srcIdx = Math.min(merged.length - 1, Math.floor(i * ratio));
    const s = Math.max(-1, Math.min(1, merged[srcIdx]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return { base64: btoa(bin), bytesLen: bytes.length };
}

function pickRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
  for (const mime of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // continue
    }
  }
  return '';
}

export class NpcBrainClient {
  private mediaRecorder: MediaRecorder | null = null;
  private mrChunks: BlobPart[] = [];
  private pcmChunks: Float32Array[] = [];
  private pcmNode: ScriptProcessorNode | null = null;
  private pcmSource: MediaStreamAudioSourceNode | null = null;
  private stream: MediaStream | null = null;
  private recording = false;
  private vadEnabled = false;
  private micCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private micData: Uint8Array<ArrayBuffer> | null = null;
  private micLevel = 0;
  private speechAboveMs = 0;
  private silenceBelowMs = 0;
  private status: MicStatus = 'off';
  private diagDetail = 'Тримай Y: голос';
  private diagResetTimer: number | null = null;
  private busy = false;

  private setDiag(status: MicStatus, detail: string, autoResetMs = 0): void {
    this.status = status;
    this.diagDetail = detail;
    if (this.diagResetTimer !== null) {
      window.clearTimeout(this.diagResetTimer);
      this.diagResetTimer = null;
    }
    if (autoResetMs > 0) {
      this.diagResetTimer = window.setTimeout(() => {
        if (!this.recording && !this.busy) {
          this.status = this.stream ? 'ready' : 'off';
          this.diagDetail = this.stream ? 'Тримай Y: голос' : 'Натисни МІКР';
        }
      }, autoResetMs);
    }
  }

  public async requestMicrophonePermission(): Promise<boolean> {
    if (!navigator.mediaDevices?.getUserMedia) {
      this.setDiag('error', 'НЕМАЄ getUserMedia');
      return false;
    }
    try {
      if (!this.stream) {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
      }
      if (!this.micCtx && this.stream) {
        const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (Ctor) {
          this.micCtx = new Ctor();
          const src = this.micCtx.createMediaStreamSource(this.stream);
          const analyser = this.micCtx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          this.pcmSource = src;
          this.analyser = analyser;
          this.micData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        }
      }
      if (this.micCtx?.state === 'suspended') {
        await this.micCtx.resume().catch(() => undefined);
      }
      if (this.status === 'off' || this.status === 'error') {
        this.setDiag('ready', 'Тримай Y: голос');
      }
      return true;
    } catch {
      this.setDiag('error', 'НЕМА ДОСТУПУ');
      return false;
    }
  }

  public getMicLevel(): number {
    return this.micLevel;
  }

  public getStatus(): MicStatus {
    return this.status;
  }

  public getDiagDetail(): string {
    return this.diagDetail;
  }

  public isVadEnabled(): boolean {
    return this.vadEnabled;
  }

  public async setVadEnabled(enabled: boolean): Promise<boolean> {
    if (enabled) {
      const ok = await this.requestMicrophonePermission();
      this.vadEnabled = ok;
      if (ok) this.setDiag('ready', 'АВТО-МІК ВКЛ');
      return ok;
    }
    this.vadEnabled = false;
    if (this.recording) this.cancelRecording();
    this.setDiag(this.stream ? 'ready' : 'off', this.stream ? 'Тримай Y: голос' : 'АВТО-МІК ВИМК');
    return false;
  }

  public isRecording(): boolean {
    return this.recording;
  }

  public cancelRecording(): void {
    if (this.mediaRecorder && this.recording) {
      this.mediaRecorder.onstop = null;
      try { this.mediaRecorder.stop(); } catch { /* silent */ }
    }
    this.teardownPcmCapture();
    this.recording = false;
    this.mrChunks = [];
    this.pcmChunks = [];
    this.speechAboveMs = 0;
    this.silenceBelowMs = 0;
    this.setDiag(this.stream ? 'ready' : 'off', 'Скасовано', 1500);
  }

  private teardownPcmCapture(): void {
    if (this.pcmNode) {
      try {
        this.pcmNode.disconnect();
        if (this.pcmSource) this.pcmSource.disconnect(this.pcmNode);
      } catch {
        // silent
      }
      this.pcmNode.onaudioprocess = null;
      this.pcmNode = null;
    }
  }

  public tickVad(
    deltaSec: number,
    onSpeechStart: () => void,
    onSpeechComplete: () => void,
  ): void {
    if (!this.analyser || !this.micData || !this.stream) {
      this.micLevel = 0;
      return;
    }
    this.analyser.getByteTimeDomainData(this.micData);
    let sumSq = 0;
    for (let i = 0; i < this.micData.length; i++) {
      const v = (this.micData[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / this.micData.length);
    this.micLevel = Math.min(1, rms * 6.5);

    if (!this.vadEnabled || this.busy) return;
    const ms = deltaSec * 1000;
    const threshold = 0.105; // Lowered for Quest 3 headset mics!

    if (!this.recording) {
      if (this.micLevel > threshold) {
        this.speechAboveMs += ms;
        if (this.speechAboveMs >= 160) {
          this.speechAboveMs = 0;
          this.silenceBelowMs = 0;
          void this.startPushToTalk().then((ok) => {
            if (ok) onSpeechStart();
          });
        }
      } else {
        this.speechAboveMs = Math.max(0, this.speechAboveMs - ms * 1.4);
      }
    } else {
      if (this.micLevel < threshold * 0.6) {
        this.silenceBelowMs += ms;
        if (this.silenceBelowMs >= 950) {
          this.silenceBelowMs = 0;
          onSpeechComplete();
        }
      } else {
        this.silenceBelowMs = 0;
      }
    }
  }

  public async startPushToTalk(): Promise<boolean> {
    if (this.recording || this.busy) return this.recording;
    const ok = await this.requestMicrophonePermission();
    if (!ok || !this.stream) return false;

    this.mrChunks = [];
    this.pcmChunks = [];

    // Always attach parallel raw PCM WAV capture as ironclad Quest 3 Browser fallback!
    if (this.micCtx && this.pcmSource) {
      try {
        const proc = this.micCtx.createScriptProcessor(4096, 1, 1);
        proc.onaudioprocess = (ev) => {
          if (!this.recording) return;
          const ch = ev.inputBuffer.getChannelData(0);
          if (this.pcmChunks.length < 40) {
            this.pcmChunks.push(new Float32Array(ch));
          }
        };
        this.pcmSource.connect(proc);
        proc.connect(this.micCtx.destination);
        this.pcmNode = proc;
      } catch {
        // MediaRecorder alone will handle it
      }
    }

    const preferredMime = pickRecorderMime();
    try {
      const mr = preferredMime
        ? new MediaRecorder(this.stream, { mimeType: preferredMime })
        : new MediaRecorder(this.stream);
      mr.ondataavailable = (evt) => {
        if (evt.data && evt.data.size > 0) this.mrChunks.push(evt.data);
      };
      mr.start(250);
      this.mediaRecorder = mr;
    } catch {
      this.mediaRecorder = null;
    }

    this.recording = true;
    this.setDiag('listening', 'Говори...');
    return true;
  }

  public stopPushToTalkAndAsk(
    preferredCharacter: CharacterId,
    worldContext: Record<string, unknown>,
  ): Promise<NpcBrainResponse | null> {
    if (!this.recording) return Promise.resolve(null);
    this.setDiag('thinking', 'ВІДПРАВКА...');
    this.busy = true;

    const finalizeWithPcmFallback = async (): Promise<NpcBrainResponse | null> => {
      this.teardownPcmCapture();
      if (this.pcmChunks.length === 0 || !this.micCtx) {
        this.busy = false;
        this.setDiag('error', 'НЕМА ЗВУКУ', 3500);
        return null;
      }
      const { base64, bytesLen } = encodePcmChunksToWavBase64(this.pcmChunks, this.micCtx.sampleRate);
      this.pcmChunks = [];
      if (bytesLen < 2000) {
        this.busy = false;
        this.setDiag('error', 'ТИША / КОРОТКО', 3000);
        return null;
      }
      const res = await this.ask({
        preferredCharacter,
        audioBase64: base64,
        audioMime: 'audio/wav',
        worldContext,
      });
      this.busy = false;
      return res;
    };

    const mr = this.mediaRecorder;
    if (!mr) {
      this.recording = false;
      return finalizeWithPcmFallback();
    }

    return new Promise((resolve) => {
      mr.onstop = async () => {
        this.recording = false;
        this.mediaRecorder = null;
        const blob = new Blob(this.mrChunks, { type: mr.mimeType || 'audio/webm' });
        this.mrChunks = [];
        // Quest Browser sometimes yields empty MediaRecorder blobs -> seamlessly fall back to raw PCM WAV!
        if (blob.size < 900) {
          resolve(await finalizeWithPcmFallback());
          return;
        }
        this.teardownPcmCapture();
        this.pcmChunks = [];
        const reader = new FileReader();
        reader.onloadend = async () => {
          const dataUrl = String(reader.result || '');
          const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
          const res = await this.ask({
            preferredCharacter,
            audioBase64: base64,
            audioMime: blob.type || 'audio/webm',
            worldContext,
          });
          this.busy = false;
          resolve(res);
        };
        reader.readAsDataURL(blob);
      };
      try {
        mr.stop();
      } catch {
        this.recording = false;
        this.mediaRecorder = null;
        void finalizeWithPcmFallback().then(resolve);
      }
    });
  }

  public async ask(params: {
    preferredCharacter: CharacterId;
    text?: string;
    audioBase64?: string;
    audioMime?: string;
    worldContext: Record<string, unknown>;
  }): Promise<NpcBrainResponse | null> {
    this.setDiag('thinking', 'ВІДПРАВКА...');
    try {
      const res = await fetch(SUPABASE_FUNCTION_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_PUBLISHABLE_KEY,
        },
        body: JSON.stringify({
          session_id: getSessionId(),
          preferred_character: params.preferredCharacter,
          text: params.text ?? '',
          audio_base64: params.audioBase64 ?? null,
          audio_mime: params.audioMime ?? 'audio/webm',
          world_context: params.worldContext,
        }),
      });
      if (!res.ok) {
        this.setDiag('error', `ПОМИЛКА ${res.status}`, 4000);
        return null;
      }
      const json = (await res.json()) as NpcBrainResponse;
      if (json.ok) {
        this.setDiag('ok', json.mode === 'gemini' ? 'GEMINI OK' : 'РЕЗЕРВ OK', 2600);
      } else {
        this.setDiag('error', 'ПОМИЛКА ВІДП.', 3500);
      }
      return json;
    } catch {
      this.setDiag('error', 'НЕМА ЗВ’ЯЗКУ', 4000);
      return null;
    }
  }
}

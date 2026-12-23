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

export type MicStatus = 'off' | 'ready' | 'listening' | 'thinking';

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

export class NpcBrainClient {
  private mediaRecorder: MediaRecorder | null = null;
  private chunks: BlobPart[] = [];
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
  private busy = false;

  public async requestMicrophonePermission(): Promise<boolean> {
    if (!navigator.mediaDevices?.getUserMedia) return false;
    try {
      if (!this.stream) {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      if (!this.micCtx && this.stream) {
        const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (Ctor) {
          this.micCtx = new Ctor();
          const src = this.micCtx.createMediaStreamSource(this.stream);
          const analyser = this.micCtx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          this.analyser = analyser;
          this.micData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        }
      }
      if (this.micCtx?.state === 'suspended') {
        void this.micCtx.resume();
      }
      if (this.status === 'off') this.status = 'ready';
      return true;
    } catch {
      return false;
    }
  }

  public getMicLevel(): number {
    return this.micLevel;
  }

  public getStatus(): MicStatus {
    return this.status;
  }

  public isVadEnabled(): boolean {
    return this.vadEnabled;
  }

  public async setVadEnabled(enabled: boolean): Promise<boolean> {
    if (enabled) {
      const ok = await this.requestMicrophonePermission();
      this.vadEnabled = ok;
      this.status = ok ? 'ready' : 'off';
      return ok;
    }
    this.vadEnabled = false;
    if (this.recording) this.cancelRecording();
    this.status = 'off';
    return false;
  }

  public isRecording(): boolean {
    return this.recording;
  }

  public cancelRecording(): void {
    if (this.mediaRecorder && this.recording) {
      this.mediaRecorder.onstop = null;
      try {
        this.mediaRecorder.stop();
      } catch {
        // silent
      }
    }
    this.recording = false;
    this.chunks = [];
    this.speechAboveMs = 0;
    this.silenceBelowMs = 0;
    this.status = this.vadEnabled ? 'ready' : 'off';
  }

  /** Tick real-time Voice Activity Detection (VAD) from live mic stream. */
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
    this.micLevel = Math.min(1, rms * 5.2);

    if (!this.vadEnabled || this.busy) return;
    const ms = deltaSec * 1000;
    const threshold = 0.16;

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
        this.speechAboveMs = Math.max(0, this.speechAboveMs - ms * 1.5);
      }
    } else {
      if (this.micLevel < threshold * 0.65) {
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
    try {
      this.chunks = [];
      const mr = new MediaRecorder(this.stream);
      mr.ondataavailable = (evt) => {
        if (evt.data.size > 0) this.chunks.push(evt.data);
      };
      mr.start();
      this.mediaRecorder = mr;
      this.recording = true;
      this.status = 'listening';
      return true;
    } catch {
      return false;
    }
  }

  public stopPushToTalkAndAsk(
    preferredCharacter: CharacterId,
    worldContext: Record<string, unknown>,
  ): Promise<NpcBrainResponse | null> {
    if (!this.recording || !this.mediaRecorder) return Promise.resolve(null);
    this.status = 'thinking';
    this.busy = true;
    return new Promise((resolve) => {
      const mr = this.mediaRecorder!;
      mr.onstop = async () => {
        this.recording = false;
        const blob = new Blob(this.chunks, { type: mr.mimeType || 'audio/webm' });
        if (blob.size < 1200) {
          this.busy = false;
          this.status = this.vadEnabled ? 'ready' : 'off';
          resolve(null);
          return;
        }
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
          this.status = this.vadEnabled ? 'ready' : 'off';
          resolve(res);
        };
        reader.readAsDataURL(blob);
      };
      mr.stop();
    });
  }

  public async ask(params: {
    preferredCharacter: CharacterId;
    text?: string;
    audioBase64?: string;
    audioMime?: string;
    worldContext: Record<string, unknown>;
  }): Promise<NpcBrainResponse | null> {
    this.status = 'thinking';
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
      if (!res.ok) return null;
      return (await res.json()) as NpcBrainResponse;
    } catch {
      return null;
    } finally {
      this.status = this.vadEnabled ? 'ready' : 'off';
    }
  }
}

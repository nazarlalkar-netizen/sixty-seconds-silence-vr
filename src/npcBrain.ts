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
  | 'refuse';

export type NpcEmotion = 'neutral' | 'warm' | 'happy' | 'scared' | 'angry' | 'surprised' | 'suspicious';

export interface NpcBrainResponse {
  ok: boolean;
  mode: 'gemini' | 'local_fallback';
  target_character: CharacterId;
  reply: string;
  emotion: NpcEmotion;
  action: NpcAction;
  target_object: string | null;
  fallback_clip: string;
  audio_base64: string | null;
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

  public async requestMicrophonePermission(): Promise<boolean> {
    if (!navigator.mediaDevices?.getUserMedia) return false;
    try {
      if (!this.stream) {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      return true;
    } catch {
      return false;
    }
  }

  public isRecording(): boolean {
    return this.recording;
  }

  public async startPushToTalk(): Promise<boolean> {
    if (this.recording) return true;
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
    return new Promise((resolve) => {
      const mr = this.mediaRecorder!;
      mr.onstop = async () => {
        this.recording = false;
        const blob = new Blob(this.chunks, { type: mr.mimeType || 'audio/webm' });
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
    }
  }
}

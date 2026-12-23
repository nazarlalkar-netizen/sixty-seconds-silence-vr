export type SpeakerId = 'zhenya' | 'viktor' | 'yaroslav';

export type SpeechPriority = 'banter' | 'reaction' | 'story' | 'player_reply';

export interface SpeechRequest {
  id: string;
  speaker: SpeakerId;
  priority: SpeechPriority;
  execute: (done: () => void) => void;
}

const PRIORITY_RANK: Record<SpeechPriority, number> = {
  banter: 0,
  reaction: 1,
  story: 2,
  player_reply: 3,
};

const MAX_QUEUE_LEN = 2;
const GAP_AFTER_LINE_MS = 260;

/**
 * Global single-speaker queue so Zhenya, Viktor, and Yaroslav never talk over each other.
 * Player replies hold highest priority; autonomous banter yields and expires gracefully.
 */
export class SpeechDirector {
  private queue: SpeechRequest[] = [];
  private active: SpeechRequest | null = null;
  private activeStartedAt = 0;
  private nextAllowedAt = 0;
  private onDuckChange: (ducked: boolean) => void;
  private onSpeakerChange: (speaker: SpeakerId | null) => void;
  private onInterrupt: (speaker: SpeakerId) => void;

  constructor(callbacks: {
    onDuckChange: (ducked: boolean) => void;
    onSpeakerChange: (speaker: SpeakerId | null) => void;
    onInterrupt: (speaker: SpeakerId) => void;
  }) {
    this.onDuckChange = callbacks.onDuckChange;
    this.onSpeakerChange = callbacks.onSpeakerChange;
    this.onInterrupt = callbacks.onInterrupt;
  }

  public getActiveSpeaker(): SpeakerId | null {
    return this.active?.speaker ?? null;
  }

  public isSpeaking(): boolean {
    return this.active !== null;
  }

  public enqueue(req: SpeechRequest): void {
    const rank = PRIORITY_RANK[req.priority];

    // Drop duplicate queued item from same speaker + id
    if (this.queue.some((q) => q.speaker === req.speaker && q.id === req.id)) return;

    // Player replies can cleanly interrupt autonomous banter or lower-priority reactions
    if (this.active) {
      const activeRank = PRIORITY_RANK[this.active.priority];
      if (req.priority === 'player_reply' && activeRank < PRIORITY_RANK.story) {
        const interrupted = this.active.speaker;
        this.active = null;
        this.onInterrupt(interrupted);
        this.startNow(req);
        return;
      }
      // Drop low-priority banter if someone is already speaking
      if (req.priority === 'banter') return;

      // Insert sorted by priority (highest first)
      if (this.queue.length >= MAX_QUEUE_LEN) {
        // Evict lowest-priority oldest entry if incoming is strictly higher or equal non-banter
        let dropIdx = -1;
        let minRank = rank + 1;
        for (let i = 0; i < this.queue.length; i++) {
          const qr = PRIORITY_RANK[this.queue[i].priority];
          if (qr < minRank) {
            minRank = qr;
            dropIdx = i;
          }
        }
        if (dropIdx === -1) return;
        this.queue.splice(dropIdx, 1);
      }

      let insertAt = this.queue.length;
      for (let i = 0; i < this.queue.length; i++) {
        if (rank > PRIORITY_RANK[this.queue[i].priority]) {
          insertAt = i;
          break;
        }
      }
      this.queue.splice(insertAt, 0, req);
      return;
    }

    if (performance.now() < this.nextAllowedAt && req.priority !== 'player_reply') {
      this.queue.push(req);
      return;
    }

    this.startNow(req);
  }

  private startNow(req: SpeechRequest): void {
    this.active = req;
    this.activeStartedAt = performance.now();
    this.onDuckChange(true);
    this.onSpeakerChange(req.speaker);
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      if (this.active !== req) return;
      this.active = null;
      this.nextAllowedAt = performance.now() + GAP_AFTER_LINE_MS;
      this.onSpeakerChange(null);
      if (this.queue.length === 0) {
        this.onDuckChange(false);
      }
    };
    req.execute(done);
  }

  public update(nowMs: number): void {
    // Safety watchdog so a broken audio decode never deadlocks the queue
    if (this.active && nowMs - this.activeStartedAt > 12000) {
      const dead = this.active;
      this.active = null;
      this.nextAllowedAt = nowMs + GAP_AFTER_LINE_MS;
      this.onInterrupt(dead.speaker);
      this.onSpeakerChange(null);
      if (this.queue.length === 0) this.onDuckChange(false);
    }
    if (!this.active && this.queue.length > 0 && nowMs >= this.nextAllowedAt) {
      const next = this.queue.shift()!;
      this.startNow(next);
    }
  }

  public clear(): void {
    if (this.active) {
      this.onInterrupt(this.active.speaker);
      this.active = null;
    }
    this.queue.length = 0;
    this.onSpeakerChange(null);
    this.onDuckChange(false);
  }
}

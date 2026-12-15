export type TTSStatus = 'idle' | 'speaking' | 'paused';

export interface TTSState {
  activeId: string | null;
  status: TTSStatus;
  supported: boolean;
}

type Listener = (state: TTSState) => void;

class TTSService {
  private activeId: string | null = null;
  private activeText = '';
  private charIndex = 0;
  private status: TTSStatus = 'idle';
  private listeners = new Set<Listener>();
  private currentUtterance: SpeechSynthesisUtterance | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('familyhub:audio-play', () => this.stop());
      window.addEventListener('familyhub:stop-playback', () => this.stop());
      window.addEventListener('beforeunload', () => this.stop());
    }
  }

  isSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  getState(): TTSState {
    return {
      activeId: this.activeId,
      status: this.status,
      supported: this.isSupported(),
    };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    const snapshot = this.getState();
    this.listeners.forEach((fn) => fn(snapshot));
  }

  private pickLanguageAndVoice(text: string, utterance: SpeechSynthesisUtterance) {
    try {
      const hasArabicUrduScript = /[\u0600-\u06FF]/.test(text);
      const voices = window.speechSynthesis.getVoices?.() || [];
      if (hasArabicUrduScript) {
        const match = voices.find(
          (v) =>
            v.lang.toLowerCase().startsWith('ur') ||
            v.lang.toLowerCase().startsWith('ar')
        );
        if (match) {
          utterance.voice = match;
          utterance.lang = match.lang;
          return;
        }
        utterance.lang = 'ur-PK';
      } else {
        const docLang = document?.documentElement?.lang || 'en-US';
        const langPrefix = docLang.split('-')[0].toLowerCase();
        const match =
          voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix) && v.default) ||
          voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));
        if (match) {
          utterance.voice = match;
          utterance.lang = match.lang;
        }
      }
    } catch {}
  }

  private startUtterance(id: string, fullText: string, offset = 0) {
    if (!this.isSupported()) return false;
    const textToSpeak = offset > 0 ? fullText.slice(offset).trimStart() : fullText.trim();
    if (!textToSpeak) {
      this.stop();
      return false;
    }

    try {
      window.dispatchEvent(
        new CustomEvent('familyhub:audio-play', { detail: { sourceId: `tts_${id}` } })
      );
    } catch {}

    try {
      window.speechSynthesis.cancel();
    } catch {}

    const utterance = new SpeechSynthesisUtterance(textToSpeak);
    utterance.rate = 0.98;
    this.pickLanguageAndVoice(textToSpeak, utterance);

    this.activeId = id;
    this.activeText = fullText;
    this.status = 'speaking';
    this.currentUtterance = utterance;

    utterance.onboundary = (event) => {
      if (this.currentUtterance !== utterance) return;
      if (typeof event.charIndex === 'number') {
        this.charIndex = offset + event.charIndex;
      }
    };

    utterance.onend = () => {
      if (this.currentUtterance !== utterance) return;
      this.activeId = null;
      this.activeText = '';
      this.charIndex = 0;
      this.status = 'idle';
      this.currentUtterance = null;
      this.emit();
    };

    utterance.onerror = () => {
      if (this.currentUtterance !== utterance) return;
      // Intentional cancel/pause cleanup sets currentUtterance = null beforehand
      this.activeId = null;
      this.activeText = '';
      this.charIndex = 0;
      this.status = 'idle';
      this.currentUtterance = null;
      this.emit();
    };

    this.emit();
    try {
      window.speechSynthesis.speak(utterance);
      return true;
    } catch {
      this.activeId = null;
      this.status = 'idle';
      this.currentUtterance = null;
      this.emit();
      return false;
    }
  }

  speak(id: string, text: string): boolean {
    if (!text.trim() || !this.isSupported()) return false;
    this.charIndex = 0;
    return this.startUtterance(id, text, 0);
  }

  pause(): void {
    if (!this.isSupported() || this.status !== 'speaking') return;
    const utt = this.currentUtterance;
    this.status = 'paused';
    try {
      window.speechSynthesis.pause();
      // Some mobile Android WebViews report paused=false because pause() is unsupported;
      // detach utterance callbacks cleanly and cancel so resume restarts from charIndex.
      window.setTimeout(() => {
        if (this.status === 'paused' && !window.speechSynthesis.paused) {
          this.currentUtterance = null;
          if (utt) {
            utt.onend = null;
            utt.onerror = null;
          }
          try {
            window.speechSynthesis.cancel();
          } catch {}
        }
      }, 60);
    } catch {
      this.currentUtterance = null;
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    this.emit();
  }

  resume(): void {
    if (!this.isSupported() || this.status !== 'paused' || !this.activeId) return;
    if (window.speechSynthesis.paused && this.currentUtterance) {
      try {
        window.speechSynthesis.resume();
        this.status = 'speaking';
        this.emit();
        return;
      } catch {}
    }
    // Fallback resume from tracked character index when native pause isn't supported
    this.startUtterance(this.activeId, this.activeText, this.charIndex);
  }

  togglePlayPause(id: string, text: string): boolean {
    if (!this.isSupported() || !text.trim()) return false;
    if (this.activeId === id) {
      if (this.status === 'speaking') {
        this.pause();
        return true;
      }
      if (this.status === 'paused') {
        this.resume();
        return true;
      }
    }
    return this.speak(id, text);
  }

  stop(): void {
    const utt = this.currentUtterance;
    this.currentUtterance = null;
    if (utt) {
      utt.onend = null;
      utt.onerror = null;
    }
    if (this.isSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    if (this.status !== 'idle' || this.activeId !== null) {
      this.activeId = null;
      this.activeText = '';
      this.charIndex = 0;
      this.status = 'idle';
      this.emit();
    }
  }
}

export const ttsService = new TTSService();

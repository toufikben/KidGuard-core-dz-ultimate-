export class AudioService {
  private static instance: AudioService;
  private audioCtx: AudioContext | null = null;
  private sirenOscillator: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenInterval: number | null = null;
  private isSirenActive: boolean = false;

  private constructor() {}

  public static getInstance(): AudioService {
    if (!AudioService.instance) {
      AudioService.instance = new AudioService();
    }
    return AudioService.instance;
  }

  /**
   * Triggers Web Audio Siren Synth
   */
  public startEmergencySiren(): void {
    if (this.isSirenActive) return;

    try {
      const AudioCtxClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!this.audioCtx) {
        this.audioCtx = new AudioCtxClass();
      }

      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume();
      }

      this.sirenOscillator = this.audioCtx.createOscillator();
      this.sirenGain = this.audioCtx.createGain();

      this.sirenOscillator.type = 'sawtooth';
      this.sirenGain.gain.setValueAtTime(0.3, this.audioCtx.currentTime);

      this.sirenOscillator.connect(this.sirenGain);
      this.sirenGain.connect(this.audioCtx.destination);

      let highFreq = true;
      this.sirenOscillator.frequency.setValueAtTime(700, this.audioCtx.currentTime);

      this.sirenOscillator.start();
      this.isSirenActive = true;

      // Alternating frequency siren pitch
      this.sirenInterval = window.setInterval(() => {
        if (!this.sirenOscillator || !this.audioCtx) return;
        const targetFreq = highFreq ? 1200 : 700;
        this.sirenOscillator.frequency.exponentialRampToValueAtTime(
          targetFreq,
          this.audioCtx.currentTime + 0.3
        );
        highFreq = !highFreq;
      }, 400);
    } catch (e) {
      console.warn('Failed to start audio siren', e);
    }
  }

  public stopEmergencySiren(): void {
    if (this.sirenInterval) {
      clearInterval(this.sirenInterval);
      this.sirenInterval = null;
    }

    if (this.sirenOscillator) {
      try {
        this.sirenOscillator.stop();
        this.sirenOscillator.disconnect();
      } catch (e) {
        console.warn('Error stopping oscillator', e);
      }
      this.sirenOscillator = null;
    }

    this.isSirenActive = false;
  }

  public isSirenRunning(): boolean {
    return this.isSirenActive;
  }

  /**
   * Plays a UI confirmation sound
   */
  public playUiBeep(): void {
    try {
      // Reuse the shared context: a new AudioContext per beep exhausts the
      // browser's context limit and later constructions fail silently.
      const AudioCtxClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!this.audioCtx) this.audioCtx = new AudioCtxClass();
      const ctx = this.audioCtx;
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.1, ctx.currentTime);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.onended = () => {
        try { osc.disconnect(); gain.disconnect(); } catch { /* already gone */ }
      };
      osc.start();
      osc.stop(ctx.currentTime + 0.15);
    } catch (e) {
      console.warn('UI Beep failed', e);
    }
  }
}

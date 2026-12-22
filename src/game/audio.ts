export type SfxId = "pickup" | "gold" | "hit" | "jump" | "bell" | "surge" | "smash" | "splash" | "scare" | "ui" | "win" | "lose" | "steal" | "start";

export class AudioSystem {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private nextNoteTime = 0;
  private step = 0;
  private musicPlaying = false;
  private disposed = false;
  muted: boolean;

  private readonly unlock = () => {
    this.ensureCtx();
  };

  constructor(initialMuted = false) {
    this.muted = initialMuted;
    window.addEventListener("pointerdown", this.unlock);
    window.addEventListener("keydown", this.unlock);
  }

  private ensureCtx(): AudioContext | null {
    if (this.disposed || this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(this.ctx.destination);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.45;
      this.musicGain.connect(this.master);

      const len = this.ctx.sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      let seed = 1234567;
      for (let i = 0; i < len; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        data[i] = (seed / 4294967296) * 2 - 1;
      }
      // Continuous filtered wind / surf bed controlled by riding speed.
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 420;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0.018;
      src.connect(filter).connect(this.windGain).connect(this.master);
      src.start();
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted) {
      if (this.master && this.ctx) this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    } else {
      const ctx = this.ensureCtx();
      if (ctx && this.master) this.master.gain.setTargetAtTime(0.55, ctx.currentTime, 0.05);
    }
    return this.muted;
  }

  setMuted(m: boolean): void {
    if (this.muted !== m) this.toggleMute();
  }

  setMusicPlaying(playing: boolean): void {
    this.musicPlaying = playing;
    if (playing && this.ctx) this.nextNoteTime = Math.max(this.nextNoteTime, this.ctx.currentTime + 0.05);
  }

  updateMotion(speedRatio: number, surging: boolean, active: boolean): void {
    if (!this.ctx || !this.windGain || this.muted) return;
    const target = active ? (surging ? 0.12 : 0.018 + speedRatio * 0.055) : 0.012;
    this.windGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.12);
  }

  updateMusic(surging: boolean, active: boolean): void {
    if (!this.musicPlaying || !active || this.muted || !this.ctx || !this.musicGain) return;
    const ctx = this.ctx;
    const stepDur = surging ? 0.19 : 0.255;
    const melody = [523.25, 659.25, 783.99, 659.25, 587.33, 659.25, 523.25, 392.0, 523.25, 659.25, 880.0, 783.99, 659.25, 587.33, 440.0, 523.25];
    const roots = [130.81, 110.0, 87.31, 98.0];
    if (this.nextNoteTime < ctx.currentTime - 0.2) this.nextNoteTime = ctx.currentTime;
    while (this.nextNoteTime < ctx.currentTime + 0.12) {
      const s = this.step++;
      const t = this.nextNoteTime;
      if (s % 2 === 0 || surging) this.pluck(melody[s % melody.length] * (surging && s % 4 === 2 ? 2 : 1), t, 0.13, 0.075);
      if (s % 4 === 0) this.tone("sine", roots[Math.floor(s / 8) % 4], roots[Math.floor(s / 8) % 4] * 0.99, t, 0.32, 0.11, this.musicGain);
      this.nextNoteTime += stepDur;
    }
  }

  private pluck(freq: number, t: number, dur: number, gain: number): void {
    if (!this.ctx || !this.musicGain) return;
    this.tone("triangle", freq, freq * 0.995, t, dur, gain, this.musicGain);
    this.tone("sine", freq * 2, freq * 2, t, dur * 0.6, gain * 0.28, this.musicGain);
  }

  private tone(type: OscillatorType, f0: number, f1: number, t: number, dur: number, gain: number, dest?: AudioNode): void {
    if (!this.ctx || !this.master) return;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f0), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(gain, t + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(env).connect(dest ?? this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private noise(t: number, dur: number, gain: number, filterFreq: number): void {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(filterFreq, t);
    filter.Q.value = 0.8;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(gain, t);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(env).connect(this.master);
    src.start(t, 0.1);
    src.stop(t + dur + 0.02);
  }

  sfx(id: SfxId): void {
    const ctx = this.ensureCtx();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    switch (id) {
      case "pickup": {
        const pitch = 680 + (this.step % 5) * 55;
        this.tone("sine", pitch, pitch * 1.42, t, 0.11, 0.16);
        break;
      }
      case "gold":
        this.tone("sine", 740, 1480, t, 0.22, 0.22);
        this.tone("triangle", 1110, 1760, t + 0.06, 0.22, 0.12);
        break;
      case "hit":
        this.noise(t, 0.25, 0.35, 700);
        this.tone("sawtooth", 190, 52, t, 0.32, 0.25);
        break;
      case "jump":
        this.tone("triangle", 260, 590, t, 0.16, 0.16);
        break;
      case "bell":
        // Classic double bicycle bell + cheeky pelican honk.
        for (const off of [0, 0.11]) {
          this.tone("sine", 1760, 1740, t + off, 0.42, 0.17);
          this.tone("sine", 2637, 2600, t + off, 0.28, 0.08);
        }
        this.tone("sawtooth", 430, 210, t + 0.16, 0.26, 0.09);
        this.tone("triangle", 310, 165, t + 0.2, 0.24, 0.14);
        break;
      case "surge":
        this.tone("sawtooth", 180, 520, t, 0.38, 0.11);
        this.noise(t, 0.42, 0.16, 1600);
        break;
      case "smash":
        this.noise(t, 0.24, 0.3, 950);
        this.tone("square", 240, 95, t, 0.14, 0.14);
        this.tone("sine", 660, 990, t + 0.06, 0.14, 0.12);
        break;
      case "splash":
        this.noise(t, 0.38, 0.28, 1400);
        this.tone("sine", 340, 140, t, 0.2, 0.12);
        break;
      case "scare":
        this.tone("sawtooth", 620, 360, t, 0.11, 0.1);
        this.tone("sawtooth", 710, 390, t + 0.1, 0.12, 0.09);
        break;
      case "steal":
        this.tone("sawtooth", 520, 180, t, 0.28, 0.16);
        this.noise(t, 0.18, 0.15, 2000);
        break;
      case "ui":
        this.tone("sine", 520, 660, t, 0.07, 0.12);
        break;
      case "start":
        this.tone("triangle", 392, 523, t, 0.12, 0.16);
        this.tone("triangle", 523, 784, t + 0.1, 0.22, 0.18);
        break;
      case "win":
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone("triangle", f, f, t + i * 0.13, 0.45, 0.2));
        break;
      case "lose":
        this.tone("sawtooth", 330, 110, t, 0.55, 0.18);
        this.tone("triangle", 240, 85, t + 0.18, 0.5, 0.16);
        break;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener("pointerdown", this.unlock);
    window.removeEventListener("keydown", this.unlock);
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== "closed") void ctx.close();
  }
}

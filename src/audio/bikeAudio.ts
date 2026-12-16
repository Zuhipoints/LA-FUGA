import type { TerrainHazardKind } from '../types/city';

export class BikeAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private skidGain: GainNode | null = null;
  private skidFilter: BiquadFilterNode | null = null;
  private muted = false;
  private lastFreehubTick = 0;
  private initialized = false;

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.35, this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.35;
    this.masterGain.connect(this.ctx.destination);

    // Procedural wind noise buffer
    const bufferSize = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 320;
    this.windFilter.Q.value = 0.8;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;

    noise.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.masterGain);

    // Gravel tire skid / drift channel
    this.skidFilter = this.ctx.createBiquadFilter();
    this.skidFilter.type = 'bandpass';
    this.skidFilter.frequency.value = 950;
    this.skidFilter.Q.value = 1.4;

    this.skidGain = this.ctx.createGain();
    this.skidGain.gain.value = 0;

    noise.connect(this.skidFilter);
    this.skidFilter.connect(this.skidGain);
    this.skidGain.connect(this.masterGain);

    noise.start();

    this.initialized = true;
  }

  public update(
    speedMs: number,
    isPedaling: boolean,
    onRoad: boolean,
    driftIntensity = 0,
    activeHazard: TerrainHazardKind | null = null
  ) {
    if (!this.initialized || !this.ctx || !this.windGain || !this.windFilter || this.muted) return;
    if (this.ctx.state !== 'running') return;

    const absSpeed = Math.abs(speedMs);
    const now = this.ctx.currentTime;

    // Wind rush above 4 m/s (~14 km/h) + coarse stone path rumble
    const windLevel = Math.max(0, Math.min(0.24, (absSpeed - 3.5) * 0.012));
    const rumbleBoost =
      activeHazard === 'stones' && absSpeed > 1.5
        ? Math.min(0.18, 0.055 + absSpeed * 0.013)
        : !onRoad && absSpeed > 1
        ? 0.06
        : 0;
    this.windGain.gain.setTargetAtTime(windLevel + rumbleBoost, now, 0.06);
    this.windFilter.frequency.setTargetAtTime(
      activeHazard === 'stones' ? 190 + absSpeed * 18 : 220 + absSpeed * 48,
      now,
      0.06
    );

    // Gravel skid hiss, water splash hiss, or rocky clatter
    if (this.skidGain && this.skidFilter) {
      let skidLevel =
        driftIntensity > 0.22 && absSpeed > 3.5
          ? Math.min(0.22, (driftIntensity - 0.22) * 0.28)
          : 0;
      let skidFreq = 720 + driftIntensity * 680;
      if (activeHazard === 'water' && absSpeed > 1.5) {
        skidLevel = Math.max(skidLevel, Math.min(0.26, 0.075 + absSpeed * 0.018));
        skidFreq = 1480 + absSpeed * 55;
      } else if (activeHazard === 'stones' && absSpeed > 1.8) {
        skidLevel = Math.max(skidLevel, Math.min(0.16, 0.045 + absSpeed * 0.01));
        skidFreq = 520 + absSpeed * 22;
      }
      this.skidGain.gain.setTargetAtTime(skidLevel, now, 0.04);
      this.skidFilter.frequency.setTargetAtTime(skidFreq, now, 0.05);
    }

    // Classic bicycle freehub clicks when coasting!
    if (!isPedaling && absSpeed > 1.8) {
      const clickInterval = Math.max(0.025, 0.22 / absSpeed);
      if (now - this.lastFreehubTick >= clickInterval) {
        this.lastFreehubTick = now;
        this.triggerFreehubClick(now);
      }
    }
  }

  private triggerFreehubClick(time: number) {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1750, time);
    osc.frequency.exponentialRampToValueAtTime(620, time + 0.012);

    gain.gain.setValueAtTime(0.055, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.015);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(time);
    osc.stop(time + 0.018);
  }

  public ringBell() {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const playDing = (start: number, freq: number) => {
      if (!this.ctx || !this.masterGain) return;
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc1.type = 'sine';
      osc2.type = 'sine';
      osc1.frequency.setValueAtTime(freq, start);
      osc2.frequency.setValueAtTime(freq * 2.01, start);

      gain.gain.setValueAtTime(0.22, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.55);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(this.masterGain);

      osc1.start(start);
      osc2.start(start);
      osc1.stop(start + 0.58);
      osc2.stop(start + 0.58);
    };

    playDing(now, 1980);
    playDing(now + 0.14, 2120);
  }

  public playCheckpoint(isFinal: boolean) {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = isFinal ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + i * 0.075;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }

  public playCrash() {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    // Low impact thump
    const thump = this.ctx.createOscillator();
    const thumpGain = this.ctx.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(140, now);
    thump.frequency.exponentialRampToValueAtTime(38, now + 0.22);
    thumpGain.gain.setValueAtTime(0.45, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    thump.connect(thumpGain);
    thumpGain.connect(this.masterGain);
    thump.start(now);
    thump.stop(now + 0.26);

    // Metallic rattle / gravel scrape
    const scrape = this.ctx.createOscillator();
    const scrapeGain = this.ctx.createGain();
    scrape.type = 'sawtooth';
    scrape.frequency.setValueAtTime(310, now + 0.03);
    scrape.frequency.exponentialRampToValueAtTime(95, now + 0.32);
    scrapeGain.gain.setValueAtTime(0.14, now + 0.03);
    scrapeGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    scrape.connect(scrapeGain);
    scrapeGain.connect(this.masterGain);
    scrape.start(now + 0.03);
    scrape.stop(now + 0.36);
  }

  public playElbowSwing() {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(115, now + 0.14);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playElbowImpact() {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.18);
    gain.gain.setValueAtTime(0.38, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  public playBikeCollisionSparks() {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    // Metallic frame clank + crisp spark snap
    const clank = this.ctx.createOscillator();
    const clankGain = this.ctx.createGain();
    clank.type = 'triangle';
    clank.frequency.setValueAtTime(840, now);
    clank.frequency.exponentialRampToValueAtTime(210, now + 0.11);
    clankGain.gain.setValueAtTime(0.28, now);
    clankGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    clank.connect(clankGain);
    clankGain.connect(this.masterGain);
    clank.start(now);
    clank.stop(now + 0.15);

    const sparkPing = this.ctx.createOscillator();
    const sparkGain = this.ctx.createGain();
    sparkPing.type = 'sine';
    sparkPing.frequency.setValueAtTime(2200, now);
    sparkPing.frequency.exponentialRampToValueAtTime(680, now + 0.09);
    sparkGain.gain.setValueAtTime(0.14, now);
    sparkGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    sparkPing.connect(sparkGain);
    sparkGain.connect(this.masterGain);
    sparkPing.start(now);
    sparkPing.stop(now + 0.11);
  }

  public playPowerupPickup() {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 987.77].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + i * 0.055;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  public playJump() {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.16);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playCanThrow() {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.14);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playBananaSlip() {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.16);
    osc.frequency.exponentialRampToValueAtTime(540, now + 0.34);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  public dispose() {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}

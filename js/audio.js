/**
 * Web Audio API 音效引擎（無須外部音檔，支援滾動木質滴答聲與中獎歡呼和弦）
 */
(function (global) {
  'use strict';

  const MUTE_KEY = 'classroom_wheel_muted_v1';

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = localStorage.getItem(MUTE_KEY) === 'true';
      this.lastTickTime = 0;
    }

    ensureContext() {
      if (this.muted) return null;
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return null;

      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setMuted(muted) {
      this.muted = Boolean(muted);
      localStorage.setItem(MUTE_KEY, String(this.muted));
    }

    isMuted() {
      return this.muted;
    }

    /**
     * 滾動滴答音效（每次指針撥過轉盤邊緣的釘子時觸發）
     * @param {number} speedRatio 0..1 之間，代表目前轉速比例
     */
    playTick(speedRatio = 0.5) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      // 防止極高速時音效過度重疊
      if (now - this.lastTickTime < 0.028) return;
      this.lastTickTime = now;

      const clampedSpeed = Math.max(0, Math.min(1, speedRatio));
      // 速度越慢音調越沉穩，速度越快越清脆
      const baseFreq = 620 + clampedSpeed * 380;

      // 主音（溫潤的木質撥片聲）
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.45, now + 0.045);

      const peakGain = 0.14 + clampedSpeed * 0.06;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peakGain, now + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.052);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.055);

      // 輕微高頻清脆點擊音
      const clickOsc = ctx.createOscillator();
      const clickGain = ctx.createGain();
      clickOsc.type = 'sine';
      clickOsc.frequency.setValueAtTime(baseFreq * 2.1, now);
      clickGain.gain.setValueAtTime(0.045, now);
      clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);

      clickOsc.connect(clickGain);
      clickGain.connect(ctx.destination);
      clickOsc.start(now);
      clickOsc.stop(now + 0.02);
    }

    /**
     * 中獎慶祝音效（明亮上行號角琶音 + 溫暖共鳴和弦）
     */
    playWinner() {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      // C5 - E5 - G5 - C6 慶祝琶音，最後加上燦爛高音和弦
      const notes = [
        { freq: 523.25, delay: 0.0, dur: 0.22, gain: 0.16, type: 'triangle' },
        { freq: 659.25, delay: 0.09, dur: 0.22, gain: 0.16, type: 'triangle' },
        { freq: 783.99, delay: 0.18, dur: 0.24, gain: 0.17, type: 'triangle' },
        { freq: 1046.5, delay: 0.28, dur: 0.65, gain: 0.2, type: 'triangle' },
        // 和聲伴奏
        { freq: 523.25, delay: 0.28, dur: 0.62, gain: 0.1, type: 'sine' },
        { freq: 659.25, delay: 0.28, dur: 0.62, gain: 0.1, type: 'sine' },
        { freq: 783.99, delay: 0.28, dur: 0.62, gain: 0.1, type: 'sine' },
        // 高音閃耀點綴
        { freq: 1318.5, delay: 0.42, dur: 0.45, gain: 0.08, type: 'sine' },
        { freq: 1567.98, delay: 0.5, dur: 0.5, gain: 0.09, type: 'sine' }
      ];

      notes.forEach((n) => {
        const start = now + n.delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = n.type;
        osc.frequency.setValueAtTime(n.freq, start);

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(n.gain, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + n.dur);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + n.dur + 0.03);
      });
    }

    /**
     * 重置或操作提示音
     */
    playReset() {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      [440, 587.33].forEach((freq, idx) => {
        const start = now + idx * 0.07;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(0.1, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.2);
      });
    }
  }

  global.SoundEngine = SoundEngine;
})(window);

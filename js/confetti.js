/**
 * 高畫質全螢幕彩帶粒子特效引擎
 */
(function (global) {
  'use strict';

  const COLORS = [
    '#D95D39', // terracotta coral
    '#F0A202', // warm marigold
    '#2A9D8F', // sage teal
    '#2B6CB0', // ocean cobalt
    '#E76F51', // sunset coral
    '#6B4E71', // warm plum
    '#E9C46A', // gold
    '#3B82F6'  // bright azure
  ];

  class ConfettiEngine {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.particles = [];
      this.rafId = null;
      this.resize();
      window.addEventListener('resize', () => this.resize());
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.canvas.width = Math.floor(this.width * dpr);
      this.canvas.height = Math.floor(this.height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    /**
     * 從左右兩側與畫面中央上方發射慶祝彩帶
     */
    burst() {
      this.resize();
      const w = this.width;
      const h = this.height;

      // 左側禮砲
      this.spawnCannon(w * 0.08, h * 0.65, -Math.PI / 3, 55);
      // 右側禮砲
      this.spawnCannon(w * 0.92, h * 0.65, (-2 * Math.PI) / 3, 55);
      // 中央頂端綻放
      this.spawnCannon(w * 0.5, h * 0.35, -Math.PI / 2, 65, Math.PI * 1.4);

      // 第二波延遲補強，延長慶祝感
      setTimeout(() => {
        this.spawnCannon(w * 0.25, h * 0.45, -Math.PI / 2.4, 35, Math.PI * 0.9);
        this.spawnCannon(w * 0.75, h * 0.45, (-1.4 * Math.PI) / 2.4, 35, Math.PI * 0.9);
        this.startLoop();
      }, 320);

      this.startLoop();
    }

    spawnCannon(x, y, baseAngle, count, spread = 0.75) {
      for (let i = 0; i < count; i++) {
        const angle = baseAngle + (Math.random() - 0.5) * spread;
        const speed = 7 + Math.random() * 13;
        const shapes = ['ribbon', 'rect', 'circle'];
        const shape = shapes[Math.floor(Math.random() * shapes.length)];

        this.particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - Math.random() * 3,
          gravity: 0.22 + Math.random() * 0.12,
          drag: 0.985,
          w: shape === 'ribbon' ? 6 + Math.random() * 5 : 8 + Math.random() * 6,
          h: shape === 'ribbon' ? 14 + Math.random() * 10 : 6 + Math.random() * 5,
          color: COLORS[Math.floor(Math.random() * COLORS.length)],
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.24,
          tilt: Math.random() * Math.PI * 2,
          vTilt: 0.1 + Math.random() * 0.16,
          shape,
          alpha: 1,
          life: 0,
          maxLife: 135 + Math.floor(Math.random() * 75)
        });
      }
    }

    startLoop() {
      if (this.rafId !== null) return;
      const tick = () => {
        this.updateAndDraw();
        if (this.particles.length > 0) {
          this.rafId = requestAnimationFrame(tick);
        } else {
          this.rafId = null;
          this.ctx.clearRect(0, 0, this.width, this.height);
        }
      };
      this.rafId = requestAnimationFrame(tick);
    }

    updateAndDraw() {
      const ctx = this.ctx;
      ctx.clearRect(0, 0, this.width, this.height);

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life++;
        p.vx *= p.drag;
        p.vy = p.vy * p.drag + p.gravity;
        p.x += p.vx + Math.sin(p.tilt) * 0.6;
        p.y += p.vy;
        p.rotation += p.vRot;
        p.tilt += p.vTilt;

        if (p.life > p.maxLife * 0.7) {
          p.alpha = Math.max(0, 1 - (p.life - p.maxLife * 0.7) / (p.maxLife * 0.3));
        }

        if (p.life >= p.maxLife || p.y > this.height + 60 || p.alpha <= 0.01) {
          this.particles.splice(i, 1);
          continue;
        }

        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.scale(1, Math.cos(p.tilt));
        ctx.fillStyle = p.color;

        if (p.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, p.w * 0.45, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        }
        ctx.restore();
      }
    }

    clear() {
      this.particles = [];
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      this.ctx.clearRect(0, 0, this.width, this.height);
    }
  }

  global.ConfettiEngine = ConfettiEngine;
})(window);

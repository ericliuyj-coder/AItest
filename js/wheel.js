/**
 * 高畫質大轉盤繪製與 5 秒緩慢減速物理引擎
 */
(function (global) {
  'use strict';

  const TWO_PI = Math.PI * 2;
  const POINTER_ANGLE = 1.5 * Math.PI; // 12 點鐘方向指針

  // 協調溫潤、高對比度的現代學院色票（適合教室投影機高亮度閱讀）
  const PALETTE = [
    { bg: '#C84B31', fg: '#FFFDF9' }, // 陶土紅
    { bg: '#E39D25', fg: '#1D232A' }, // 琥珀金
    { bg: '#2A7B76', fg: '#FFFDF9' }, // 松石綠
    { bg: '#2B5B84', fg: '#FFFDF9' }, // 靛藍
    { bg: '#D96F32', fg: '#FFFDF9' }, // 暖橘
    { bg: '#5C7F4D', fg: '#FFFDF9' }, // 橄欖綠
    { bg: '#8B4A62', fg: '#FFFDF9' }, // 梅子紅
    { bg: '#3E7CB1', fg: '#FFFDF9' }  // 晴空藍
  ];

  class LuckyWheel {
    constructor(canvas, options = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.onTick = options.onTick || (() => {});
      this.onPointerKick = options.onPointerKick || (() => {});
      this.durationMs = options.durationMs || 5000;

      this.items = [];
      this.rotation = 0;
      this.isSpinning = false;
      this.highlightIndex = -1;
      this.rafId = null;

      this.setupResize();
    }

    setupResize() {
      const resize = () => {
        const parent = this.canvas.parentElement;
        if (!parent) return;
        const rect = parent.getBoundingClientRect();
        const cssSize = Math.max(260, Math.floor(Math.min(rect.width, rect.height || rect.width)));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        this.size = cssSize;
        this.canvas.width = Math.floor(cssSize * dpr);
        this.canvas.height = Math.floor(cssSize * dpr);
        this.canvas.style.width = `${cssSize}px`;
        this.canvas.style.height = `${cssSize}px`;
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.draw();
      };

      resize();
      if (typeof ResizeObserver !== 'undefined') {
        this._ro = new ResizeObserver(resize);
        this._ro.observe(this.canvas.parentElement);
      } else {
        window.addEventListener('resize', resize);
      }
    }

    setItems(items) {
      this.items = Array.isArray(items) ? [...items] : [];
      this.highlightIndex = -1;
      this.draw();
    }

    getSliceColor(index, total) {
      const len = PALETTE.length;
      let colorIdx = index % len;
      // 避免最後一格與第一格撞色
      if (total > 1 && index === total - 1 && colorIdx === 0) {
        colorIdx = Math.floor(len / 2);
      }
      return PALETTE[colorIdx];
    }

    /**
     * 開始抽籤：約 5 秒平滑減速，並保證回傳結果與指針停留位置完全一致
     */
    spin() {
      if (this.isSpinning || this.items.length === 0) {
        return Promise.resolve(null);
      }

      this.isSpinning = true;
      this.highlightIndex = -1;

      const n = this.items.length;
      const sliceAngle = TWO_PI / n;

      // 使用加密安全隨機數挑選本次中獎者
      const winnerIndex = this.secureRandomInt(n);
      // 讓指針停在該扇形內側安全區間（20% ~ 80%），避免停在格線上產生爭議
      const insideOffset = 0.2 + Math.random() * 0.6;
      const targetLocalAngle = (winnerIndex + insideOffset) * sliceAngle;

      const startRotation = this.rotation;
      const desiredMod = ((POINTER_ANGLE - targetLocalAngle) % TWO_PI + TWO_PI) % TWO_PI;
      const currentMod = ((startRotation % TWO_PI) + TWO_PI) % TWO_PI;
      const deltaMod = ((desiredMod - currentMod) % TWO_PI + TWO_PI) % TWO_PI;

      // 6 到 9 圈的暢快旋轉，在 5 秒內緩慢停下
      const fullTurns = 6 + Math.floor(Math.random() * 4);
      const totalDelta = fullTurns * TWO_PI + deltaMod;
      const duration = this.durationMs;
      const startTime = performance.now();

      let lastPegIdx = Math.floor((startRotation - POINTER_ANGLE) / sliceAngle);

      return new Promise((resolve) => {
        const step = (now) => {
          const elapsed = now - startTime;
          const t = Math.min(1, elapsed / duration);

          // Quartic-quintic 混合緩出：前段明快、後段 2 秒極具張力地緩慢滑停
          const eased = 1 - Math.pow(1 - t, 4.3);
          const speedRatio = Math.pow(1 - t, 3.3);

          this.rotation = startRotation + totalDelta * eased;

          // 偵測釘子／格線劃過 12 點鐘指針
          const currentPegIdx = Math.floor((this.rotation - POINTER_ANGLE) / sliceAngle);
          if (currentPegIdx !== lastPegIdx) {
            lastPegIdx = currentPegIdx;
            this.onTick(speedRatio);
            this.onPointerKick(speedRatio);
          }

          this.draw();

          if (t < 1) {
            this.rafId = requestAnimationFrame(step);
          } else {
            this.rafId = null;
            // 正規化旋轉角度避免數值過大
            this.rotation = ((this.rotation % TWO_PI) + TWO_PI) % TWO_PI;
            this.isSpinning = false;

            // 二次驗證實際落在指針下的索引
            const localAtPointer = ((POINTER_ANGLE - this.rotation) % TWO_PI + TWO_PI) % TWO_PI;
            const landedIndex = Math.floor(localAtPointer / sliceAngle) % n;
            this.highlightIndex = landedIndex;
            this.draw();

            resolve({
              index: landedIndex,
              name: this.items[landedIndex]
            });
          }
        };

        this.rafId = requestAnimationFrame(step);
      });
    }

    secureRandomInt(max) {
      if (global.crypto && global.crypto.getRandomValues) {
        const arr = new Uint32Array(1);
        const limit = Math.floor(0xffffffff / max) * max;
        let r;
        do {
          global.crypto.getRandomValues(arr);
          r = arr[0];
        } while (r >= limit);
        return r % max;
      }
      return Math.floor(Math.random() * max);
    }

    draw() {
      const ctx = this.ctx;
      const size = this.size || 480;
      const cx = size / 2;
      const cy = size / 2;
      const outerRadius = size / 2 - 12;
      const wheelRadius = outerRadius - 14;

      ctx.clearRect(0, 0, size, size);

      // 1. 柔和外陰影與溫潤金屬外框
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, outerRadius, 0, TWO_PI);
      ctx.fillStyle = '#242D3C';
      ctx.shadowColor = 'rgba(28, 36, 48, 0.18)';
      ctx.shadowBlur = 22;
      ctx.shadowOffsetY = 8;
      ctx.fill();
      ctx.restore();

      // 外框精緻細金環
      ctx.beginPath();
      ctx.arc(cx, cy, outerRadius - 2, 0, TWO_PI);
      ctx.strokeStyle = 'rgba(240, 198, 116, 0.45)';
      ctx.lineWidth = 2;
      ctx.stroke();

      const n = this.items.length;

      // 空名單狀態
      if (n === 0) {
        ctx.beginPath();
        ctx.arc(cx, cy, wheelRadius, 0, TWO_PI);
        ctx.fillStyle = '#F2EFE9';
        ctx.fill();
        ctx.strokeStyle = '#DDD6C8';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = '#5D6674';
        ctx.font = `600 ${Math.max(15, Math.round(size * 0.036))}px "Noto Sans TC", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('目前沒有尚未抽過的同學', cx, cy - 12);

        ctx.fillStyle = '#8A93A2';
        ctx.font = `400 ${Math.max(12, Math.round(size * 0.026))}px "Noto Sans TC", sans-serif`;
        ctx.fillText('請選擇課程或點擊「重置本週名單」', cx, cy + 16);
        return;
      }

      const sliceAngle = TWO_PI / n;

      // 2. 繪製每個學生扇形
      for (let i = 0; i < n; i++) {
        const start = this.rotation + i * sliceAngle;
        const end = start + sliceAngle;
        const color = this.getSliceColor(i, n);

        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, wheelRadius, start, end);
        ctx.closePath();

        ctx.fillStyle = color.bg;
        ctx.fill();

        // 若為剛抽中的格子，加上溫暖金光高亮
        if (i === this.highlightIndex) {
          ctx.fillStyle = 'rgba(255, 248, 220, 0.24)';
          ctx.fill();
        }

        // 細緻分隔線
        ctx.strokeStyle = 'rgba(255, 253, 249, 0.72)';
        ctx.lineWidth = n > 30 ? 1 : 2;
        ctx.stroke();

        // 繪製學生姓名
        this.drawSliceLabel(ctx, cx, cy, wheelRadius, start, sliceAngle, this.items[i], color.fg, n);
      }

      // 3. 內圈微妙立體光暈
      const innerGloss = ctx.createRadialGradient(cx, cy, wheelRadius * 0.12, cx, cy, wheelRadius);
      innerGloss.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
      innerGloss.addColorStop(0.75, 'rgba(255, 255, 255, 0)');
      innerGloss.addColorStop(1, 'rgba(18, 24, 34, 0.12)');
      ctx.beginPath();
      ctx.arc(cx, cy, wheelRadius, 0, TWO_PI);
      ctx.fillStyle = innerGloss;
      ctx.fill();

      // 4. 外框節點鉚釘（隨轉盤旋轉，強化速度與減速視覺）
      const pegStep = n > 48 ? Math.ceil(n / 48) : 1;
      const pegOrbit = wheelRadius + 7;
      for (let i = 0; i < n; i += pegStep) {
        const angle = this.rotation + i * sliceAngle;
        const px = cx + Math.cos(angle) * pegOrbit;
        const py = cy + Math.sin(angle) * pegOrbit;

        ctx.beginPath();
        ctx.arc(px, py, 3.2, 0, TWO_PI);
        ctx.fillStyle = '#F3CF7A';
        ctx.fill();
        ctx.strokeStyle = '#9A6F1C';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }

    drawSliceLabel(ctx, cx, cy, radius, startAngle, sliceAngle, rawText, color, total) {
      const midAngle = startAngle + sliceAngle / 2;

      // 根據人數與轉盤半徑自動計算最易讀字級
      let fontSize;
      if (total <= 6) {
        fontSize = Math.round(radius * 0.105);
      } else if (total <= 12) {
        fontSize = Math.round(radius * 0.088);
      } else if (total <= 20) {
        fontSize = Math.round(radius * 0.072);
      } else if (total <= 32) {
        fontSize = Math.round(radius * 0.058);
      } else if (total <= 48) {
        fontSize = Math.round(radius * 0.048);
      } else {
        fontSize = Math.max(9, Math.round(radius * 0.04));
      }

      const maxFontByArc = Math.max(9, Math.floor(radius * 0.62 * sliceAngle * 0.72));
      fontSize = Math.max(9, Math.min(fontSize, maxFontByArc, 22));

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(midAngle);

      ctx.fillStyle = color;
      ctx.font = `600 ${fontSize}px "Noto Sans TC", "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';

      const outerPad = radius - (total > 30 ? 14 : 20);
      const maxTextWidth = radius * 0.56;
      const label = this.truncateText(ctx, rawText, maxTextWidth);

      // 加上細微文字陰影確保所有底色皆極致清晰
      ctx.shadowColor = color === '#FFFDF9' ? 'rgba(0, 0, 0, 0.25)' : 'rgba(255, 255, 255, 0.35)';
      ctx.shadowBlur = 2;
      ctx.fillText(label, outerPad, 0);
      ctx.restore();
    }

    truncateText(ctx, text, maxWidth) {
      if (ctx.measureText(text).width <= maxWidth) return text;
      let str = text;
      while (str.length > 1 && ctx.measureText(str + '…').width > maxWidth) {
        str = str.slice(0, -1);
      }
      return str + '…';
    }
  }

  global.LuckyWheel = LuckyWheel;
})(window);

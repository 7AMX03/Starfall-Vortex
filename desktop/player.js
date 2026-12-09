/* Starfall Vortex — 音轨播放（Web Audio 精确时钟）
 *
 * 早期版本的歌曲由 Web Audio 实时合成；之后改为播放谱面自带的 ogg，用 <audio> 元素实现
 * start/pause/resume/getTime 接口。现在进一步把主时钟换成 AudioContext.currentTime：
 * 音轨 fetch + decodeAudioData 预解码成 AudioBuffer，播放用 AudioBufferSourceNode 提前调度，
 * 判定时间由 getTimeAt(event.timeStamp) 从音频时钟反算，不再受渲染帧抖动影响。
 * 解码失败时退回 <audio> 元素，保证游戏仍然可玩。
 */
(function (global) {
  'use strict';

  // 直接在当前 AudioContext 时刻调度。currentTime 本身就是音频硬件时钟，
  // 不需要额外提前量；暂停恢复时也不会因为“提前调度”而出现时间倒退。
  const SCHEDULE_LEAD = 0;

  function perfNow() {
    return global.performance && typeof global.performance.now === 'function'
      ? global.performance.now()
      : Date.now();
  }

  function AudioPlayer() {
    this.ctx = null;
    this.gain = null;            // 音乐轨 Gain（保持旧接口）
    this.master = null;
    this.musicGain = null;
    this.hitGain = null;
    this.volMaster = 1;
    this.volMusic = 1;
    this.volEffect = 0.8;
    this.analyser = null;        // 音乐轨频谱分析（预留接口；当前音量条用的是试听音轨自己的 analyser）
    this.hitBuffer = null;       // 当前打击音
    this.hitUrl = '';
    this.noiseBuffer = null;
    this.buffer = null;          // 预解码后的 AudioBuffer
    this.bufferUrl = '';         // buffer 对应的 URL，重开同一首歌不再重新解码
    this.source = null;
    this.url = '';
    this.offset = 0;             // 谱面 0 秒对应的音轨位置
    this.state = 'idle';         // idle | loading | playing | paused | error
    this.t0 = 0;                 // startCtx 那一刻的谱面时间
    this.startCtx = 0;           // 谱面时间 t0 对应的 AudioContext 时刻
    this.pausedAt = 0;
    this.loadSeq = 0;
    this.ready = null;
    this.useFallback = false;
    this.fallbackEl = null;
    this.rate = 1;               // 谱面倍速：1 为原速，同时作用于音频与谱面时钟
  }

  // 在 load() 之前调用。倍速只影响音频播放速率与时间换算，note 时间轴不变。
  AudioPlayer.prototype.setRate = function (rate) {
    const r = Number(rate);
    this.rate = isFinite(r) && r > 0 ? r : 1;
  };

  AudioPlayer.prototype.ensureCtx = function () {
    if (this.ctx) return this.ctx;
    const Ctor = global.AudioContext || global.webkitAudioContext;
    if (!Ctor) return null;
    this.ctx = new Ctor();

    // 全局 → 目的地；音乐 / 音效各走一条 Gain，再汇入全局
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volMaster;
    this.master.connect(this.ctx.destination);

    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = this.volMusic;

    // 音乐轨先过 AnalyserNode 再进全局（接口预留）。
    // 打击音走 hitGain，不经过 analyser，避免击打声把频谱打乱。
    if (this.ctx.createAnalyser) {
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.78;
      this.musicGain.connect(this.analyser);
      this.analyser.connect(this.master);
    } else {
      this.musicGain.connect(this.master);
    }

    this.hitGain = this.ctx.createGain();
    this.hitGain.gain.value = this.volEffect;
    this.hitGain.connect(this.master);

    this.gain = this.musicGain;
    return this.ctx;
  };

  // 0~1 的三档音量。音乐与音效先各自缩放，再一起受全局音量控制。
  AudioPlayer.prototype.setVolumes = function (master, music, effect) {
    const clamp = function (v, fallback) {
      const n = Number(v);
      return isFinite(n) ? Math.max(0, Math.min(1, n)) : fallback;
    };
    this.volMaster = clamp(master, 1);
    this.volMusic = clamp(music, 1);
    this.volEffect = clamp(effect, 0.8);

    if (this.master) this.master.gain.value = this.volMaster;
    if (this.musicGain) this.musicGain.gain.value = this.volMusic;
    if (this.hitGain) this.hitGain.gain.value = this.volEffect;
    if (this.fallbackEl) {
      try { this.fallbackEl.volume = Math.max(0, Math.min(1, this.volMaster * this.volMusic)); }
      catch (e) { /* 忽略 */ }
    }
  };

  AudioPlayer.prototype._stopSource = function () {
    if (!this.source) return;
    try { this.source.onended = null; this.source.stop(); } catch (e) { /* 已结束 */ }
    try { this.source.disconnect(); } catch (e) { /* 已断开 */ }
    this.source = null;
  };

  AudioPlayer.prototype._clearFallback = function () {
    if (!this.fallbackEl) return;
    try {
      this.fallbackEl.pause();
      this.fallbackEl.removeAttribute('src');
      this.fallbackEl.load();
    } catch (e) { /* 忽略 */ }
    this.fallbackEl = null;
  };

  // 返回 Promise<boolean>。game.js 不需要 await：start() 会自己等这次加载完成。
  AudioPlayer.prototype.load = function (url, startAt) {
    const seq = ++this.loadSeq;
    this._stopSource();
    this._clearFallback();
    this.url = url || '';
    this.offset = Math.max(0, startAt || 0);
    this.state = 'loading';
    this.t0 = 0;
    this.pausedAt = 0;
    this.useFallback = false;

    const ctx = this.ensureCtx();
    if (!ctx || !this.url) {
      this.state = 'error';
      this.ready = Promise.resolve(false);
      return this.ready;
    }

    // 同一首歌重开，直接复用已解码的 buffer。
    if (this.buffer && this.bufferUrl === this.url) {
      this.state = 'idle';
      this.ready = Promise.resolve(true);
      return this.ready;
    }

    this.ready = fetch(this.url)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.arrayBuffer();
      })
      .then(function (ab) { return ctx.decodeAudioData(ab); })
      .then(
        function (buffer) {
          if (seq !== this.loadSeq) return false;
          this.buffer = buffer;
          this.bufferUrl = this.url;
          this.state = 'idle';
          return true;
        }.bind(this),
        function (err) {
          if (seq !== this.loadSeq) return false;
          // 解码失败（格式不支持 / blob 出问题）：退回 <audio>，时钟改用 media 时间。
          const a = new Audio();
          a.src = this.url;
          a.preload = 'auto';
          a.crossOrigin = 'anonymous';
          this.fallbackEl = a;
          this.useFallback = true;
          this.state = 'idle';
          return true;
        }.bind(this)
      );

    return this.ready;
  };

  AudioPlayer.prototype._scheduleBuffer = function (chartTime) {
    const ctx = this.ctx;
    if (!ctx || !this.buffer) return;

    this._stopSource();
    this.t0 = chartTime;
    this.startCtx = ctx.currentTime + SCHEDULE_LEAD;

    const src = ctx.createBufferSource();
    src.buffer = this.buffer;
    src.playbackRate.value = this.rate || 1;
    src.connect(this.gain);
    try {
      src.start(this.startCtx, chartTime + this.offset);
    } catch (e) {
      this.state = 'error';
      return;
    }
    this.source = src;
    this.state = 'playing';
  };

  AudioPlayer.prototype._startFallback = function () {
    const a = this.fallbackEl;
    if (!a) return;
    try { a.playbackRate = this.rate || 1; } catch (e) { /* 忽略 */ }
    try { a.volume = Math.max(0, Math.min(1, this.volMaster * this.volMusic)); } catch (e) { /* 忽略 */ }
    try { a.currentTime = this.pausedAt + this.offset; } catch (e) { /* 元数据未就绪 */ }
    const p = a.play();
    if (p && p.catch) p.catch(function () { /* 自动播放被拦时静默 */ });
    this.state = 'playing';
  };

  AudioPlayer.prototype.start = function () {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();

    const seq = this.loadSeq;
    const self = this;
    const go = function () {
      if (seq !== self.loadSeq) return;
      if (self.useFallback) { self._startFallback(); return; }
      if (!self.buffer) return;
      self._scheduleBuffer(self.pausedAt);
    };

    if (this.state === 'loading' && this.ready) {
      this.ready.then(function (ok) { if (ok) go(); });
    } else {
      go();
    }
  };

  // 返回「谱面时间」：音频当前位置减去谱面 0 点偏移。
  AudioPlayer.prototype.getTime = function () {
    if (this.state === 'paused') return this.pausedAt;
    if (this.state !== 'playing') return 0;

    if (this.useFallback) {
      if (!this.fallbackEl) return 0;
      return Math.max(0, (this.fallbackEl.currentTime - this.offset) * (this.rate || 1));
    }
    if (!this.ctx) return 0;
    return Math.max(0, (this.ctx.currentTime - this.startCtx) * (this.rate || 1) + this.t0);
  };

  // performance.now() 时间原点下的 AudioContext 时刻。
  // 两个时钟同速前进，只在调用点取一次仿射偏移；一次按键落在几毫秒内，误差可忽略。
  AudioPlayer.prototype._ctxTimeAtPerf = function (perfMs) {
    if (!this.ctx) return null;
    if (typeof perfMs !== 'number' || !isFinite(perfMs)) return this.ctx.currentTime;
    const base = perfNow() - this.ctx.currentTime * 1000;
    return (perfMs - base) / 1000;
  };

  // 用 keydown / pointerdown 的 event.timeStamp 反算那一刻的谱面时间。
  // 判定因此不受 requestAnimationFrame 的帧率与掉帧影响。
  AudioPlayer.prototype.getTimeAt = function (perfMs) {
    if (this.state === 'paused') return this.pausedAt;
    if (this.state !== 'playing') return 0;

    if (this.useFallback) {
      const base = this.getTime();
      if (typeof perfMs !== 'number' || !isFinite(perfMs)) return base;
      return Math.max(0, base + (perfMs - perfNow()) / 1000 * (this.rate || 1));
    }

    const ctxT = this._ctxTimeAtPerf(perfMs);
    if (ctxT == null) return 0;
    return Math.max(0, (ctxT - this.startCtx) * (this.rate || 1) + this.t0);
  };

  AudioPlayer.prototype.pause = function () {
    if (this.state !== 'playing') return;
    this.pausedAt = this.getTime();
    if (this.useFallback) {
      if (this.fallbackEl) this.fallbackEl.pause();
    } else {
      this._stopSource();
    }
    this.state = 'paused';
  };

  AudioPlayer.prototype.resume = function () {
    if (this.state !== 'paused') return;
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    if (this.useFallback) {
      this._startFallback();
    } else {
      this._scheduleBuffer(this.pausedAt);
    }
  };

  AudioPlayer.prototype.stop = function () {
    this._stopSource();
    this._clearFallback();
    this.state = 'idle';
    this.pausedAt = 0;
    this.t0 = 0;
    // 故意保留 this.buffer / bufferUrl：重开同一首歌不用再 fetch + decode。
  };

  // 取音乐轨频谱（0~255）。长度 = frequencyBinCount（fftSize 256 → 128）。
  // 解码失败回退 <audio> 时没有 AnalyserNode，返回 null，画面跳过可视化。
  AudioPlayer.prototype.getSpectrum = function (out) {
    if (!this.analyser) return null;
    const n = this.analyser.frequencyBinCount || 128;
    let arr = out;
    if (!arr || arr.length !== n) arr = new Uint8Array(n);
    try {
      this.analyser.getByteFrequencyData(arr);
    } catch (e) {
      return null;
    }
    return arr;
  };

  // 加载当前打击音；url 为空表示用内置默认打击音
  AudioPlayer.prototype.loadHitSound = function (url) {
    const target = url || '';
    if (!target) {
      this.hitBuffer = null;
      this.hitUrl = '';
      return Promise.resolve(true);
    }
    if (this.hitBuffer && this.hitUrl === target) return Promise.resolve(true);

    // 换音时先清掉旧 buffer，加载完成前宁可先用内置合成音，也不播错谱面的打击音
    this.hitBuffer = null;
    this.hitUrl = '';

    const ctx = this.ensureCtx();
    if (!ctx) return Promise.resolve(false);
    return fetch(target)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.arrayBuffer();
      })
      .then(function (ab) { return ctx.decodeAudioData(ab); })
      .then(function (buf) {
        this.hitBuffer = buf;
        this.hitUrl = target;
        return true;
      }.bind(this))
      .catch(function () {
        this.hitBuffer = null;
        this.hitUrl = '';
        return false;
      }.bind(this));
  };

  AudioPlayer.prototype._playHitBuffer = function (buffer, rate) {
    const c = this.ensureCtx();
    if (!c || !buffer) return;
    const t = c.currentTime + 0.001;
    const src = c.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate || 1;
    src.connect(this.hitGain);
    // 打击音只取开头一小段，误导入整首歌也不会每次击打都播完
    src.start(t, 0, Math.min(buffer.duration || 0.6, 0.6));
    src.onended = function () { try { src.disconnect(); } catch (e) { /* 已断开 */ } };
  };

  // 默认打击音：短促的高频点击 + 一小段噪声瞬态，比原来的三角波更实
  AudioPlayer.prototype._noiseBuffer = function (c) {
    if (this.noiseBuffer) return this.noiseBuffer;
    const len = Math.max(1, Math.floor(c.sampleRate * 0.025));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    this.noiseBuffer = buf;
    return buf;
  };

  AudioPlayer.prototype._synthHit = function (kind) {
    const c = this.ensureCtx();
    if (!c) return;
    if (c.state === 'suspended') c.resume();

    const t = c.currentTime + 0.001;
    const freq = kind === 'perfect' ? 2300 : kind === 'great' ? 1850 : 1400;

    const osc = c.createOscillator();
    const og = c.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.72, t + 0.045);
    og.gain.setValueAtTime(0.0001, t);
    og.gain.linearRampToValueAtTime(0.11, t + 0.002);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
    osc.connect(og);
    og.connect(this.hitGain);
    osc.start(t);
    osc.stop(t + 0.06);

    const n = c.createBufferSource();
    n.buffer = this._noiseBuffer(c);
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3200;
    const ng = c.createGain();
    ng.gain.setValueAtTime(0.07, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
    n.connect(hp);
    hp.connect(ng);
    ng.connect(this.hitGain);
    n.start(t);
    n.stop(t + 0.02);
  };

  // 击打反馈音：优先播放当前打击音文件，没有文件时退回内置合成音
  AudioPlayer.prototype.hit = function (kind) {
    const c = this.ensureCtx();
    if (!c) return;
    if (c.state === 'suspended') c.resume();

    const rate = kind === 'perfect' ? 1 : kind === 'great' ? 0.93 : 0.84;
    if (this.hitBuffer) {
      this._playHitBuffer(this.hitBuffer, rate);
      return;
    }
    this._synthHit(kind);
  };

  // 试听某个打击音文件，不改变当前选择；url 为空则试听默认音
  AudioPlayer.prototype.previewHit = function (url) {
    const ctx = this.ensureCtx();
    if (!ctx) return Promise.resolve(false);
    if (ctx.state === 'suspended') ctx.resume();
    if (!url) {
      this.hit('perfect');
      return Promise.resolve(true);
    }
    return fetch(url)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.arrayBuffer();
      })
      .then(function (ab) { return ctx.decodeAudioData(ab); })
      .then(function (buf) {
        this._playHitBuffer(buf, 1);
        return true;
      }.bind(this))
      .catch(function () {
        this.hit('perfect');
        return false;
      }.bind(this));
  };

  global.SvAudio = { create: function () { return new AudioPlayer(); } };
})(typeof window !== 'undefined' ? window : globalThis);

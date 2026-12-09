/* Starfall Vortex — 渲染、判定与输入 */
(function () {
  'use strict';

  const LANES = 4;
  // 密度图纵轴满刻度（键/秒）。所有谱面共用，绝不按单曲峰值归一化，
  // 否则两张谱的最密段都是满格，就没法横向比较了。
  // 30 键/秒 = 世界级 4K 玩家短时爆发的上限；超过的照真实值读，只是画到顶。
  const DENSITY_SCALE_MAX = 30;
  const KEY_MAP = { KeyD: 0, KeyF: 1, KeyJ: 2, KeyK: 3 };
  const LANE_KEYS = ['D', 'F', 'J', 'K'];
  const COLORS = ['#35e6ff', '#ff5ec4', '#ffd45e', '#6dff8f'];

  const W_PERFECT = 0.048;
  const W_GREAT = 0.095;
  const W_GOOD = 0.145;
  const W_MISS = 0.16;
  const POINTS = { perfect: 300, great: 200, good: 100, miss: 0 };

  const FEEDBACK_LABELS = { perfect: 'PERFECT', great: 'GREAT', good: 'GOOD', miss: 'MISS' };
  const FEEDBACK_COLORS = {
    perfect: '#8dfbff',
    great: '#8dffa8',
    good: '#ffd45e',
    miss: '#ff5e70'
  };

  // 旧版本（STREAM 4K）使用过的键名，仅用于一次性迁移旧成绩
  const LEGACY_BEST_KEY = 'stream4k.best.v1';
  const BEST_KEY = 'starfallvortex.best.v1';

  // 歌曲库从 musics/ 目录读取（见 library.js），不再有内置假谱面
  let songs = [];

  // 选歌试听：独立 <audio>，不跟游戏的 Web Audio 精确时钟混用。
  // songId 记当前试听属于哪首歌——同一首歌换谱面不重播。
  // 为了画左侧频谱，试听音频会接一次 MediaElementSource → gain → analyser。
  const songPreview = { el: null, songId: '', url: '', source: null, gain: null, analyser: null };

  const canvas = document.getElementById('stage');
  const ctx = canvas.getContext('2d');
  const engine = window.SvAudio.create();
  const library = window.SvLibrary;

  const el = {
    menu: document.getElementById('menu'),
    pause: document.getElementById('pause'),
    result: document.getElementById('result'),
    hud: document.getElementById('hud'),
    score: document.getElementById('score'),
    accuracy: document.getElementById('accuracy'),
    progress: document.getElementById('progressFill'),
    speedLabel: document.getElementById('speedLabel'),
    chartList: document.getElementById('chartList'),
    vizCanvas: document.getElementById('vizCanvas'),
    optVizEnabled: document.getElementById('optVizEnabled'),
    optVizPosition: document.getElementById('optVizPosition'),
    infoTitle: document.getElementById('infoTitle'),
    infoArtist: document.getElementById('infoArtist'),
    infoDiff: document.getElementById('infoDiff'),
    infoCreator: document.getElementById('infoCreator'),
    infoCover: document.getElementById('infoCover'),
    infoLength: document.getElementById('infoLength'),
    infoBpm: document.getElementById('infoBpm'),
    infoNotes: document.getElementById('infoNotes'),
    densityGraph: document.getElementById('densityGraph'),
    densityPeak: document.getElementById('densityPeak'),
    densityAvg: document.getElementById('densityAvg'),
    densityScale: document.getElementById('densityScale'),
    densityTip: document.getElementById('densityTip'),
    coverTitle: document.getElementById('coverTitle'),
    coverImg: document.getElementById('coverImg'),
    btnModePanel: document.getElementById('btnModePanel'),
    btnMods: document.getElementById('btnMods'),
    optVolMaster: document.getElementById('optVolMaster'),
    optVolMusic: document.getElementById('optVolMusic'),
    optVolEffect: document.getElementById('optVolEffect'),
    volMasterVal: document.getElementById('volMasterVal'),
    volMusicVal: document.getElementById('volMusicVal'),
    volEffectVal: document.getElementById('volEffectVal'),
    hitList: document.getElementById('hitList'),
    hitSoundCurrent: document.getElementById('hitSoundCurrent'),
    btnPreviewHit: document.getElementById('btnPreviewHit'),
    btnImportHit: document.getElementById('btnImportHit'),
    hitFile: document.getElementById('hitFile'),
    btnResume: document.getElementById('btnResume'),
    btnRestart: document.getElementById('btnRestart'),
    btnQuit: document.getElementById('btnQuit'),
    btnRetry: document.getElementById('btnRetry'),
    btnMenu: document.getElementById('btnMenu'),
    resultBody: document.getElementById('resultBody'),
    resultRank: document.getElementById('resultRank'),
    resultTitle: document.getElementById('resultTitle'),
    viewPlay: document.getElementById('viewPlay'),
    viewSettings: document.getElementById('viewSettings'),
    optSearch: document.getElementById('optSearch'),
    searchBox: document.getElementById('searchBox'),
    btnSearch: document.getElementById('btnSearch'),
    btnSearchClose: document.getElementById('btnSearchClose'),
    btnImport: document.getElementById('btnImport'),
    importFile: document.getElementById('importFile'),
    dropOverlay: document.getElementById('dropOverlay'),
    btnGroup: document.getElementById('btnGroup'),
    groupLabel: document.getElementById('groupLabel'),
    toast: document.getElementById('toast'),
    btnBackSettings: document.getElementById('btnBackSettings'),
    modeModal: document.getElementById('modeModal'),
    modeGrid: document.getElementById('modeGrid'),
    speedPreview: document.getElementById('speedPreview'),
    optFallSpeed: document.getElementById('optFallSpeed'),
    fallSpeedVal: document.getElementById('fallSpeedVal'),
    btnModeReset: document.getElementById('btnModeReset'),
    btnModeClose: document.getElementById('btnModeClose'),
    beatmapModal: document.getElementById('beatmapModal'),
    btnModalClose: document.getElementById('btnModalClose'),
    btnModalFav: document.getElementById('btnModalFav'),
    modalFavStar: document.getElementById('modalFavStar'),
    btnFav: document.getElementById('btnFav'),
    favLabel: document.getElementById('favLabel'),
    favMenu: document.getElementById('favMenu'),
    favMenuList: document.getElementById('favMenuList'),
    favNewInput: document.getElementById('favNewInput'),
    btnFavNew: document.getElementById('btnFavNew'),
    favPicker: document.getElementById('favPicker'),
    favPickerList: document.getElementById('favPickerList'),
    favPickerTitle: document.getElementById('favPickerTitle'),
    favPickerNewInput: document.getElementById('favPickerNewInput'),
    btnFavPickerNew: document.getElementById('btnFavPickerNew'),
    btnFavPickerClose: document.getElementById('btnFavPickerClose'),
    confirmDialog: document.getElementById('confirmDialog'),
    confirmMsg: document.getElementById('confirmMsg'),
    btnConfirmOk: document.getElementById('btnConfirmOk'),
    btnConfirmCancel: document.getElementById('btnConfirmCancel'),
    btnCleanWaste: document.getElementById('btnCleanWaste'),
    wasteDesc: document.getElementById('wasteDesc'),
    btnScanJunk: document.getElementById('btnScanJunk'),
    junkDesc: document.getElementById('junkDesc'),
    junkList: document.getElementById('junkList'),
    junkActions: document.getElementById('junkActions'),
    btnSelectAllJunk: document.getElementById('btnSelectAllJunk'),
    btnMoveJunk: document.getElementById('btnMoveJunk')
  };

  const view = { w: 0, h: 0, laneW: 100, fieldW: 400, x: 0, judgeY: 0, pxPerSec: 320,
                 frozen: false, reverse: false, fieldTop: 0, fieldBottom: 0 };

  const state = {
    mode: 'menu',
    view: 'play',
    groupMode: 'createdAsc',
    favId: '',
    search: '',
    collapsed: {},
    noSelection: false,
    songId: '',
    difficulty: '',
    songTime: 0,
    speed: 1,
    offset: 0,
    chart: null,
    notes: [],
    missIndex: 0,
    score: 0,
    combo: 0,
    maxCombo: 0,
    counts: { perfect: 0, great: 0, good: 0, miss: 0 },
    accPoints: 0,
    judged: 0,
    pressed: [false, false, false, false],
    flash: [0, 0, 0, 0],
    effects: [],
    particles: [],
    feedback: null,
    // 模式：开关 + 可调参数（参数在关闭时保留，下次启用沿用）
    mods: {
      auto: false,
      random: false,
      mirror: false,
      constFlow: false,
      rate: false,
      hiddenUpper: false,
      hiddenLower: false
    },
    modParams: {
      fallSpeed: 1,      // -100 ~ 100；0 是「谱面静止」彩蛋
      rate: 1,           // 0.01 ~ 2
      hiddenUpper: 0.3,  // 0 ~ 1，顶端到中间
      hiddenLower: 0.3   // 0 ~ 1，底端到中间
    }
  };

  // 模式配置metadata：名字、说明、是否可调
  const MOD_INFO = {
    // 按钮缩写来自本项目自己的英文译名首字母（不是 Malody 的代号）
    auto:        { name: '自动演示', en: 'Auto Play', code: 'AP', desc: '自动播放这张谱面，音符会自己命中。', adjustable: false },
    random:      { name: '轨道随机', en: 'Lane Random', code: 'LR', desc: '把谱面里的轨道随机调换位置，每次开局都不同。', adjustable: false },
    mirror:      { name: '谱面镜像', en: 'Mirror Chart', code: 'MC', desc: '谱面左右对称翻转，1 轨变 4 轨、2 轨变 3 轨。', adjustable: false },
    constFlow:   { name: '流速恒定', en: 'Constant Flow', code: 'CF', desc: '下落速度保持不变，不受 BPM 变速影响。默认会跟随变速。', adjustable: false },
    rate:        { name: '谱面倍速', en: 'Speed Rate', code: 'SR', desc: '整张谱与歌曲一起加速或减速，可调 0.01× ~ 2×。', adjustable: true },
    hiddenUpper: { name: '谱面上隐', en: 'Upper Hide', code: 'UH', desc: '从轨道顶端向下生成挡板，遮住上半部分音符，范围可调。', adjustable: true },
    hiddenLower: { name: '谱面下隐', en: 'Lower Hide', code: 'LH', desc: '从判定线向上生成挡板，遮住下半部分音符，范围可调。', adjustable: true }
  };

  let hudCache = { score: '', acc: '', progress: -1 };
  let restartHoldAt = 0;
  let restartHoldTimer = 0;

  // 下落速度 0 = 谱面静止彩蛋：音频照常走完，但画面不动、任何按键都不判定
  function isFrozen() {
    return Number(state.modParams.fallSpeed) === 0;
  }

  function formatDuration(sec) {
    const n = Math.max(0, Math.round(sec || 0));
    return Math.floor(n / 60) + ' 分 ' + (n % 60) + ' 秒';
  }

  const TAUNTS = [
    '这不是一款听歌软件吗？',
    '谱面已静止，手速无处安放',
    '按下的每一个键，都被虚空吞掉了',
    '你不是在打音游，你是在冥想',
    '这盘曲子放完，你什么也没做'
  ];

  function frozenTauntText() {
    return '恭喜你浪费了 ' + formatDuration(state.chart && state.chart.duration) + '！';
  }

  // ---------- SV 变速：时间 → 视觉行进量 ----------
  // timeTable: [{ beat, bpm }]，note.t 已按变速烘焙成秒。
  // 跟随变速时，每个时间段的"行进速度"正比于该段 bpm；积分得到距离。
  // 流速恒定模式直接返回 t（匀速）。
  function buildSvMap(timeTable, baseBpm) {
    const table = (timeTable && timeTable.length ? timeTable.slice() : [{ beat: 0, bpm: 120 }])
      .map((s) => ({ beat: Number(s.beat) || 0, bpm: Number(s.bpm) || 120 }))
      .sort((a, b) => a.beat - b.beat);
    // 把 beat 边界换算成秒（timeTable 的 beat 是绝对拍，用分段积分）
    const segs = [];
    let sec = 0;
    for (let i = 0; i < table.length; i++) {
      const cur = table[i];
      const next = table[i + 1];
      if (i === 0) sec = 0;
      segs.push({ startSec: sec, bpm: cur.bpm });
      if (next) sec += ((next.beat - cur.beat) * 60) / cur.bpm;
    }
    // 主 BPM 由谱面按「占时最长的 BPM 段」算出；流速滑条以它为标准 1×
    const base = Number(baseBpm) || (segs.length ? segs[0].bpm : 120);
    // 累积行进量：每段按 bpm/base 的倍率累加
    const cum = [];
    let travel = 0;
    for (let i = 0; i < segs.length; i++) {
      cum.push(travel);
      if (i + 1 < segs.length) {
        const dur = segs[i + 1].startSec - segs[i].startSec;
        travel += dur * (segs[i].bpm / base);
      }
    }
    return { segs: segs, cum: cum, base: base };
  }

  // 给定歌曲时间 t，返回视觉行进量（秒当量）。constFlow=true 时匀速。
  function svTravel(t, map, constFlow) {
    if (constFlow || !map || !map.segs.length) return t;
    const segs = map.segs;
    let i = segs.length - 1;
    while (i > 0 && t < segs[i].startSec) i--;
    const prev = map.cum[i] || 0;
    return prev + (t - segs[i].startSec) * (segs[i].bpm / map.base);
  }

  // ---------- 工具 ----------
  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255) + ', ' + a + ')';
  }

  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255;
    let g = (n >> 8) & 255;
    let b = n & 255;
    if (amt >= 0) {
      r += (255 - r) * amt;
      g += (255 - g) * amt;
      b += (255 - b) * amt;
    } else {
      r *= 1 + amt;
      g *= 1 + amt;
      b *= 1 + amt;
    }
    return 'rgb(' + (r | 0) + ', ' + (g | 0) + ', ' + (b | 0) + ')';
  }

  function rr(x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function rankOf(acc) {
    if (acc >= 99) return 'SSS';
    if (acc >= 97) return 'SS';
    if (acc >= 94) return 'S';
    if (acc >= 88) return 'A';
    if (acc >= 80) return 'B';
    if (acc >= 70) return 'C';
    return 'D';
  }

  // 成绩按谱面分别保存：{ easy: {...}, normal: {...}, hard: {...}, expert: {...} }
  function loadBestMap() {
    try {
      const raw = localStorage.getItem(BEST_KEY);
      if (raw) {
        const v = JSON.parse(raw);
        if (v && typeof v === 'object') {
          // 新格式：按难度 id 存储
          if (v.easy || v.normal || v.hard || v.expert) return v;
          // 旧版单条记录 → 归到 HARD（原默认谱面）
          if (typeof v.score === 'number') {
            const m = { hard: v };
            localStorage.setItem(BEST_KEY, JSON.stringify(m));
            return m;
          }
        }
      }
    } catch (e) { /* 忽略损坏数据 */ }

    // 迁移 STREAM 4K 时代的成绩，旧键原样保留作为备份
    try {
      const legacy = localStorage.getItem(LEGACY_BEST_KEY);
      if (legacy) {
        const v = JSON.parse(legacy);
        const m = v && typeof v === 'object' ? { hard: v } : {};
        try { localStorage.setItem(BEST_KEY, JSON.stringify(m)); } catch (e) {}
        return m;
      }
    } catch (e) { /* 忽略损坏数据 */ }

    return {};
  }

  // 谱面卡片配色兜底（正常情况用 library.js 分配的 c.color）
  const TRACK_STYLE = {
    easy: { c1: '#6dff8f', c2: '#1e5c3c', glow: 'rgba(109,255,143,.28)' },
    normal: { c1: '#35e6ff', c2: '#155c73', glow: 'rgba(53,230,255,.28)' },
    hard: { c1: '#ffd45e', c2: '#7a5a1c', glow: 'rgba(255,212,94,.3)' },
    expert: { c1: '#ff5ec4', c2: '#7a2659', glow: 'rgba(255,94,196,.32)' }
  };

  function loadBest(key) {
    return loadBestMap()[key] || null;
  }

  // 每张谱面的唯一键：歌曲目录 + 谱面文件（导入的 mcz 用曲目 id）
  function bestKey(song, chart) {
    if (!song || !chart) return '';
    return song.id + '/' + (chart.file || chart.id);
  }

  function saveBest(key, v) {
    try {
      const map = loadBestMap();
      map[key] = v;
      localStorage.setItem(BEST_KEY, JSON.stringify(map));
    } catch (e) {
      /* 隐私模式下忽略 */
    }
  }

  // 当前选中的歌曲与谱面
  function currentSong() {
    return songs.filter((s) => s.id === state.songId)[0] || songs[0] || null;
  }

  function currentDiff() {
    const song = currentSong();
    if (!song) return null;
    return song.charts.filter((c) => c.id === state.difficulty)[0] || song.charts[0] || null;
  }

  // ---------- 收藏夹 ----------
  // 多个命名收藏夹，结构：[{ id, name, items: [bestKey] }]
  // 当前选中的收藏夹 id 存在 state.favId；为空表示「全部」（不过滤）
  const FAVS_KEY = 'starfallvortex.favs.v2';
  const RECENT_KEY = 'starfallvortex.recent.v1';

  function readList(key) {
    try {
      const v = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(v) ? v : [];
    } catch (e) {
      return [];
    }
  }

  function writeList(key, list) {
    try { localStorage.setItem(key, JSON.stringify(list)); } catch (e) { /* 忽略 */ }
  }

  function readFavs() {
    try {
      const v = JSON.parse(localStorage.getItem(FAVS_KEY) || '[]');
      return Array.isArray(v) ? v.filter((f) => f && f.id && Array.isArray(f.items)) : [];
    } catch (e) {
      return [];
    }
  }

  function writeFavs(list) {
    try { localStorage.setItem(FAVS_KEY, JSON.stringify(list)); } catch (e) { /* 忽略 */ }
  }

  function currentFav() {
    if (!state.favId) return null;
    return readFavs().filter((f) => f.id === state.favId)[0] || null;
  }

  function inCurrentFav(key) {
    const fav = currentFav();
    return !!fav && fav.items.indexOf(key) >= 0;
  }

  // 「全部」视图下：这张谱是否已在任意收藏夹里
  function favsContaining(key) {
    return readFavs().filter((f) => f.items.indexOf(key) >= 0);
  }

  function isFavAnywhere(key) {
    return favsContaining(key).length > 0;
  }

  function createFav(name, activate) {
    const clean = (name || '').trim();
    if (!clean) return null;
    const favs = readFavs();
    const fav = { id: 'fav' + Date.now(), name: clean.slice(0, 20), items: [] };
    favs.push(fav);
    writeFavs(favs);
    // 从下拉菜单新建时切过去看；从收藏弹窗新建时不打断当前视图
    if (activate !== false) state.favId = fav.id;
    syncFavLabel();
    return fav;
  }

  // 左键展开下拉菜单（不再循环切换）
  function syncFavLabel() {
    if (!el.favLabel) return;
    const fav = currentFav();
    el.favLabel.textContent = fav ? fav.name : '收藏夹';
    el.btnFav.classList.toggle('active', !!fav);
    el.btnFav.title = fav
      ? '当前：' + fav.name + '（点击展开收藏夹列表）'
      : '全部谱面（点击展开收藏夹列表）';
  }

  // ---------- 自绘确认框（替代 window.confirm） ----------
  let confirmResolve = null;

  function confirmOpen() {
    return !!el.confirmDialog && !el.confirmDialog.classList.contains('hidden');
  }

  function askConfirm(message, okText) {
    return new Promise((resolve) => {
      if (!el.confirmDialog) {
        // 没有确认框元素时直接放弃操作，绝不用原生 confirm（WebView2 里会冒出 starfall.local 标题栏）
        resolve(false);
        return;
      }
      if (el.confirmMsg) el.confirmMsg.textContent = message;
      if (el.btnConfirmOk) el.btnConfirmOk.textContent = okText || '确定';
      el.confirmDialog.classList.remove('hidden');
      // 上一次没关干净的先放掉，避免 Promise 悬着
      if (confirmResolve) confirmResolve(false);
      confirmResolve = resolve;
    });
  }

  function closeConfirm(result) {
    if (!el.confirmDialog) return;
    el.confirmDialog.classList.add('hidden');
    const r = confirmResolve;
    confirmResolve = null;
    if (r) r(!!result);
  }

  // ---------- 收藏夹下拉菜单 ----------
  function favMenuOpen() {
    return !!el.favMenu && !el.favMenu.classList.contains('hidden');
  }

  function renderFavMenu() {
    if (!el.favMenuList) return;
    const favs = readFavs();
    const total = chartEntries().length;

    let html = '<button type="button" class="fav-row' + (state.favId ? '' : ' on') + '" data-pick="">' +
      '<span class="fav-row-name">全部谱面</span>' +
      '<span class="fav-row-count">' + total + '</span>' +
      '</button>';

    if (!favs.length) {
      html += '<p class="fav-menu-empty">还没有收藏夹，在下面新建一个</p>';
    }

    favs.forEach((f) => {
      html += '<div class="fav-row-wrap' + (state.favId === f.id ? ' on' : '') + '">' +
        '<button type="button" class="fav-row" data-pick="' + esc(f.id) + '">' +
          '<span class="fav-row-name">' + esc(f.name) + '</span>' +
          '<span class="fav-row-count">' + f.items.length + '</span>' +
        '</button>' +
        '<button type="button" class="fav-row-del" data-del="' + esc(f.id) + '" title="删除收藏夹">✕</button>' +
        '</div>';
    });

    el.favMenuList.innerHTML = html;
  }

  function openFavMenu() {
    if (!el.favMenu) return;
    renderFavMenu();
    el.favMenu.classList.remove('hidden');
    el.btnFav.classList.add('active');
    if (el.favNewInput) {
      el.favNewInput.value = '';
      el.favNewInput.focus();
    }
  }

  function closeFavMenu() {
    if (!el.favMenu) return;
    el.favMenu.classList.add('hidden');
    el.btnFav.classList.toggle('active', !!currentFav());
  }

  function toggleFavMenu() {
    if (favMenuOpen()) closeFavMenu();
    else openFavMenu();
  }

  function selectFav(id) {
    state.favId = id || '';
    syncFavLabel();
    closeFavMenu();
    renderCharts();
  }

  function deleteFav(id) {
    const fav = readFavs().filter((f) => f.id === id)[0];
    if (!fav) return;

    askConfirm('删除收藏夹「' + fav.name + '」？里面的谱面不会被删除。', '删除').then((yes) => {
      if (!yes) return;
      writeFavs(readFavs().filter((f) => f.id !== id));
      if (state.favId === id) state.favId = '';
      syncFavLabel();
      renderFavMenu();
      renderCharts();
      showToast('已删除收藏夹「' + fav.name + '」', 2200);
    });
  }

  // ---------- 收藏到收藏夹（弹窗，可连续多选） ----------
  // mode: 'add' 单谱收藏 / 'remove' 单谱取消 / 'batch' 整首曲目批量收藏
  let favPickerMode = 'add';
  let favPickerSongId = '';

  function favPickerOpen() {
    return !!el.favPicker && !el.favPicker.classList.contains('hidden');
  }

  function renderFavPicker() {
    if (!el.favPickerList) return;
    const favs = readFavs();
    const batch = favPickerMode === 'batch';
    const batchSong = batch ? songs.filter((s) => s.id === favPickerSongId)[0] : null;
    const song = batch ? batchSong : currentSong();
    const d = batch ? null : currentDiff();
    const keys = batch
      ? ((batchSong && batchSong.charts) || []).map((c) => bestKey(batchSong, c))
      : ((song && d) ? [bestKey(song, d)] : []);
    const total = keys.length;

    if (!favs.length) {
      el.favPickerList.innerHTML = '<p class="fav-picker-empty">还没有收藏夹，在下面新建一个</p>';
      return;
    }

    el.favPickerList.innerHTML = favs.map((f) => {
      const have = keys.filter((k) => f.items.indexOf(k) >= 0).length;
      const mark = !total ? '☆' : (have === total ? '★' : (have > 0 ? '◐' : '☆'));
      const count = batch ? have + '/' + total : String(f.items.length);
      return '<button type="button" class="fav-pick' + (have && have === total ? ' has' : '') + '" data-pick="' + esc(f.id) + '">' +
        '<span class="fav-pick-star">' + mark + '</span>' +
        '<span class="fav-pick-name">' + esc(f.name) + '</span>' +
        '<span class="fav-pick-count">' + count + '</span>' +
        '</button>';
    }).join('');
  }

  function openFavPicker(mode) {
    if (!el.favPicker) return;
    const song = currentSong();
    const d = currentDiff();
    if (!song || !d) return;

    favPickerSongId = '';
    favPickerMode = mode === 'remove' ? 'remove' : 'add';
    if (el.favPickerTitle) {
      el.favPickerTitle.textContent = favPickerMode === 'remove' ? '从收藏夹移除' : '收藏到收藏夹';
    }
    el.favPicker.classList.toggle('is-remove', favPickerMode === 'remove');
    renderFavPicker();
    el.favPicker.classList.remove('hidden');
    if (el.favPickerNewInput) {
      el.favPickerNewInput.value = '';
      el.favPickerNewInput.focus();
    }
  }

  // 右键曲目目录：把这首歌的所有难度一次性收藏到选中的收藏夹
  function openFavPickerBatch(songId) {
    if (!el.favPicker) return;
    const song = songs.filter((s) => s.id === songId)[0];
    if (!song || !(song.charts || []).length) return;

    favPickerMode = 'batch';
    favPickerSongId = songId;
    if (el.favPickerTitle) {
      el.favPickerTitle.textContent = '收藏「' + song.title + '」全部谱面';
    }
    el.favPicker.classList.remove('is-remove');
    renderFavPicker();
    el.favPicker.classList.remove('hidden');
    if (el.favPickerNewInput) {
      el.favPickerNewInput.value = '';
      el.favPickerNewInput.focus();
    }
  }

  function closeFavPicker() {
    if (!el.favPicker) return;
    el.favPicker.classList.add('hidden');
  }

  // 点某个收藏夹：add 模式加入，remove 模式移除；弹窗保持打开以便连续多选
  function pickFav(id) {
    const favs = readFavs();
    const fav = favs.filter((f) => f.id === id)[0];
    if (!fav) return;

    if (favPickerMode === 'batch') {
      const batchSong = songs.filter((s) => s.id === favPickerSongId)[0];
      if (!batchSong) return;
      const keys = (batchSong.charts || []).map((c) => bestKey(batchSong, c));
      let added = 0;
      keys.forEach((k) => {
        if (fav.items.indexOf(k) < 0) {
          fav.items.unshift(k);
          added++;
        }
      });
      writeFavs(favs);
      if (added) {
        showToast('已把「' + batchSong.title + '」的 ' + added + ' 个谱面收藏到「' + fav.name + '」', 2400);
      } else {
        showToast('「' + batchSong.title + '」的谱面已全在「' + fav.name + '」里', 2200);
      }
      closeFavPicker();
      renderCharts();
      if (favMenuOpen()) renderFavMenu();
      updateOpts();
      return;
    }

    const song = currentSong();
    const d = currentDiff();
    if (!song || !d) return;
    const key = bestKey(song, d);

    const i = fav.items.indexOf(key);
    if (favPickerMode === 'remove') {
      if (i < 0) {
        showToast('「' + fav.name + '」里没有这张谱面', 1800);
        return;
      }
      fav.items.splice(i, 1);
      showToast('已从「' + fav.name + '」移除', 1600);
    } else {
      if (i >= 0) {
        showToast('已经在「' + fav.name + '」里了', 1600);
        return;
      }
      fav.items.unshift(key);
      showToast('已收藏到「' + fav.name + '」', 1600);
    }

    writeFavs(favs);
    renderFavPicker();
    updateOpts();
    if (favMenuOpen()) renderFavMenu();
    renderCharts();
  }

  // 在弹窗/菜单里新建收藏夹
  function createFavFrom(inputEl, activate, afterCreate) {
    // 名称留空就自动起一个：「新建收藏夹」，重名了就用「新建收藏夹1」「新建收藏夹2」…
    const typed = (inputEl && inputEl.value || '').trim();
    const name = typed || nextFavName();

    const fav = createFav(name, activate);
    if (!fav) return;
    if (inputEl) inputEl.value = '';
    if (afterCreate) afterCreate(fav);
    showToast('已新建收藏夹「' + fav.name + '」', 2000);
  }

  function nextFavName() {
    const names = readFavs().map((f) => f.name);
    if (names.indexOf('新建收藏夹') < 0) return '新建收藏夹';
    let i = 1;
    while (names.indexOf('新建收藏夹' + i) >= 0) i++;
    return '新建收藏夹' + i;
  }

  function pushRecent(key) {
    if (!key) return;
    const list = readList(RECENT_KEY).filter((k) => k !== key);
    list.unshift(key);
    writeList(RECENT_KEY, list.slice(0, 20));
  }

  // ---------- 成绩面板 / 顶部信息 ----------
  function fmtTime(sec) {
    const s = Math.max(0, Math.round(sec || 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  function updateBestLine() {
    const song = currentSong();
    const d = currentDiff();
    const best = d ? loadBest(bestKey(song, d)) : null;

    // 曲目列表上的最佳成绩：按卡片携带的成绩键回填
    Array.prototype.forEach.call(el.chartList.querySelectorAll('.track-card'), (card) => {
      const node = card.querySelector('.track-best');
      if (!node) return;
      const b = loadBest(card.dataset.key);
      node.textContent = b ? b.score.toLocaleString() + ' · ' + b.rank : '暂无成绩';
    });
  }

  // ---------- 谱面密度条 ----------
  // 把整首曲子按时间切成若干片，数每片的按键数，换算成「键/秒」，
  // 画成横向条形图：左 → 右 = 曲头 → 曲尾，条越高那一段按键越密。
  // 纵轴固定 0~30 键/秒，所有谱面用同一把尺子。
  function densityData(chart, buckets) {
    const dur = chart.length || 1;
    const notes = chart.notes || [];
    const counts = new Array(buckets).fill(0);

    for (let i = 0; i < notes.length; i++) {
      let idx = Math.floor((notes[i].t / dur) * buckets);
      if (idx < 0) idx = 0;
      else if (idx >= buckets) idx = buckets - 1;
      counts[idx]++;
    }

    const perSec = dur / buckets;
    const values = counts.map((c) => c / perSec);
    return {
      values,
      peak: values.length ? Math.max.apply(null, values) : 0,
      avg: notes.length / dur
    };
  }

  function mixHex(a, b, t) {
    const na = parseInt(a.slice(1), 16);
    const nb = parseInt(b.slice(1), 16);
    const r = Math.round(((na >> 16) & 255) * (1 - t) + ((nb >> 16) & 255) * t);
    const g = Math.round(((na >> 8) & 255) * (1 - t) + ((nb >> 8) & 255) * t);
    const bl = Math.round((na & 255) * (1 - t) + (nb & 255) * t);
    return 'rgb(' + r + ', ' + g + ', ' + bl + ')';
  }

  // 时间刻度间隔：从一组「整数感」的秒数里挑第一个够稀疏的
  function tickStep(dur, maxTicks) {
    const candidates = [5, 10, 15, 30, 60, 120, 180, 300, 600, 900];
    const need = dur / Math.max(1, maxTicks);
    for (let i = 0; i < candidates.length; i++) {
      if (candidates[i] >= need) return candidates[i];
    }
    return candidates[candidates.length - 1];
  }

  // 悬停指示：保存最近一次绘制的几何与数据，mousemove 时直接复用
  let densityGeom = null;
  let densityHoverX = null;

  function updateDensityTip() {
    const tip = el.densityTip;
    if (!tip) return;
    const g = densityGeom;
    if (densityHoverX == null || !g) {
      tip.classList.add('hidden');
      return;
    }
    const x = Math.max(0, Math.min(g.w - 1, densityHoverX));
    const i = Math.max(0, Math.min(g.N - 1, Math.floor(x / g.slot)));
    const t = ((i + 0.5) / g.N) * g.dur;
    const v = g.values[i] || 0;

    tip.innerHTML = fmtTime(t) + ' · <b>' + v.toFixed(1) + '</b> 键/秒';
    tip.classList.remove('hidden');
    const half = (tip.offsetWidth || 116) / 2;
    tip.style.left = Math.max(half, Math.min(g.w - half, (i + 0.5) * g.slot)) + 'px';
  }

  function drawDensity() {
    const cv = el.densityGraph;
    if (!cv) return;

    const rect = cv.getBoundingClientRect ? cv.getBoundingClientRect() : { width: 0, height: 0 };
    const w = Math.max(120, Math.round(rect.width) || 260);
    const h = Math.max(28, Math.round(rect.height) || 62);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);

    const c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);

    const d = currentDiff();
    if (!d || !d.notes || !d.notes.length) {
      densityGeom = null;
      densityHoverX = null;
      updateDensityTip();
      if (el.densityPeak) el.densityPeak.textContent = '—';
      if (el.densityAvg) el.densityAvg.textContent = '—';
      return;
    }

    // 每个时间片约 2px 宽，切片数跟着条子宽度走
    const N = Math.max(60, Math.min(220, Math.round(w / 2.2)));
    const data = densityData(d, N);
    const max = DENSITY_SCALE_MAX;

    const axisH = h >= 44 ? 15 : 0; // 太矮就不画时间轴
    const top = 5;
    const base = h - axisH - 2;
    const slot = w / N;
    const gap = slot > 4 ? 1 : 0;
    const bw = Math.max(1, slot - gap);

    // 刻度位置（先算好，柱子和刻度线共用）
    const dur = d.length || 1;
    const step = tickStep(dur, Math.max(2, Math.floor(w / 62)));
    const tickCount = Math.floor(dur / step);

    if (axisH) {
      // 竖向参考线，画在柱子后面
      c.fillStyle = 'rgba(150, 205, 255, 0.07)';
      for (let i = 0; i <= tickCount; i++) {
        c.fillRect(Math.round((i * step / dur) * w), top, 1, base - top);
      }
    }

    // 横向分度线：10 / 20 / 30 键/秒，所有谱面同一把尺子
    c.fillStyle = 'rgba(200, 216, 236, 0.13)';
    for (let v = 10; v <= max; v += 10) {
      const y = Math.round(base - (v / max) * (base - top));
      c.fillRect(0, y, w, 1);
    }

    for (let i = 0; i < N; i++) {
      const v = data.values[i];
      if (v <= 0) continue;
      const ratio = Math.min(1, v / max);
      const bh = Math.max(1.5, ratio * (base - top));
      // 低密度偏粉、高密度偏黄（对齐参考图的配色）
      c.fillStyle = mixHex('#ff6fc4', '#ffe14d', Math.pow(ratio, 0.75));
      c.fillRect(i * slot, base - bh, bw, bh);
    }

    c.fillStyle = 'rgba(255, 255, 255, 0.10)';
    c.fillRect(0, base, w, 1);

    if (axisH) {
      c.font = '10px "Segoe UI", "Microsoft YaHei", sans-serif';
      c.textBaseline = 'top';

      for (let i = 0; i <= tickCount; i++) {
        const t = i * step;
        const x = Math.round((t / dur) * w);

        // 刻度短线
        c.fillStyle = 'rgba(150, 205, 255, 0.45)';
        c.fillRect(x, base + 1, 1, 3);

        // 标签：贴边时改对齐，避免被裁掉
        c.textAlign = x < 16 ? 'left' : x > w - 16 ? 'right' : 'center';
        c.fillStyle = 'rgba(200, 216, 236, 0.72)';
        c.fillText(fmtTime(t), x, base + 5);
      }

      // 末尾补一个总时长（离上一个刻度太近就不补）
      const lastX = (tickCount * step / dur) * w;
      if (w - lastX > 34) {
        c.textAlign = 'right';
        c.fillStyle = 'rgba(200, 216, 236, 0.72)';
        c.fillText(fmtTime(dur), w, base + 5);
      }
    }

    if (el.densityPeak) el.densityPeak.textContent = Math.round(data.peak) + '键/s';
    if (el.densityAvg) el.densityAvg.textContent = data.avg.toFixed(1) + '键/s';
    if (el.densityScale) el.densityScale.textContent = '量程 ' + max + '键/s';

    densityGeom = { w, h, N, slot, base, top, dur, values: data.values };

    // 悬停时画一条竖线 + 柱顶圆点，标出正在查看的时间片
    if (densityHoverX != null) {
      const hx = Math.max(0, Math.min(w - 1, densityHoverX));
      const i = Math.max(0, Math.min(N - 1, Math.floor(hx / slot)));
      const cx = (i + 0.5) * slot;
      const v = data.values[i] || 0;
      const bh = Math.max(1.5, Math.min(1, v / max) * (base - top));

      c.fillStyle = 'rgba(255, 255, 255, 0.42)';
      c.fillRect(Math.round(cx), top - 2, 1, base - top + 3);

      c.beginPath();
      c.arc(cx, base - bh, 3, 0, Math.PI * 2);
      c.fillStyle = '#fff';
      c.fill();
    }

    updateDensityTip();
  }

  // ---------- 曲目栏 / 顶部信息 ----------
  function updateSongInfo() {
    const song = currentSong();
    const d = currentDiff();

    if (!song) {
      el.infoTitle.textContent = 'NO SONGS';
      el.infoArtist.textContent = '—';
      el.infoDiff.textContent = '—';
      el.infoCreator.textContent = '作者: —';
      el.infoLength.textContent = '0:00';
      el.infoBpm.textContent = '--';
      el.infoNotes.textContent = '0';
      el.coverTitle.textContent = 'NO SONG';
      el.coverImg.classList.add('hidden');
      if (el.infoCover) {
        el.infoCover.removeAttribute('src');
        el.infoCover.classList.add('hidden');
      }
      drawDensity();
      return;
    }

    const chartTitle = (d && d.title) || song.title;
    const diffName = d ? chartName(d) : '—';

    // 曲名只留曲名本身；歌曲作者移到曲名下方，谱面名与谱面作者移到弹窗左下角
    el.infoTitle.textContent = chartTitle;
    el.infoArtist.textContent = song.artist || '—';
    el.infoDiff.textContent = diffName;
    el.infoCreator.textContent = '作者: ' + (d && d.creator ? d.creator : '未知');
    el.infoLength.textContent = fmtTime(d ? d.length : song.length);
    el.infoBpm.textContent = Math.round((d && d.bpm) || song.bpm || 0);
    el.infoNotes.textContent = d ? d.noteCount.toLocaleString() : '0';
    el.coverTitle.textContent = chartTitle.toUpperCase();

    if (song.coverUrl) {
      el.coverImg.src = song.coverUrl;
      el.coverImg.classList.remove('hidden');
      if (el.infoCover) {
        el.infoCover.src = song.coverUrl;
        el.infoCover.classList.remove('hidden');
      }
    } else {
      el.coverImg.removeAttribute('src');
      el.coverImg.classList.add('hidden');
      if (el.infoCover) {
        el.infoCover.removeAttribute('src');
        el.infoCover.classList.add('hidden');
      }
    }

    drawDensity();
  }

  function chartEntries() {
    const out = [];
    songs.forEach((s) => {
      (s.charts || []).forEach((c) => out.push({ song: s, chart: c, key: bestKey(s, c) }));
    });
    return out;
  }

  function visibleEntries() {
    const q = state.search.trim().toLowerCase();
    let list = chartEntries();

    // 选中某个收藏夹时，只显示其中的谱面
    const fav = currentFav();
    if (fav) {
      const set = {};
      fav.items.forEach((k) => { set[k] = 1; });
      list = list.filter((e) => set[e.key]);
    }

    if (q) {
      list = list.filter((e) => {
        const text = e.song.title + ' ' + e.song.artist + ' ' + chartName(e.chart) + ' ' + e.chart.version + ' ' + e.chart.creator;
        return text.toLowerCase().indexOf(q) >= 0;
      });
    }

    if (state.groupMode === 'createdAsc' || state.groupMode === 'createdDesc') {
      const sign = state.groupMode === 'createdAsc' ? 1 : -1;
      // 新曲目默认排在下方（created 大的在后），再点按钮翻成新→旧
      list.sort((a, b) => {
        const ca = Number(a.song.created) || 0;
        const cb = Number(b.song.created) || 0;
        let byTime = (ca - cb) * sign;
        if (!byTime) {
          // 同一目录里的谱面：用 .mc 文件名里的 Unix 时间戳破平
          const ca2 = Number(a.chart.created) || 0;
          const cb2 = Number(b.chart.created) || 0;
          byTime = (ca2 - cb2) * sign;
        }
        if (byTime) return byTime;
        return a.song.title.localeCompare(b.song.title) || a.chart.noteCount - b.chart.noteCount;
      });
    } else if (state.groupMode === 'density') {
      list.sort((a, b) => a.chart.noteCount - b.chart.noteCount || a.song.title.localeCompare(b.song.title));
    } else if (state.groupMode === 'artist') {
      list.sort((a, b) => a.song.artist.localeCompare(b.song.artist) || a.song.title.localeCompare(b.song.title));
    } else if (state.groupMode === 'bpm') {
      list.sort((a, b) => (a.chart.bpm || 0) - (b.chart.bpm || 0));
    } else {
      list.sort((a, b) => a.song.title.localeCompare(b.song.title) || a.chart.noteCount - b.chart.noteCount);
    }
    return list;
  }

  function renderCharts() {
    const list = visibleEntries();

    if (!songs.length) {
      el.chartList.innerHTML = '<div class="beatmap-empty">曲库为空，请把 .mcz 放进 musics 目录</div>';
      updateSongInfo();
      updateBestLine();
      updateOpts();
      return;
    }

    if (!list.length) {
      const fav = currentFav();
      el.chartList.innerHTML = '<div class="beatmap-empty">' +
        (fav ? '「' + esc(fav.name) + '」还是空的，右键曲目行或点详情里的 ☆ 收藏' : '没有匹配的谱面') +
        '</div>';
      arc.contentH = 0;
      arc.scrollH = 0;
      arc.max = 0;
      arc.offset = 0;
      arc.target = 0;
    } else {
      // 同一首歌的多个难度收进一个以曲名命名的「目录」
      const groups = [];
      const byId = {};
      list.forEach((e) => {
        let g = byId[e.song.id];
        if (!g) {
          g = byId[e.song.id] = { song: e.song, items: [] };
          groups.push(g);
        }
        g.items.push(e);
      });

      el.chartList.innerHTML = '<div class="arc-track">' + groups.map((g) => {
        const s = g.song;
        const collapsed = !!state.collapsed[s.id];

        const rows = g.items.map((e) => {
          const c = e.chart;
          const selected = !state.noSelection && s.id === state.songId && c.id === state.difficulty;
          const col = c.color || TRACK_STYLE.hard;
          return '<div class="track-card' + (selected ? ' selected' : '') + '"' +
            ' data-key="' + esc(e.key) + '"' +
            ' data-song="' + esc(s.id) + '" data-diff="' + esc(c.id) + '"' +
            ' style="--d1:' + col.c1 + '" title="右键收藏 / 双击开始">' +
            '<div class="track-info">' +
              '<div class="track-title">' + esc(chartName(c)) + '</div>' +
              '<div class="track-artist">' + esc(c.creator) + '</div>' +
            '</div>' +
            '<div class="track-meta">' +
              '<div class="track-best"></div>' +
            '</div>' +
          '</div>';
        }).join('');

        return '<div class="track-group' + (collapsed ? ' collapsed' : '') + '"' +
            ' data-song="' + esc(s.id) + '">' +
          '<button type="button" class="track-folder" data-folder="' + esc(s.id) + '"' +
            ' title="右键：把本曲目所有谱面收藏到指定收藏夹"' +
            ' aria-expanded="' + (collapsed ? 'false' : 'true') + '">' +
            '<span class="folder-thumb">' +
              (s.coverUrl ? '<img src="' + esc(s.coverUrl) + '" alt="" />' : '<i>♪</i>') +
            '</span>' +
            '<span class="folder-text">' +
              '<b class="folder-title">' + esc(s.title) + '</b>' +
              '<span class="folder-sub">' + esc(s.artist) + ' · ' + g.items.length + ' 个谱面</span>' +
            '</span>' +
            '<span class="folder-caret">▾</span>' +
          '</button>' +
          '<div class="folder-body">' + rows + '</div>' +
        '</div>';
      }).join('') + '</div>' +
        '<div class="arc-bar"><div class="arc-thumb"></div></div>';
    }

    // 谱面行
    Array.prototype.forEach.call(el.chartList.querySelectorAll('.track-card'), (card) => {
      card.addEventListener('click', () => {
        selectChart(card.dataset.song, card.dataset.diff);
        openBeatmap();
      });
      card.addEventListener('dblclick', () => {
        selectChart(card.dataset.song, card.dataset.diff);
        startGame();
      });
      card.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        // 先选中这张谱，再打开收藏弹窗（和星形按钮一致）
        selectChart(card.dataset.song, card.dataset.diff);
        openFavPicker('add');
      });
    });

    // 目录折叠
    Array.prototype.forEach.call(el.chartList.querySelectorAll('.track-folder'), (btn) => {
      btn.addEventListener('click', () => {
        const group = btn.parentNode;
        const id = btn.dataset.folder;
        const next = !group.classList.contains('collapsed');

        // 点别的曲目行也切到这首歌并试听：选中它的第一张谱，但不打断折叠操作
        if (state.songId !== id) {
          const song = songs.filter((s) => s.id === id)[0];
          if (song && song.charts && song.charts.length) {
            selectChart(id, song.charts[0].id, { keepCollapsed: true });
          }
        } else {
          // 已经是当前歌：正在播就不动，暂停中（比如从设置页回来）则恢复
          playSongPreview(currentSong(), currentDiff(), false);
        }

        group.classList.toggle('collapsed', next);
        btn.setAttribute('aria-expanded', next ? 'false' : 'true');
        state.collapsed[id] = next;
        arcRefresh();
      });
      // 右键曲目目录：把这首曲子的所有谱面批量收藏到指定收藏夹
      btn.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        openFavPickerBatch(btn.dataset.folder);
      });
    });

    updateSongInfo();
    updateFoot();
    updateBestLine();
    updateOpts();
    // renderCharts 重写了 innerHTML，需要重新测量并恢复滚动位置
    arcAfterRender();
  }

  // ---------- 弧形轨道（自绘滚动） ----------
  // 曲目沿一段很扁的圆弧排布：屏幕中央向左收 ARC_MAX_X，上下两端回到基准线。
  // 曲目不足一屏时补出虚拟行程，少量曲目也能走完整条弧线。
  // 不使用原生滚动条：滚轮驱动 offset，越界时带阻尼，松开后回弹到合法范围。
  const ARC_MAX_X = 46;
  const ARC_OVER = 96;
  const LIST_POS_KEY = 'starfallvortex.listpos.v1';

  const arc = {
    offset: 0,
    target: 0,
    max: 0,
    viewH: 0,
    contentH: 0,
    scrollH: 0,
    gain: 1,
    raf: 0,
    wheelTimer: 0,
    restored: false
  };

  function arcClamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function arcParts() {
    const list = el.chartList;
    if (!list) return null;
    return {
      list: list,
      track: list.querySelector('.arc-track'),
      bar: list.querySelector('.arc-bar'),
      thumb: list.querySelector('.arc-thumb')
    };
  }

  function arcMeasure() {
    const p = arcParts();
    if (!p || !p.track) return false;

    const cs = getComputedStyle(p.list);
    const padTop = parseFloat(cs.paddingTop) || 0;
    const padBottom = parseFloat(cs.paddingBottom) || 0;
    arc.viewH = Math.max(60, p.list.clientHeight - padTop - padBottom);

    // 清掉上次的虚拟留白，offsetTop 才只反映曲目本身的位置
    p.track.style.paddingTop = '';
    p.track.style.paddingBottom = '';

    const groups = Array.prototype.slice.call(p.track.children);
    if (!groups.length) {
      arc.contentH = 0;
      arc.scrollH = 0;
      arc.max = 0;
      arc.gain = 1;
      return true;
    }

    const last = groups[groups.length - 1];
    arc.contentH = last.offsetTop + last.offsetHeight;
    arc.gain = 1;
    if (arc.contentH <= arc.viewH + 0.5) {
      // 不足一屏时补虚拟行程：曲目从贴底滑到贴顶，整条弧线都能走一遍
      arc.scrollH = 2 * arc.viewH - arc.contentH;
      p.track.style.paddingTop = (arc.viewH - arc.contentH) + 'px';
      arc.max = arc.scrollH - arc.viewH;

      // 短列表的曲目始终完整可见，够不到视口边缘；放大相位让首尾正好落在弧线两端
      const half = Math.max(1, arc.viewH / 2);
      const first = groups[0];
      const topQ = (first.offsetTop + first.offsetHeight / 2 - half) / half;
      const bottomQ = (last.offsetTop + last.offsetHeight / 2 - arc.max - half) / half;
      const edgeQ = Math.max(Math.abs(topQ), Math.abs(bottomQ), 0.001);
      arc.gain = arcClamp(1 / edgeQ, 1, 1.8);
    } else {
      arc.scrollH = arc.contentH;
      arc.max = Math.max(0, arc.scrollH - arc.viewH);
    }
    return true;
  }

  function arcApply() {
    const p = arcParts();
    if (!p || !p.track) return;

    p.track.style.transform = 'translateY(' + (-arc.offset).toFixed(2) + 'px)';

    const half = Math.max(1, arc.viewH / 2);
    const groups = Array.prototype.slice.call(p.track.children);
    groups.forEach((g) => {
      const dy = (g.offsetTop + g.offsetHeight / 2) - arc.offset - half;
      const q = arcClamp((dy / half) * arc.gain, -1, 1);
      const x = -ARC_MAX_X * (1 - q * q);
      const scale = 1 - Math.abs(q) * 0.045;
      g.style.transform = 'translateX(' + x.toFixed(2) + 'px) scale(' + scale.toFixed(3) + ')';
      g.style.opacity = String(1 - Math.abs(q) * 0.22);
      g.style.zIndex = String(100 - Math.round(Math.abs(q) * 30));
    });

    arcUpdateBar();
  }

  function arcUpdateBar() {
    const p = arcParts();
    if (!p || !p.bar || !p.thumb) return;

    const barH = p.bar.clientHeight;
    if (!barH) return;

    if (arc.max <= 0.5) {
      p.bar.style.opacity = '0.12';
      p.thumb.style.height = barH + 'px';
      p.thumb.style.transform = 'translateY(0px)';
      return;
    }

    p.bar.style.opacity = '0.75';
    const thumbH = Math.max(28, Math.min(barH, (arc.viewH / arc.scrollH) * barH));
    const travel = barH - thumbH;
    const frac = arc.max ? arcClamp(arc.offset / arc.max, 0, 1) : 0;
    p.thumb.style.height = thumbH.toFixed(1) + 'px';
    p.thumb.style.transform = 'translateY(' + (frac * travel).toFixed(1) + 'px)';
  }

  function arcTick() {
    const diff = arc.target - arc.offset;
    if (Math.abs(diff) < 0.5) {
      arc.offset = arc.target;
      arcApply();
      arc.raf = 0;
      return;
    }
    arc.offset += diff * 0.2;
    arcApply();
    arc.raf = requestAnimationFrame(arcTick);
  }

  function arcKick() {
    if (!arc.raf) arc.raf = requestAnimationFrame(arcTick);
  }

  function arcSave() {
    try {
      const frac = arc.max ? arcClamp(arc.offset / arc.max, 0, 1) : 0;
      localStorage.setItem(LIST_POS_KEY, String(frac));
    } catch (e) { /* 忽略 */ }
  }

  function arcRestore() {
    if (arc.restored) return;
    arc.restored = true;
    let frac = 0;
    try { frac = Number(localStorage.getItem(LIST_POS_KEY)) || 0; } catch (e) { frac = 0; }
    frac = arcClamp(frac, 0, 1);
    arc.offset = arc.target = frac * arc.max;
  }

  // 滚轮：正常范围内跟随；越界时加阻尼，松手后回弹
  function arcWheel(delta) {
    const out = arc.target < 0 || arc.target > arc.max;
    arc.target += out ? delta * 0.35 : delta * 0.9;
    arc.target = arcClamp(arc.target, -ARC_OVER, arc.max + ARC_OVER);
    arcKick();

    if (arc.wheelTimer) clearTimeout(arc.wheelTimer);
    arc.wheelTimer = setTimeout(() => {
      arc.wheelTimer = 0;
      arc.target = arcClamp(arc.target, 0, arc.max);
      arcKick();
      arcSave();
    }, 170);
  }

  // 滚动条：直接映射到合法范围，不会把曲目拖出界
  function arcSeekBar(clientY) {
    const p = arcParts();
    if (!p || !p.bar) return;
    const box = p.bar.getBoundingClientRect();
    const thumbH = p.thumb ? p.thumb.offsetHeight : 28;
    const travel = Math.max(1, box.height - thumbH);
    const frac = arcClamp((clientY - box.top - thumbH / 2) / travel, 0, 1);
    arc.offset = arc.target = frac * arc.max;
    arcApply();
    arcSave();
  }

  function arcBindBar() {
    const p = arcParts();
    if (!p || !p.bar) return;

    let dragging = false;
    p.bar.addEventListener('pointerdown', (e) => {
      dragging = true;
      if (p.bar.setPointerCapture) p.bar.setPointerCapture(e.pointerId);
      arcSeekBar(e.clientY);
      e.preventDefault();
    });
    p.bar.addEventListener('pointermove', (e) => { if (dragging) arcSeekBar(e.clientY); });
    const stop = () => { dragging = false; };
    p.bar.addEventListener('pointerup', stop);
    p.bar.addEventListener('pointercancel', stop);
  }

  function arcRefresh() {
    const run = () => {
      if (!arcMeasure()) return;
      if (!arc.restored) arcRestore();
      arc.offset = arcClamp(arc.offset, 0, arc.max);
      arc.target = arcClamp(arc.target, 0, arc.max);
      arcApply();
    };
    // 先同步量一次，窗口被挡住/最小化时 rAF 不触发也能摆好首帧
    run();
    requestAnimationFrame(run);
  }

  function arcAfterRender() {
    arcBindBar();
    arcRefresh();
  }

  // 底部「当前谱面」块已移除，保留空函数供原有调用点使用
  function updateFoot() {}

  function selectChart(songId, diffId, opts) {
    state.songId = songId;
    state.difficulty = diffId;
    state.noSelection = false;

    // 选中折叠中的曲目时自动展开；点曲目目录行自己开合时传 keepCollapsed 跳过，
    // 否则会把用户刚折叠的组又展开。
    if (!(opts && opts.keepCollapsed)) {
      Array.prototype.forEach.call(el.chartList.querySelectorAll('.track-group'), (group) => {
        if (group.dataset.song !== songId || !group.classList.contains('collapsed')) return;
        group.classList.remove('collapsed');
        state.collapsed[songId] = false;
        const btn = group.querySelector('.track-folder');
        if (btn) btn.setAttribute('aria-expanded', 'true');
      });
    }

    Array.prototype.forEach.call(el.chartList.querySelectorAll('.track-card'), (card) => {
      card.classList.toggle('selected', card.dataset.song === songId && card.dataset.diff === diffId);
    });
    updateSongInfo();
    updateFoot();
    updateBestLine();
    updateOpts();
    if (beatmapOpen()) requestAnimationFrame(drawDensity);
    playSongPreview(currentSong(), currentDiff(), !!(opts && opts.previewFromStart));
  }

  // ---------- 模式弹窗 ----------
  const MODE_ORDER = ['auto', 'random', 'mirror', 'constFlow', 'rate', 'hiddenUpper', 'hiddenLower'];

  function modeOpen() {
    return !!el.modeModal && !el.modeModal.classList.contains('hidden');
  }

  function renderModeGrid() {
    if (!el.modeGrid) return;

    function cellHtml(key) {
      const info = MOD_INFO[key];
      const on = state.mods[key];
      const cfg = sliderConfig(key);
      let tipSlider = '';
      if (cfg && info.adjustable) {
        tipSlider =
          '<div class="mode-tip-slider">' +
            '<input type="range" data-slider="' + key + '" min="' + cfg.min + '" max="' + cfg.max +
              '" step="' + cfg.step + '" value="' + cfg.get() + '" />' +
            '<b data-slider-val="' + key + '">' + cfg.fmt(cfg.get()) + '</b>' +
          '</div>';
      }
      return '<div class="mode-cell' + (on ? ' on' : '') + '" data-mode="' + key + '" role="button" tabindex="0" aria-pressed="' + !!on + '">' +
        '<span class="mode-cell-code">' + info.code + '</span>' +
        '<span class="mode-cell-name">' + info.name + '</span>' +
        '<div class="mode-tip">' +
          '<div class="mode-tip-name">' + info.en + '</div>' +
          '<div class="mode-tip-desc">' + info.desc + '</div>' +
          tipSlider +
        '</div>' +
        '</div>';
    }

    // 普通文字流：4 列网格，从左到右排满一行后换行，最后一行仍然靠左
    el.modeGrid.innerHTML = MODE_ORDER.map(cellHtml).join('');

    el.modeGrid.querySelectorAll('[data-mode]').forEach((cell) => {
      const key = cell.dataset.mode;
      cell.addEventListener('click', (ev) => {
        // 点滑条不要触发模式切换
        if (ev.target.closest('.mode-tip-slider')) return;
        state.mods[key] = !state.mods[key];
        saveModState();
        renderModeGrid();
      });
      cell.addEventListener('keydown', (ev) => {
        if (ev.code === 'Space' || ev.code === 'Enter') {
          ev.preventDefault();
          state.mods[key] = !state.mods[key];
          saveModState();
          renderModeGrid();
        }
      });
    });

    // 滑条独立绑定，值变化实时更新对应参数与显示
    el.modeGrid.querySelectorAll('[data-slider]').forEach((input) => {
      const key = input.dataset.slider;
      const cfg = sliderConfig(key);
      input.addEventListener('input', () => {
        const v = Number(input.value);
        cfg.set(v);
        saveModState();
        const label = el.modeGrid.querySelector('[data-slider-val="' + key + '"]');
        if (label) label.textContent = cfg.fmt(v);
      });
    });
  }

  // 可调模式：滑条范围与显示格式
  function sliderConfig(key) {
    if (key === 'rate') return { min: 1, max: 200, step: 1, get: () => state.modParams.rate * 100, set: (v) => { state.modParams.rate = v / 100; }, fmt: (v) => (v / 100).toFixed(2) + '×' };
    if (key === 'hiddenUpper') return { min: 0, max: 100, step: 1, get: () => state.modParams.hiddenUpper * 100, set: (v) => { state.modParams.hiddenUpper = v / 100; }, fmt: (v) => v + '%' };
    if (key === 'hiddenLower') return { min: 0, max: 100, step: 1, get: () => state.modParams.hiddenLower * 100, set: (v) => { state.modParams.hiddenLower = v / 100; }, fmt: (v) => v + '%' };
    return null;
  }

  // 模式选择持久化：关闭游戏再打开也保持上次的开关与参数
  const MOD_STORE = 'sv.mods';

  function loadModState() {
    try {
      const raw = JSON.parse(localStorage.getItem(MOD_STORE) || 'null');
      if (!raw || typeof raw !== 'object') return;

      const mods = raw.mods && typeof raw.mods === 'object' ? raw.mods : {};
      Object.keys(state.mods).forEach((key) => {
        if (typeof mods[key] === 'boolean') state.mods[key] = mods[key];
      });

      const p = raw.params && typeof raw.params === 'object' ? raw.params : {};
      const num = (value, min, max, fallback) => {
        const n = Number(value);
        return isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
      };
      state.modParams.fallSpeed = Math.round(num(p.fallSpeed, -100, 100, state.modParams.fallSpeed));
      state.modParams.rate = num(p.rate, 0.01, 2, state.modParams.rate);
      state.modParams.hiddenUpper = num(p.hiddenUpper, 0, 1, state.modParams.hiddenUpper);
      state.modParams.hiddenLower = num(p.hiddenLower, 0, 1, state.modParams.hiddenLower);
    } catch (e) { /* 存档损坏就保持默认 */ }
  }

  function saveModState() {
    try {
      localStorage.setItem(MOD_STORE, JSON.stringify({
        mods: state.mods,
        params: state.modParams
      }));
    } catch (e) { /* 忽略写入失败 */ }
  }

  loadModState();

  function openModeModal() {
    if (!el.modeModal) return;
    renderModeGrid();
    syncFallSpeed();
    el.modeModal.classList.remove('hidden');
  }

  function closeModeModal() {
    if (!el.modeModal) return;
    el.modeModal.classList.add('hidden');
    stopSpeedPreview();
  }

  function syncFallSpeed() {
    if (!el.optFallSpeed) return;
    el.optFallSpeed.value = String(state.modParams.fallSpeed);
    el.fallSpeedVal.textContent = String(state.modParams.fallSpeed);
    previewValue = Number(state.modParams.fallSpeed) || 0;
  }

  // 速度预览直接画在模式弹窗左侧的 canvas 上，不另开系统窗口
  let previewRaf = 0;
  let previewPhase = 0;
  let previewLast = 0;
  let previewValue = 1;
  let previewCtx = null;

  function startSpeedPreview(value) {
    if (!el.speedPreview) return;
    previewValue = Number(value) || 0;
    el.speedPreview.classList.remove('hidden');
    if (!previewCtx) previewCtx = el.speedPreview.getContext('2d');
    if (!previewRaf) {
      previewLast = 0;
      previewRaf = requestAnimationFrame(drawSpeedPreview);
    }
  }

  function stopSpeedPreview() {
    if (previewRaf) {
      cancelAnimationFrame(previewRaf);
      previewRaf = 0;
    }
    if (el.speedPreview) el.speedPreview.classList.add('hidden');
    previewPhase = 0;
  }

  function drawSpeedPreview(ts) {
    if (!previewCtx || !el.speedPreview || el.speedPreview.classList.contains('hidden') ||
        !el.modeModal || el.modeModal.classList.contains('hidden')) {
      previewRaf = 0;
      return;
    }

    const c = el.speedPreview;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth || 126;
    const h = c.clientHeight || 508;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }

    const ctx = previewCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (!previewLast) previewLast = ts;
    const dt = Math.min(0.05, Math.max(0, (ts - previewLast) / 1000));
    previewLast = ts;

    const v = previewValue;
    const mul = 1 + Math.abs(v) * 0.05;
    const frozen = v === 0;
    const reverse = !frozen && v < 0;
    const mag = Math.max(0.1, mul);
    if (!frozen) previewPhase = (previewPhase + dt * 0.55 * mag) % 1;

    const top = 64;
    const bottom = h - 24;
    const trackH = Math.max(30, bottom - top);
    const laneW = Math.max(40, w - 28);
    const x0 = (w - laneW) / 2;

    // 顶部数值
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(190, 208, 230, 0.55)';
    ctx.font = '9px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.fillText('下落速度', 10, 14);

    const big = frozen ? '0' : (v > 0 ? '+' : '') + v;
    ctx.fillStyle = 'rgba(238, 245, 255, 0.96)';
    ctx.font = '800 24px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.fillText(big, 10, 42);

    let stateText = mul.toFixed(2) + '×';
    if (frozen) stateText = '谱面静止';
    else if (reverse) stateText = '倒流 ' + mag.toFixed(2) + '×';
    ctx.fillStyle = 'rgba(150, 200, 255, 0.86)';
    ctx.font = '700 9px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.fillText(stateText, 10, 56);

    // 单轨
    ctx.fillStyle = 'rgba(30, 48, 76, 0.42)';
    ctx.fillRect(x0, top, laneW, trackH);
    ctx.strokeStyle = 'rgba(90, 140, 200, 0.4)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 0.5, top + 0.5, laneW - 1, trackH - 1);

    const judgeY = reverse ? top + 1 : bottom - 1;
    ctx.strokeStyle = 'rgba(190, 225, 255, 0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x0, judgeY);
    ctx.lineTo(x0 + laneW, judgeY);
    ctx.stroke();

    const cols = ['#ff6ca8', '#ffc460', '#78d8b8', '#84a8ff'];
    for (let k = 0; k < 5; k++) {
      const p = (previewPhase + k / 5) % 1;
      const yy = reverse ? bottom - p * trackH : top + p * trackH;
      const ny = yy - 6;
      ctx.fillStyle = cols[k % cols.length];
      ctx.fillRect(x0 + 7, ny, laneW - 14, 12);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.fillRect(x0 + 11, ny + 2.5, laneW - 22, 2);
    }

    if (frozen) {
      ctx.fillStyle = 'rgba(4, 8, 18, 0.86)';
      ctx.fillRect(x0, (top + bottom) / 2 - 15, laneW, 30);
      ctx.fillStyle = 'rgba(238, 245, 255, 0.95)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 12px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.fillText('静止', x0 + laneW / 2, (top + bottom) / 2);
    }

    previewRaf = requestAnimationFrame(drawSpeedPreview);
  }

  if (el.optFallSpeed) {
    el.optFallSpeed.addEventListener('input', () => {
      state.modParams.fallSpeed = Number(el.optFallSpeed.value);
      el.fallSpeedVal.textContent = el.optFallSpeed.value;
      saveModState();
      startSpeedPreview(state.modParams.fallSpeed);
    });
    // 松开滑条后预览保持显示，只有关闭模式弹窗 / 开始游戏时才收起
  }

  if (el.btnModeReset) {
    el.btnModeReset.addEventListener('click', () => {
      Object.keys(state.mods).forEach((k) => { state.mods[k] = false; });
      state.modParams.rate = 1;
      state.modParams.hiddenUpper = 0.3;
      state.modParams.hiddenLower = 0.3;
      if (engine && engine.setRate) engine.setRate(1);
      saveModState();
      renderModeGrid();
      syncFallSpeed();
      if (el.speedPreview && !el.speedPreview.classList.contains('hidden')) {
        startSpeedPreview(state.modParams.fallSpeed);
      }
      showToast('模式已重置');
    });
  }

  // ---------- 音量与打击音 ----------
  const VOLUME_STORE = 'sv.volumes';
  const HIT_STORE = 'sv.hitSound';

  function clampVolume(value, fallback) {
    const n = Number(value);
    return isFinite(n) ? Math.max(0, Math.min(1, n)) : fallback;
  }

  let volumeSettings = { master: 1, music: 1, effect: 0.8 };

  function readVolumes() {
    try {
      const raw = JSON.parse(localStorage.getItem(VOLUME_STORE) || 'null');
      if (raw && typeof raw === 'object') {
        volumeSettings = {
          master: clampVolume(raw.master, 1),
          music: clampVolume(raw.music, 1),
          effect: clampVolume(raw.effect, 0.8)
        };
      }
    } catch (e) { /* 用默认值 */ }
  }

  function applyVolumes(save) {
    engine.setVolumes(volumeSettings.master, volumeSettings.music, volumeSettings.effect);
    syncPreviewVolume();
    const ui = [
      [el.optVolMaster, el.volMasterVal, volumeSettings.master],
      [el.optVolMusic, el.volMusicVal, volumeSettings.music],
      [el.optVolEffect, el.volEffectVal, volumeSettings.effect]
    ];
    ui.forEach(([input, label, value]) => {
      const pct = Math.round(value * 100);
      if (input) input.value = String(pct);
      if (label) label.textContent = pct + '%';
    });
    if (save) {
      try { localStorage.setItem(VOLUME_STORE, JSON.stringify(volumeSettings)); } catch (e) { /* 忽略 */ }
    }
  }

  function bindVolumeSlider(input, key) {
    if (!input) return;
    input.addEventListener('input', () => {
      volumeSettings[key] = clampVolume(Number(input.value) / 100, volumeSettings[key]);
      applyVolumes(true);
    });
  }

  // ---------- 选歌试听 ----------
  // 游戏音轨走 Web Audio 精确时钟，试听只是背景播放，用独立的 media 元素，
  // 避免两套时钟互相干扰，也方便切歌时只改 currentTime。
  function previewAudio() {
    if (!songPreview.el) {
      const a = new Audio();
      a.preload = 'auto';
      a.addEventListener('ended', onPreviewEnded);
      songPreview.el = a;
    }
    return songPreview.el;
  }

  function previewVolume() {
    return Math.max(0, Math.min(1, volumeSettings.master * volumeSettings.music));
  }

  // 接上 Web Audio 后音量由 gain 控制，元素音量保持 1，避免二次衰减。
  function syncPreviewVolume() {
    const v = previewVolume();
    if (songPreview.gain) {
      try { songPreview.gain.gain.value = v; } catch (e) { /* 忽略 */ }
    } else if (songPreview.el) {
      try { songPreview.el.volume = v; } catch (e) { /* 忽略 */ }
    }
  }

  // 把试听 <audio> 接进 Web Audio，才能取频谱画左侧可视化。
  // MediaElementSource 每个元素只能建一次，所以缓存在 songPreview 里；
  // 建失败（跨域 / 重复绑定）就退回普通 <audio>，只是没有频谱。
  function ensurePreviewGraph() {
    if (songPreview.analyser) return songPreview.analyser;

    const a = previewAudio();
    const ctx = engine.ensureCtx ? engine.ensureCtx() : null;
    if (!ctx || !ctx.createMediaElementSource) return null;

    if (ctx.state === 'suspended') {
      try { ctx.resume(); } catch (e) { /* 自动播放策略拦下时静默 */ }
    }

    try {
      const src = ctx.createMediaElementSource(a);
      const gain = ctx.createGain();
      gain.gain.value = previewVolume();
      const an = ctx.createAnalyser();
      an.fftSize = 256;
      an.smoothingTimeConstant = 0.78;
      src.connect(gain);
      gain.connect(an);
      an.connect(ctx.destination);
      songPreview.source = src;
      songPreview.gain = gain;
      songPreview.analyser = an;
      // 音量改由 gain 控制，元素音量拉满避免二次衰减
      try { a.volume = 1; } catch (e) { /* 忽略 */ }
      syncPreviewVolume();
      return an;
    } catch (e) {
      return null;
    }
  }

  function previewSpectrum(out) {
    const an = songPreview.analyser;
    if (!an) return null;
    const n = an.frequencyBinCount || 128;
    let arr = out;
    if (!arr || arr.length !== n) arr = new Uint8Array(n);
    try {
      an.getByteFrequencyData(arr);
    } catch (e) {
      return null;
    }
    return arr;
  }

  // Malody 的 preview 是毫秒/1000，osu 没写 PreviewTime 时是 -1，都当「从头播」
  function previewStartAt(diff, fromStart) {
    if (fromStart) return 0;
    const p = Number(diff && diff.preview);
    return p > 0 ? p : 0;
  }

  function pauseSongPreview() {
    const a = songPreview.el;
    if (a && !a.paused) {
      try { a.pause(); } catch (e) { /* 忽略 */ }
    }
  }

  function stopSongPreview() {
    const a = songPreview.el;
    if (a) {
      try { a.pause(); } catch (e) { /* 忽略 */ }
      try { a.removeAttribute('src'); a.load(); } catch (e) { /* 忽略 */ }
    }
    songPreview.songId = '';
    songPreview.url = '';
  }

  function resumeSongPreview() {
    if (state.mode !== 'menu' || state.view !== 'play') return;
    const a = songPreview.el;
    if (!a || !a.getAttribute('src')) return;
    const p = a.play();
    if (p && p.catch) p.catch(() => { /* 自动播放被拦时静默 */ });
  }

  // 选中谱面后自动试听：从该谱的 preview 时间开始。
  // 同一首歌换谱面不重播（保持当前播放位置）；fromStart 只给「播完随机下一首」用。
  function playSongPreview(song, diff, fromStart) {
    if (!song || state.mode !== 'menu' || state.view !== 'play') return;

    const url = (diff && diff.audioUrl) || song.audioUrl || '';
    if (!url) return;

    const a = previewAudio();
    ensurePreviewGraph();

    // 同一首歌且正在播：切谱面不打断
    if (songPreview.songId === song.id && !a.paused && !a.ended) return;

    const startAt = previewStartAt(diff, fromStart);

    // 同一首歌、同一个音轨：只调整位置继续播，不重新加载
    if (songPreview.songId === song.id && songPreview.url === url) {
      try { a.currentTime = startAt; } catch (e) { /* 元数据未就绪 */ }
      resumeSongPreview();
      return;
    }

    songPreview.songId = song.id;
    songPreview.url = url;
    syncPreviewVolume();
    a.src = url;

    const seek = () => {
      try { a.currentTime = startAt; } catch (e) { /* 忽略 */ }
      const p = a.play();
      if (p && p.catch) p.catch(() => { /* 自动播放被拦时静默 */ });
    };
    // 元数据就绪后再 seek，否则 currentTime 赋值会被忽略
    if (a.readyState >= 1) seek();
    else a.addEventListener('loadedmetadata', seek, { once: true });
  }

  // 播完：随机换一首，从头开始
  function onPreviewEnded() {
    if (!songs.length || state.mode !== 'menu' || state.view !== 'play') return;
    const pool = songs.filter((s) => s.id !== songPreview.songId);
    const list = pool.length ? pool : songs;
    const pick = list[Math.floor(Math.random() * list.length)];
    const charts = (pick && pick.charts) || [];
    if (!charts.length) return;
    // 只换背景试听，不动列表选中和详情浮窗
    playSongPreview(pick, charts[0], true);
  }

  let hitSounds = [{ file: '', name: '默认打击音', builtin: true }];
  let currentHitFile = '';
  try { currentHitFile = localStorage.getItem(HIT_STORE) || ''; } catch (e) { currentHitFile = ''; }

  function hitSoundUrl(file) {
    return file ? 'hitsounds/' + encodeURIComponent(file) : '';
  }

  function hitSoundName(file) {
    const item = hitSounds.find((s) => s.file === file);
    return item ? item.name : '默认打击音';
  }

  function updateHitCurrent() {
    if (el.hitSoundCurrent) el.hitSoundCurrent.textContent = hitSoundName(currentHitFile);
  }

  function renderHitList() {
    if (!el.hitList) return;
    const items = hitSounds.length ? hitSounds : [{ file: '', name: '默认打击音', builtin: true }];
    el.hitList.innerHTML = items.map((item) => {
      const on = item.file === currentHitFile;
      const nameHtml = item.builtin
        ? '<span class="hit-name">' + esc(item.name) + '</span>'
        : '<input type="text" class="hit-name-input" data-file="' + esc(item.file) + '" value="' + esc(item.name) + '" maxlength="40" title="点击改名" />';
      return '<div class="hit-item' + (on ? ' on' : '') + '" data-file="' + esc(item.file) + '">' +
        '<input type="radio" class="hit-radio" name="hitSound" value="' + esc(item.file) + '"' + (on ? ' checked' : '') + ' />' +
        '<div class="hit-mid">' + nameHtml +
          (item.builtin ? '<span class="hit-badge">内置</span>' : '') +
        '</div>' +
        '<div class="hit-tools">' +
          '<button type="button" class="hit-mini" data-hit-preview="' + esc(item.file) + '">试听</button>' +
          (item.builtin ? '' : '<button type="button" class="hit-mini danger" data-hit-delete="' + esc(item.file) + '">删除</button>') +
        '</div>' +
        '</div>';
    }).join('');
  }

  function applyCurrentHitSound() {
    if (!hitSounds.some((s) => s.file === currentHitFile)) currentHitFile = '';
    const file = currentHitFile;
    try { localStorage.setItem(HIT_STORE, currentHitFile); } catch (e) { /* 忽略 */ }
    updateHitCurrent();
    renderHitList();
    engine.loadHitSound(hitSoundUrl(file)).then((ok) => {
      if (!ok && file && file === currentHitFile) {
        showToast('打击音加载失败，已回退默认', 4000);
        currentHitFile = '';
        applyCurrentHitSound();
      }
    });
  }

  function selectHitSound(file, preview) {
    const next = file || '';
    if (!hitSounds.some((s) => s.file === next)) return;
    currentHitFile = next;
    applyCurrentHitSound();
    if (preview) previewHitSound(currentHitFile);
  }

  function previewHitSound(file) {
    const item = hitSounds.find((s) => s.file === file);
    if (!item) return;
    engine.previewHit(hitSoundUrl(item.file)).then((ok) => {
      if (!ok && item.file) showToast('试听失败：' + item.name, 4000);
    });
  }

  function hitHostSend(payload) {
    if (!window.chrome || !window.chrome.webview) {
      showToast('打击音管理仅在桌面版可用', 3500);
      return false;
    }
    try {
      window.chrome.webview.postMessage(payload);
      return true;
    } catch (e) {
      showToast('发送失败：' + (e && e.message ? e.message : e), 4000);
      return false;
    }
  }

  function requestHitSounds() {
    renderHitList();
    updateHitCurrent();
    if (!window.chrome || !window.chrome.webview) return;
    window.chrome.webview.postMessage({ type: 'listHitSounds' });
  }

  function handleHitSoundList(msg) {
    if (Array.isArray(msg.items)) {
      hitSounds = msg.items
        .filter((s) => s && typeof s.file === 'string')
        .map((s) => ({
          file: s.file,
          name: String(s.name || (s.file ? s.file : '默认打击音')),
          builtin: !!s.builtin
        }));
      if (!hitSounds.some((s) => s.file === '' && s.builtin)) {
        hitSounds.unshift({ file: '', name: '默认打击音', builtin: true });
      }
    }
    if (typeof msg.file === 'string' && msg.file) currentHitFile = msg.file;
    applyCurrentHitSound();
    if (msg.message) showToast(msg.message, msg.ok === false ? 5000 : 2500);
  }

  async function deleteHitSound(file) {
    const item = hitSounds.find((s) => s.file === file);
    if (!item || item.builtin) return;
    const ok = await askConfirm('删除打击音「' + item.name + '」？', '删除');
    if (!ok) return;
    if (currentHitFile === file) currentHitFile = '';
    hitHostSend({ type: 'deleteHitSound', file });
  }

  readVolumes();
  applyVolumes(false);
  bindVolumeSlider(el.optVolMaster, 'master');
  bindVolumeSlider(el.optVolMusic, 'music');
  bindVolumeSlider(el.optVolEffect, 'effect');
  renderHitList();
  updateHitCurrent();

  if (el.btnPreviewHit) {
    el.btnPreviewHit.addEventListener('click', () => previewHitSound(currentHitFile));
  }

  if (el.btnImportHit && el.hitFile) {
    el.btnImportHit.addEventListener('click', () => el.hitFile.click());
    el.hitFile.addEventListener('change', async () => {
      const file = el.hitFile.files && el.hitFile.files[0];
      el.hitFile.value = '';
      if (!file) return;
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (bytes.length > 12 * 1024 * 1024) {
          showToast('音频文件太大，上限 12MB', 4000);
          return;
        }
        showToast('正在导入打击音…', 1500);
        hitHostSend({ type: 'importHitSound', name: file.name, data: bytesToBase64(bytes) });
      } catch (e) {
        showToast('读取音频失败：' + (e && e.message ? e.message : e), 4000);
      }
    });
  }

  if (el.hitList) {
    el.hitList.addEventListener('click', (ev) => {
      const previewBtn = ev.target.closest && ev.target.closest('[data-hit-preview]');
      if (previewBtn) {
        previewHitSound(previewBtn.dataset.hitPreview);
        return;
      }
      const delBtn = ev.target.closest && ev.target.closest('[data-hit-delete]');
      if (delBtn) {
        deleteHitSound(delBtn.dataset.hitDelete);
        return;
      }
      const row = ev.target.closest && ev.target.closest('.hit-item');
      if (row && !ev.target.closest('input') && !ev.target.closest('button')) {
        selectHitSound(row.dataset.file);
      }
    });
    el.hitList.addEventListener('change', (ev) => {
      if (ev.target.classList.contains('hit-radio')) {
        selectHitSound(ev.target.value);
        return;
      }
      if (ev.target.classList.contains('hit-name-input')) {
        const file = ev.target.dataset.file;
        const name = ev.target.value.trim();
        if (!name) {
          renderHitList();
          return;
        }
        hitHostSend({ type: 'renameHitSound', file, name });
      }
    });
    el.hitList.addEventListener('keydown', (ev) => {
      if (ev.target.classList.contains('hit-name-input') && ev.key === 'Enter') {
        ev.preventDefault();
        ev.target.blur();
      }
    });
  }

  if (el.btnModeClose) {
    el.btnModeClose.addEventListener('click', closeModeModal);
  }
  if (el.modeModal) {
    el.modeModal.addEventListener('click', (ev) => {
      if (ev.target === el.modeModal) closeModeModal();
    });
  }

  // ---------- 临时文件清理 ----------
  function hasHost() {
    return !!(window.chrome && window.chrome.webview);
  }

  function setWasteInfo(count, bytes) {
    if (!el.wasteDesc) return;
    if (!count) {
      el.wasteDesc.textContent = '没有需要清理的临时文件';
      if (el.btnCleanWaste) el.btnCleanWaste.disabled = true;
      return;
    }
    const mb = bytes / 1024 / 1024;
    el.wasteDesc.textContent = 'waste 文件夹有 ' + count + ' 个文件，共 ' +
      (mb >= 0.1 ? mb.toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB') + '，可安全删除';
    if (el.btnCleanWaste) el.btnCleanWaste.disabled = false;
  }

  function queryWaste() {
    if (!hasHost()) {
      setWasteInfo(0, 0);
      if (el.wasteDesc) el.wasteDesc.textContent = '清理功能仅在桌面版可用';
      if (el.btnCleanWaste) el.btnCleanWaste.disabled = true;
      return;
    }
    window.chrome.webview.postMessage({ type: 'queryWaste' });
  }

  if (el.btnCleanWaste) {
    el.btnCleanWaste.addEventListener('click', () => {
      if (!hasHost()) {
        showToast('清理功能仅在桌面版可用');
        return;
      }
      askConfirm('删除 waste 文件夹里的所有临时文件？曲库和其他文件不会受影响。', '删除').then((yes) => {
        if (!yes) return;
        window.chrome.webview.postMessage({ type: 'cleanWaste' });
        showToast('正在清理…', 1800);
      });
    });
  }

  // ---------- 自动检测无用文件 ----------
  let junkItems = [];
  let junkScanDone = false;
  let junkSelected = {};

  function fmtBytes(n) {
    const mb = n / 1024 / 1024;
    return mb >= 0.1 ? mb.toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  }

  function renderJunkList(items) {
    junkItems = items || [];
    junkScanDone = true;
    junkSelected = {};

    const box = el.junkList;
    const actions = el.junkActions;
    if (!box || !actions) return;

    if (!junkItems.length) {
      box.innerHTML = '<p class="junk-empty">没有检测到无用文件</p>';
      box.classList.remove('hidden');
      actions.classList.add('hidden');
      if (el.junkDesc) el.junkDesc.textContent = '没有检测到无用文件';
      return;
    }

    // 默认全部勾选
    junkItems.forEach((it, i) => { junkSelected[i] = true; });

    box.innerHTML = junkItems.map((it, i) => {
      const isDir = it.kind === 'dir';
      const size = it.count > 1
        ? it.count + ' 个文件 · ' + fmtBytes(it.bytes)
        : fmtBytes(it.bytes);
      return '<label class="junk-item">' +
        '<input type="checkbox" data-junk="' + i + '" checked />' +
        '<span class="junk-icon">' + (isDir ? '▣' : '·') + '</span>' +
        '<span class="junk-main">' +
          '<span class="junk-path">' + esc(it.path) + '</span>' +
          '<span class="junk-reason">' + esc(it.reason) + ' · ' + size + '</span>' +
        '</span>' +
        '</label>';
    }).join('');

    box.classList.remove('hidden');
    actions.classList.remove('hidden');
    if (el.junkDesc) el.junkDesc.textContent = '检测到 ' + junkItems.length + ' 项，勾选后移入 waste';

    box.querySelectorAll('[data-junk]').forEach((cb) => {
      cb.addEventListener('change', () => {
        junkSelected[Number(cb.dataset.junk)] = cb.checked;
      });
    });
  }

  function queryJunk() {
    if (!hasHost()) {
      if (el.junkDesc) el.junkDesc.textContent = '自动检测仅在桌面版可用';
      return;
    }
    if (el.junkDesc) el.junkDesc.textContent = '正在检测…';
    window.chrome.webview.postMessage({ type: 'scanJunk' });
  }

  if (el.btnScanJunk) {
    el.btnScanJunk.addEventListener('click', queryJunk);
  }

  if (el.btnSelectAllJunk) {
    el.btnSelectAllJunk.addEventListener('click', () => {
      const boxes = el.junkList ? el.junkList.querySelectorAll('[data-junk]') : [];
      const allOn = Array.prototype.every.call(boxes, (cb) => cb.checked);
      Array.prototype.forEach.call(boxes, (cb) => {
        cb.checked = !allOn;
        junkSelected[Number(cb.dataset.junk)] = !allOn;
      });
      el.btnSelectAllJunk.textContent = allOn ? '全选' : '全不选';
    });
  }

  if (el.btnMoveJunk) {
    el.btnMoveJunk.addEventListener('click', () => {
      const paths = junkItems.filter((it, i) => junkSelected[i])
        .map((it) => ({ path: it.path, kind: it.kind }));
      if (!paths.length) {
        showToast('没有勾选任何项目');
        return;
      }
      askConfirm('把选中的 ' + paths.length + ' 项移入 waste？只是移动，不是删除，随时可以还原。', '移入').then((yes) => {
        if (!yes) return;
        window.chrome.webview.postMessage({ type: 'moveJunkToWaste', paths: paths });
        showToast('正在移动…', 1800);
      });
    });
  }

  // ---------- 收藏操作：详情浮窗左下角的星形按钮 ----------
  // 星标只替换星星，按钮上的「收藏本谱」文字保持不动
  function updateOpts() {
    if (!el.btnModalFav) return;
    const star = el.modalFavStar || el.btnModalFav;
    const song = currentSong();
    const d = currentDiff();
    if (!song || !d) {
      star.textContent = '☆';
      el.btnModalFav.classList.remove('on');
      return;
    }
    const key = bestKey(song, d);
    const fav = currentFav();
    // 有当前收藏夹就看它；在「全部」视图下看是否已在任意收藏夹
    const on = fav ? inCurrentFav(key) : isFavAnywhere(key);
    star.textContent = on ? '★' : '☆';
    el.btnModalFav.classList.toggle('on', on);
    if (fav) {
      el.btnModalFav.title = on ? '取消收藏（' + fav.name + '）' : '收藏到「' + fav.name + '」';
    } else if (on) {
      const names = favsContaining(key).map((f) => f.name).join('、');
      el.btnModalFav.title = '已收藏在「' + names + '」，点击取消';
    } else {
      el.btnModalFav.title = '收藏（会放进「新建收藏夹」）';
    }
  }

  // ---------- 谱面详情浮窗 ----------
  function beatmapOpen() {
    return !!el.beatmapModal && !el.beatmapModal.classList.contains('hidden');
  }

  function openBeatmap() {
    if (!el.beatmapModal) return;
    updateSongInfo();
    updateFoot();
    updateBestLine();
    updateOpts();

    el.beatmapModal.classList.remove('hidden');

    // 位置兜底：CSS 不再用 transform 居中，统一由 JS 算绝对坐标。
    // 如果上次存的位置（或窗口尺寸变化）把浮窗推到屏幕外，打开时拉回来。
    const box = el.beatmapModal.getBoundingClientRect();
    if (box.top <= 8 || box.left <= 8 || box.right > window.innerWidth || box.bottom > window.innerHeight) {
      const h = el.beatmapModal.offsetHeight || 360;
      panelPlace(40, Math.max(8, (window.innerHeight - h) / 2), false);
    }

    // 浮窗显示后画布才有尺寸，下一帧再画密度条
    requestAnimationFrame(drawDensity);
  }

  function closeBeatmap() {
    if (!el.beatmapModal || el.beatmapModal.classList.contains('hidden')) return;
    el.beatmapModal.classList.add('hidden');
  }

  // ---------- 浮窗拖动 ----------
  // 位置记在 localStorage，下次启动还在原处；拖出可视区时自动夹回来
  const PANEL_KEY = 'starfallvortex.panel.v1';
  let panelDrag = null;

  function panelClamp(x, y) {
    const wrap = el.beatmapModal;
    const w = wrap.offsetWidth || 520;
    const h = wrap.offsetHeight || 360;
    return {
      x: Math.max(8, Math.min(Math.max(8, window.innerWidth - w - 8), x)),
      y: Math.max(8, Math.min(Math.max(8, window.innerHeight - h - 8), y))
    };
  }

  function panelPlace(x, y, persist) {
    const p = panelClamp(x, y);
    el.beatmapModal.style.left = p.x + 'px';
    el.beatmapModal.style.top = p.y + 'px';
    // 一旦拖动过就改用绝对坐标，撤掉 CSS 的垂直居中位移
    el.beatmapModal.style.transform = 'none';
    if (persist) {
      try { localStorage.setItem(PANEL_KEY, JSON.stringify(p)); } catch (e) { /* 忽略 */ }
    }
  }

  function panelRestore() {
    let p = null;
    try { p = JSON.parse(localStorage.getItem(PANEL_KEY) || 'null'); } catch (e) { /* 忽略 */ }
    if (p && typeof p.x === 'number' && typeof p.y === 'number') {
      panelPlace(p.x, p.y, false);
    }
  }

  function initPanelDrag() {
    const head = el.beatmapModal && el.beatmapModal.querySelector('.modal-head');
    if (!head) return;

    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest && e.target.closest('.modal-close')) return;
      const box = el.beatmapModal.getBoundingClientRect();
      const host = el.beatmapModal.offsetParent
        ? el.beatmapModal.offsetParent.getBoundingClientRect()
        : { left: 0, top: 0 };
      panelDrag = {
        dx: e.clientX - box.left,
        dy: e.clientY - box.top,
        baseLeft: host.left,
        baseTop: host.top
      };

      // 固化为绝对坐标：拖动时不再依赖 CSS 的默认位置
      el.beatmapModal.style.left = (box.left - host.left) + 'px';
      el.beatmapModal.style.top = (box.top - host.top) + 'px';
      el.beatmapModal.style.transform = 'none';

      el.beatmapModal.classList.add('dragging');
      if (head.setPointerCapture) head.setPointerCapture(e.pointerId);
      e.preventDefault();
    });

    head.addEventListener('pointermove', (e) => {
      if (!panelDrag) return;
      panelPlace(
        e.clientX - panelDrag.baseLeft - panelDrag.dx,
        e.clientY - panelDrag.baseTop - panelDrag.dy,
        false
      );
    });

    const stop = () => {
      if (!panelDrag) return;
      panelDrag = null;
      el.beatmapModal.classList.remove('dragging');
      panelPlace(
        parseFloat(el.beatmapModal.style.left) || 0,
        parseFloat(el.beatmapModal.style.top) || 0,
        true
      );
    };

    head.addEventListener('pointerup', stop);
    head.addEventListener('pointercancel', stop);
  }

  function moveSelection(delta) {
    const cards = Array.prototype.slice.call(el.chartList.querySelectorAll('.track-card'));
    if (!cards.length) return;
    let idx = -1;
    for (let i = 0; i < cards.length; i++) {
      if (cards[i].classList.contains('selected')) { idx = i; break; }
    }
    idx = idx < 0 ? 0 : Math.max(0, Math.min(cards.length - 1, idx + delta));
    const card = cards[idx];
    selectChart(card.dataset.song, card.dataset.diff);
    if (card.scrollIntoView) card.scrollIntoView({ block: 'nearest' });
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  // 谱面名称栏统一在最前面标出轨道数，取自谱面自身的 mode_ext.column，
  // 不看作者是否在 version 里手写了「4K」。已有同轨数前缀就不重复加，
  // 前缀轨数写错（比如 4K 谱却写成 7K）会自动纠正。
  function chartName(c) {
    if (!c) return '';
    const keys = Math.max(1, Math.round(Number(c.columns) || 4));
    const version = String(c.version || '').trim();
    const head = version.match(/^(\d+)\s*[Kk]\b/);

    if (head && Number(head[1]) === keys) return version;
    const rest = head ? version.slice(head[0].length).trim() : version;
    return keys + 'K' + (rest ? ' ' + rest : '');
  }

  function setView(name) {
    state.view = name;
    const views = { play: el.viewPlay, settings: el.viewSettings };
    Object.keys(views).forEach((key) => {
      if (views[key]) views[key].classList.toggle('hidden', key !== name);
    });
    if (name !== 'play' && beatmapOpen()) closeBeatmap();
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === name);
    });
    if (name === 'settings') {
      queryWaste();
      queryJunk();
      requestHitSounds();
    }
    // 设置页里要试听打击音，先把背景试听暂停；回选歌页再接着放
    if (name === 'play') resumeSongPreview();
    else pauseSongPreview();
  }

  // ---------- 布局 ----------
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    view.w = w;
    view.h = h;
    view.laneW = Math.max(62, Math.min(126, Math.min(w / 5.2, h / 4.6)));
    view.fieldW = view.laneW * LANES;
    view.x = (w - view.fieldW) / 2;
    // 0 = 谱面静止；正负对称，+v 和 -v 同速反向，所有负数都是倒流
    const fallSpeed = Number(state.modParams.fallSpeed) || 0;
    const fallMul = 1 + Math.abs(fallSpeed) * 0.05;
    view.frozen = fallSpeed === 0;
    view.reverse = !view.frozen && fallSpeed < 0;
    view.judgeY = Math.round(h * (view.reverse ? 0.17 : 0.83));
    view.fieldTop = view.reverse ? view.judgeY : 0;
    view.fieldBottom = view.reverse ? h : view.judgeY;
    const approachPx = view.reverse ? (h - view.judgeY) : view.judgeY;
    const mag = Math.max(0.1, fallMul);
    view.pxPerSec = view.frozen ? 0 : ((approachPx * state.speed * mag) / 1.75) * (view.reverse ? -1 : 1);

    drawDensity();
    resizeViz();

    // 窗口变小后浮窗可能被挤出可视区，夹回来（不写回 localStorage）
    // offsetWidth 为 0 说明浮窗当前不可见，跳过，免得用兜底尺寸把位置挪歪
    if (el.beatmapModal && el.beatmapModal.offsetWidth && el.beatmapModal.style.left) {
      panelPlace(parseFloat(el.beatmapModal.style.left) || 0, parseFloat(el.beatmapModal.style.top) || 0, false);
    }

    arcRefresh();
  }

  // ---------- 流程 ----------
  function startGame() {
    const song = currentSong();
    const diff = currentDiff();
    if (!song || !diff) return;
    stopSpeedPreview();
    // 试听和游戏音轨不能同时响
    stopSongPreview();

    state.speed = 1;
    state.offset = 0;
    pushRecent(bestKey(song, diff));
    // 浮窗不在这里关：它随 #menu 一起隐藏，回到选歌界面时自然还在

    // 模式参数：倍速同时加速音频和谱面时钟，note.t 保持原值（同一时间轴）
    const rate = state.mods.rate ? Math.max(0.01, Math.min(2, state.modParams.rate || 1)) : 1;
    state.rate = rate;
    const cols = Math.max(1, diff.columns || 4);

    // 用真实谱面替换原来的程序生成谱面
    state.chart = {
      notes: diff.notes,
      bpm: diff.bpm,
      duration: diff.length,
      timeTable: diff.timeTable || [{ beat: 0, bpm: diff.bpm }]
    };

    // 生成一份可安全修改的谱面副本（绝不污染 diff.notes）
    // 倍速只改音频播放速率和谱面时钟，不改 note.t，二者仍在同一时间轴上
    let lanes = null;
    if (state.mods.random) {
      lanes = Array.from({ length: cols }, (_, i) => i);
      for (let i = lanes.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = lanes[i]; lanes[i] = lanes[j]; lanes[j] = tmp;
      }
    }
    state.notes = diff.notes.map((n) => {
      let lane = n.lane;
      if (lanes) lane = lanes[lane] !== undefined ? lanes[lane] : lane;
      if (state.mods.mirror) lane = cols - 1 - lane;
      return { t: n.t, lane: lane, hold: n.hold || 0, judged: false };
    }).sort((a, b) => a.t - b.t);

    state.svMap = buildSvMap(state.chart.timeTable, state.chart.bpm);
    if (engine.setRate) engine.setRate(rate);

    // 谱面自带打击音优先；没有内置打击音时才用设置里选的全局打击音
    engine.loadHitSound(diff.hitSound || hitSoundUrl(currentHitFile));

    // 音轨从头播放；osu 谱面优先用自己 AudioFilename 指向的文件
    engine.load(diff.audioUrl || song.audioUrl, 0);
    state.mode = 'play';
    state.songTime = 0;
    state.score = 0;
    state.combo = 0;
    state.maxCombo = 0;
    state.counts = { perfect: 0, great: 0, good: 0, miss: 0 };
    state.accPoints = 0;
    state.judged = 0;
    state.missIndex = 0;
    state.effects = [];
    state.particles = [];
    state.feedback = null;
    state.pressed = [false, false, false, false];
    state.flash = [0, 0, 0, 0];
    hudCache = { score: '', acc: '', progress: -1 };

    resize();
    if (el.speedLabel) el.speedLabel.textContent = '4K';

    el.menu.classList.add('hidden');
    el.pause.classList.add('hidden');
    el.result.classList.add('hidden');
    el.hud.classList.remove('hidden');

    engine.start();
    updateHud();
  }

  function pauseGame() {
    if (state.mode !== 'play') return;
    state.mode = 'pause';
    engine.pause();
    el.pause.classList.remove('hidden');
  }

  function resumeGame() {
    if (state.mode !== 'pause') return;
    el.pause.classList.add('hidden');
    state.mode = 'play';
    engine.resume();
  }

  function quitToMenu() {
    engine.stop();
    state.mode = 'menu';
    state.songTime = 0;
    state.chart = null;
    state.notes = [];
    el.pause.classList.add('hidden');
    el.result.classList.add('hidden');
    el.hud.classList.add('hidden');
    el.menu.classList.remove('hidden');
    updateSongInfo();
    updateBestLine();
    // 回到选歌界面，接着试听当前谱面
    playSongPreview(currentSong(), currentDiff(), false);
  }

  function finish() {
    state.mode = 'result';
    engine.stop();
    el.hud.classList.add('hidden');

    const total = state.notes.length;
    const acc = state.judged > 0 ? (state.accPoints / (state.judged * 300)) * 100 : 0;
    const rank = rankOf(acc);
    const fullCombo = !isFrozen() && total > 0 && state.counts.miss === 0;
    const song = currentSong();
    const diff = currentDiff();

    const key = bestKey(song, diff);
    const best = loadBest(key);
    const isBest = !best || state.score > best.score;
    if (isBest && key && !isFrozen()) saveBest(key, { score: state.score, acc, rank });

    el.resultRank.textContent = rank;
    el.resultRank.classList.toggle('low', acc < 88);
    el.resultTitle.textContent = isFrozen() ? 'WASTED' : (isBest ? 'NEW RECORD' : 'RESULT');

    function row(label, value) {
      return '<div><span>' + label + '</span><b>' + value + '</b></div>';
    }

    el.resultBody.innerHTML =
      row('曲目', song ? esc(song.title) : '—') +
      row('谱面', diff ? esc(chartName(diff)) : '—') +
      row('分数', state.score) +
      row('准确率', acc.toFixed(2) + '%') +
      row('最大连击', state.maxCombo) +
      row('音符总数', total) +
      row('PERFECT', state.counts.perfect) +
      row('GREAT', state.counts.great) +
      row('GOOD', state.counts.good) +
      row('MISS', state.counts.miss) +
      (isFrozen()
        ? '<div class="wide"><span>评语</span><b>' + esc(frozenTauntText() + ' ' + TAUNTS[0]) + '</b></div>'
        : fullCombo ? '<div class="wide"><span>评价</span><b>FULL COMBO</b></div>' : '');

    el.result.classList.remove('hidden');
    updateBestLine();
  }

  // ---------- 判定 ----------
  function spawnHit(lane, kind) {
    const cx = view.x + lane * view.laneW + view.laneW / 2;
    state.effects.push({ lane, kind, age: 0 });
    const count = kind === 'perfect' ? 12 : kind === 'great' ? 8 : 5;
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
      const speed = 110 + Math.random() * 260;
      state.particles.push({
        x: cx + (Math.random() - 0.5) * view.laneW * 0.55,
        y: view.judgeY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0.3 + Math.random() * 0.25,
        age: 0,
        color: COLORS[lane]
      });
    }
  }

  function register(kind, note) {
    state.counts[kind]++;
    state.judged++;
    state.accPoints += POINTS[kind];

    if (kind === 'miss') {
      state.combo = 0;
      state.effects.push({ lane: note.lane, kind: kind, age: 0 });
    } else {
      state.combo++;
      if (state.combo > state.maxCombo) state.maxCombo = state.combo;
      engine.hit(kind);
      spawnHit(note.lane, kind);
    }

    state.score += Math.round(POINTS[kind] * (1 + Math.min(state.combo, 120) * 0.008));
    state.feedback = { kind, age: 0 };
  }

  function pressLane(lane, timeStamp) {
    if (state.mode !== 'play' || isFrozen()) return;
    state.flash[lane] = 1;

    // 用按键事件的时间戳反算「按下的那一刻」的谱面时间，
    // 不再用上一帧的 state.songTime，避免掉帧时判定偏差一整个帧。
    const precise = typeof engine.getTimeAt === 'function'
      ? engine.getTimeAt(timeStamp)
      : engine.getTime();
    const t = Math.max(0, precise - state.offset);
    let best = null;
    let bestDt = Infinity;

    for (let i = state.missIndex; i < state.notes.length; i++) {
      const n = state.notes[i];
      if (n.t > t + W_GOOD) break;
      if (n.judged || n.lane !== lane) continue;
      const d = Math.abs(n.t - t);
      if (d < bestDt) {
        bestDt = d;
        best = n;
      }
    }

    if (!best) return;
    best.judged = true;
    const kind = bestDt <= W_PERFECT ? 'perfect' : bestDt <= W_GREAT ? 'great' : 'good';
    register(kind, best);
  }

  // ---------- 每帧逻辑 ----------
  function updateHud() {
    const scoreStr = String(state.score).padStart(6, '0');
    if (scoreStr !== hudCache.score) {
      el.score.textContent = scoreStr;
      hudCache.score = scoreStr;
    }

    const acc = state.judged > 0 ? (state.accPoints / (state.judged * 300)) * 100 : (isFrozen() ? 0 : 100);
    const accStr = acc.toFixed(2) + '%';
    if (accStr !== hudCache.acc) {
      el.accuracy.textContent = accStr;
      hudCache.acc = accStr;
    }

    const prog = state.chart ? Math.max(0, Math.min(1, state.songTime / state.chart.duration)) : 0;
    if (Math.abs(prog - hudCache.progress) > 0.0008) {
      el.progress.style.width = (prog * 100).toFixed(2) + '%';
      hudCache.progress = prog;
    }
  }

  function update(dt) {
    state.songTime = Math.max(0, engine.getTime() - state.offset);

    // 静止彩蛋：音频照常播放，但自动演示、漏判、按键判定全部停用，统计保持全 0
    if (!isFrozen()) {
      // 自动演示：在漏判循环之前，把已到时间的音符自动判为 perfect
      if (state.mods.auto) {
        const now = state.songTime;
        for (let i = state.missIndex; i < state.notes.length; i++) {
          const n = state.notes[i];
          if (n.t > now + 0.012) break;
          if (n.judged) continue;
          n.judged = true;
          register('perfect', n);
          state.flash[n.lane] = 1;
        }
        // 长条身体在 n.judged 后仍会绘制；pressed 只影响发光，自动演示不模拟按住
      }

      while (state.missIndex < state.notes.length) {
        const n = state.notes[state.missIndex];
        if (n.t + W_MISS >= state.songTime) break;
        if (!n.judged) {
          n.judged = true;
          register('miss', n);
        }
        state.missIndex++;
      }
    }

    for (let i = 0; i < LANES; i++) state.flash[i] = Math.max(0, state.flash[i] - dt * 4.5);

    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        state.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 1000 * dt;
      p.vx *= 1 - 1.6 * dt;
    }

    for (let i = state.effects.length - 1; i >= 0; i--) {
      const e = state.effects[i];
      e.age += dt;
      if (e.age > 0.34) state.effects.splice(i, 1);
    }

    if (state.feedback) {
      state.feedback.age += dt;
      if (state.feedback.age > 0.55) state.feedback = null;
    }

    updateHud();

    if (state.chart && state.songTime > state.chart.duration + 1.2) finish();
  }

  // ---------- 绘制 ----------
  function drawBackground() {
    const w = view.w;
    const h = view.h;
    const x = view.x;
    const laneW = view.laneW;
    const fieldW = view.fieldW;
    const judgeY = view.judgeY;

    ctx.fillStyle = '#05060c';
    ctx.fillRect(0, 0, w, h);

    const fieldTop = view.fieldTop;
    const fieldBottom = view.fieldBottom;
    const field = ctx.createLinearGradient(0, fieldTop, 0, fieldBottom);
    field.addColorStop(0, 'rgba(12, 20, 38, 0.25)');
    field.addColorStop(1, 'rgba(22, 44, 78, 0.5)');
    ctx.fillStyle = field;
    ctx.fillRect(x, fieldTop, fieldW, fieldBottom - fieldTop);

    for (let i = 0; i < LANES; i++) {
      const lx = x + i * laneW;
      const tintTop = view.reverse ? judgeY : Math.max(fieldTop, judgeY - 300);
      const tint = ctx.createLinearGradient(0, tintTop, 0, view.reverse ? fieldBottom : judgeY);
      tint.addColorStop(0, hexA(COLORS[i], 0));
      tint.addColorStop(1, hexA(COLORS[i], 0.05 + state.flash[i] * 0.22));
      ctx.fillStyle = tint;
      ctx.fillRect(lx, fieldTop, laneW, fieldBottom - fieldTop);
    }

    ctx.strokeStyle = 'rgba(140, 200, 255, 0.1)';
    ctx.lineWidth = 1;
    for (let i = 1; i < LANES; i++) {
      const lx = Math.round(x + i * laneW) + 0.5;
      ctx.beginPath();
      ctx.moveTo(lx, fieldTop);
      ctx.lineTo(lx, fieldBottom);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(140, 200, 255, 0.22)';
    ctx.beginPath();
    ctx.moveTo(Math.round(x) + 0.5, fieldTop);
    ctx.lineTo(Math.round(x) + 0.5, fieldBottom);
    ctx.moveTo(Math.round(x + fieldW) + 0.5, fieldTop);
    ctx.lineTo(Math.round(x + fieldW) + 0.5, fieldBottom);
    ctx.stroke();

    // 判定线
    const line = ctx.createLinearGradient(x, 0, x + fieldW, 0);
    line.addColorStop(0, 'rgba(78, 230, 255, 0.1)');
    line.addColorStop(0.5, 'rgba(225, 248, 255, 0.7)');
    line.addColorStop(1, 'rgba(78, 230, 255, 0.1)');
    ctx.save();
    ctx.shadowColor = 'rgba(120, 220, 255, 0.55)';
    ctx.shadowBlur = 22;
    ctx.fillStyle = line;
    ctx.fillRect(x, judgeY - 1, fieldW, 2);
    ctx.restore();

    // 判定线背面的地板：倒流时翻到判定线上方
    if (view.reverse) {
      const floor = ctx.createLinearGradient(0, judgeY, 0, 0);
      floor.addColorStop(0, 'rgba(10, 18, 32, 0.85)');
      floor.addColorStop(1, 'rgba(4, 6, 12, 0.95)');
      ctx.fillStyle = floor;
      ctx.fillRect(x, 0, fieldW, judgeY - 2);
    } else {
      const floor = ctx.createLinearGradient(0, judgeY, 0, h);
      floor.addColorStop(0, 'rgba(10, 18, 32, 0.85)');
      floor.addColorStop(1, 'rgba(4, 6, 12, 0.95)');
      ctx.fillStyle = floor;
      ctx.fillRect(x, judgeY + 2, fieldW, h - judgeY);
    }
  }

  function drawBeatLines(t) {
    if (!state.chart) return;
    const beat = 60 / state.chart.bpm;

    // 静止彩蛋：节拍线按整首曲子的时间均匀铺开，不随时间移动
    if (view.frozen) {
      const dur = Math.max(0.001, state.chart.duration || 1);
      const span = Math.max(1, view.judgeY - view.fieldTop - 24);
      const step = Math.max(1, Math.ceil(dur / beat / 36));
      for (let b = 0; b * beat <= dur; b += step) {
        const y = view.fieldTop + (b * beat / dur) * span;
        if (y > view.judgeY - 2) continue;
        const isBar = b % 4 === 0;
        ctx.strokeStyle = isBar ? 'rgba(150, 205, 255, 0.15)' : 'rgba(150, 205, 255, 0.06)';
        ctx.lineWidth = isBar ? 1.5 : 1;
        ctx.beginPath();
        ctx.moveTo(view.x, y);
        ctx.lineTo(view.x + view.fieldW, y);
        ctx.stroke();
      }
      return;
    }

    const approach = Math.abs((view.reverse ? view.h - view.judgeY : view.judgeY) / view.pxPerSec) + 0.2;
    const first = Math.max(0, Math.floor((t - approach) / beat));
    const last = Math.ceil((t + 0.15) / beat);
    const minY = view.reverse ? view.judgeY : 0;
    const maxY = view.reverse ? view.h : view.judgeY - 1;

    for (let b = first; b <= last; b++) {
      const y = view.judgeY - (b * beat - t) * view.pxPerSec;
      if (y < minY || y > maxY) continue;
      const isBar = b % 4 === 0;
      ctx.strokeStyle = isBar ? 'rgba(150, 205, 255, 0.15)' : 'rgba(150, 205, 255, 0.06)';
      ctx.lineWidth = isBar ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(view.x, y);
      ctx.lineTo(view.x + view.fieldW, y);
      ctx.stroke();
    }
  }

  // 长条主体：从尾帽画到头部；头部过线后身体截断在判定线上，看起来是「被吃掉」
  function drawHoldBody(nx, nw, tailY, headY, col, active) {
    // 倒流时头在尾上方，身体从判定线往下长；正向逻辑保持不变
    const top = view.reverse ? Math.max(view.judgeY, headY) : tailY;
    const bottom = view.reverse ? Math.min(tailY, view.h) : Math.min(headY, view.judgeY);
    const h = bottom - top;
    if (h < 1) return;

    const bx = nx + 3;
    const bw = nw - 6;
    const r = Math.min(6, bw / 2);

    ctx.save();
    if (active) {
      ctx.shadowColor = hexA(col, 0.7);
      ctx.shadowBlur = 14;
    }

    // 越靠近头部越实，尾巴那头渐隐
    const g = ctx.createLinearGradient(0, top, 0, bottom);
    g.addColorStop(0, hexA(col, active ? 0.26 : 0.13));
    g.addColorStop(0.7, hexA(col, active ? 0.5 : 0.26));
    g.addColorStop(1, hexA(col, active ? 0.78 : 0.46));
    ctx.fillStyle = g;
    rr(bx, top, bw, h, r);
    ctx.fill();

    ctx.strokeStyle = hexA(col, active ? 0.85 : 0.5);
    ctx.lineWidth = 1.5;
    rr(bx, top, bw, h, r);
    ctx.stroke();

    // 中缝高光
    if (h > 8) {
      ctx.fillStyle = hexA(col, active ? 0.9 : 0.55);
      rr(bx + bw / 2 - 1.5, top + 3, 3, h - 6, 1.5);
      ctx.fill();
    }
    ctx.restore();

    // 尾帽
    if (tailY > -40) {
      const capH = 10;
      ctx.save();
      const cg = ctx.createLinearGradient(0, tailY - capH / 2, 0, tailY + capH / 2);
      cg.addColorStop(0, shade(col, 0.5));
      cg.addColorStop(1, shade(col, -0.35));
      ctx.fillStyle = cg;
      rr(nx, tailY - capH / 2, nw, capH, 4);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawNotes(t) {
    const laneW = view.laneW;
    const judgeY = view.judgeY;
    const pxPerSec = view.pxPerSec;
    const nh = Math.max(14, Math.min(24, laneW * 0.2));
    const constFlow = !!state.mods.constFlow;
    const map = state.svMap;
    const travelNow = svTravel(t, map, constFlow);

    for (let i = 0; i < state.notes.length; i++) {
      const n = state.notes[i];
      const hold = n.hold || 0;
      const isHold = hold > 0.02;

      // 单点音符判定完就不用画了；长条要一直画到尾巴越过判定线
      if (n.judged && !isHold) continue;

      let headY, tailY;
      if (view.frozen) {
        // 静止彩蛋：音符按各自的时间点固定铺在轨道里，永不移动
        const dur = Math.max(0.001, state.chart ? state.chart.duration : 1);
        const span = Math.max(1, judgeY - view.fieldTop - 24);
        headY = view.fieldTop + Math.min(1, n.t / dur) * span;
        tailY = isHold ? view.fieldTop + Math.min(1, (n.t + hold) / dur) * span : headY;
      } else {
        const travelNote = svTravel(n.t, map, constFlow);
        const travelTail = isHold ? svTravel(n.t + hold, map, constFlow) : travelNote;
        headY = judgeY - (travelNote - travelNow) * pxPerSec;
        tailY = judgeY - (travelTail - travelNow) * pxPerSec;
      }

      // 整根都在视野外才跳过：长条的头可能已经出屏，但身体还在
      if (view.reverse) {
        if (headY < -80 || headY > view.h + 80) continue;
      } else if (headY < -80 || tailY > judgeY + 60) continue;

      const nx = view.x + n.lane * laneW + 7;
      const nw = laneW - 14;
      const col = COLORS[n.lane];
      const holding = isHold && n.judged && state.pressed[n.lane] && t >= n.t && t < n.t + hold;

      if (isHold) drawHoldBody(nx, nw, tailY, headY, col, holding);

      // 头部已经判定过就只剩身体（长条按下后头会消失，符合直觉）
      const past = view.reverse ? headY < judgeY - nh : headY > judgeY + nh;
      if (n.judged || past) continue;

      const near = Math.abs(headY - judgeY) < 130;

      ctx.save();
      if (near) {
        ctx.shadowColor = hexA(col, 0.8);
        ctx.shadowBlur = 16;
      }
      const grad = ctx.createLinearGradient(0, headY - nh / 2, 0, headY + nh / 2);
      grad.addColorStop(0, shade(col, 0.55));
      grad.addColorStop(0.45, col);
      grad.addColorStop(1, shade(col, -0.45));
      ctx.fillStyle = grad;
      rr(nx, headY - nh / 2, nw, nh, 6);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
      rr(nx + 6, headY - nh / 2 + 3, nw - 12, 2.5, 1.5);
      ctx.fill();
    }
  }

  // 谱面上隐 / 下隐：在音符之上、按键框之下画挡板。
  // 上隐：顶端 → 中间；下隐：判定线 → 中间。参数 0~1 表示覆盖到中线的一半比例。
  function drawHiddenCovers() {
    const x = view.x - 2;
    const w = view.fieldW + 4;
    const half = view.judgeY / 2;
    const upper = state.mods.hiddenUpper ? Math.max(0, Math.min(1, state.modParams.hiddenUpper)) : 0;
    const lower = state.mods.hiddenLower ? Math.max(0, Math.min(1, state.modParams.hiddenLower)) : 0;

    if (upper > 0) {
      const h = half * upper;
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, 'rgba(4, 6, 12, 0.99)');
      g.addColorStop(0.82, 'rgba(4, 6, 12, 0.96)');
      g.addColorStop(1, 'rgba(4, 6, 12, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, w, h);
    }

    if (lower > 0) {
      // 倒流时音符从底部来，下隐改为从屏幕底部往上盖
      const reach = view.reverse ? (view.h - view.judgeY) / 2 : view.judgeY / 2;
      const hh = reach * lower;
      const top = view.reverse ? view.h - hh : view.judgeY - hh;
      const g = ctx.createLinearGradient(0, top, 0, view.reverse ? view.h : view.judgeY);
      g.addColorStop(0, 'rgba(4, 6, 12, 0)');
      g.addColorStop(0.18, 'rgba(4, 6, 12, 0.96)');
      g.addColorStop(1, 'rgba(4, 6, 12, 0.99)');
      ctx.fillStyle = g;
      ctx.fillRect(x, top, w, hh);
    }
  }

  // 渐隐：让音符从暗处浮现；倒流时改在底部
  function drawTopFade() {
    const from = view.reverse ? view.h : 0;
    const to = view.reverse ? view.h - 120 : 120;
    const g = ctx.createLinearGradient(0, from, 0, to);
    g.addColorStop(0, 'rgba(4, 6, 12, 0.98)');
    g.addColorStop(0.5, 'rgba(4, 6, 12, 0.6)');
    g.addColorStop(1, 'rgba(4, 6, 12, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(view.x - 2, view.reverse ? view.h - 120 : 0, view.fieldW + 4, 120);
  }

  // ---------- 主界面音频可视化白色频谱条 ----------
  // 开关与位置存 localStorage；画布铺满选歌界面，由 drawMenuViz 按位置在对应边绘制。
  // 数据来自试听音轨的 AnalyserNode，游玩/设置界面不绘制。
  const VIZ_STORE = 'sv.viz';
  let vizSettings = { enabled: true, position: 'left' };
  let vizSpec = null;
  let vizCtx = null;
  let vizW = 0;
  let vizH = 0;

  function readVizSettings() {
    try {
      const raw = JSON.parse(localStorage.getItem(VIZ_STORE) || 'null');
      if (raw && typeof raw === 'object') {
        vizSettings.enabled = raw.enabled !== false;
        if (['left', 'right', 'top', 'bottom'].indexOf(raw.position) >= 0) vizSettings.position = raw.position;
      }
    } catch (e) { /* 用默认值 */ }
  }

  function applyVizSettings(save) {
    if (el.optVizEnabled) el.optVizEnabled.checked = vizSettings.enabled;
    if (el.optVizPosition) el.optVizPosition.value = vizSettings.position;
    if (el.vizCanvas) el.vizCanvas.classList.toggle('hidden', !vizSettings.enabled);
    clearMenuViz();
    if (save) {
      try { localStorage.setItem(VIZ_STORE, JSON.stringify(vizSettings)); } catch (e) { /* 忽略 */ }
    }
  }

  function resizeViz() {
    const c = el.vizCanvas;
    if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = c.clientWidth || window.innerWidth;
    const h = c.clientHeight || window.innerHeight;
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (c.width !== pw) c.width = pw;
    if (c.height !== ph) c.height = ph;
    vizCtx = c.getContext ? c.getContext('2d') : null;
    if (vizCtx && vizCtx.setTransform) vizCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    vizW = w;
    vizH = h;
  }

  function clearMenuViz() {
    if (vizCtx) vizCtx.clearRect(0, 0, vizW, vizH);
  }

  function drawMenuViz() {
    if (!vizCtx || !vizW || !vizH || !vizSettings.enabled) return;
    clearMenuViz();

    const spec = previewSpectrum(vizSpec);
    vizSpec = spec;
    if (!spec || !spec.length) return;

    // 粗而疏：4px 厚、8px 步进（条数约为旧的 1/4，每条更醒目），参考图那种大起伏。
    // 只用低中频段、相邻 bin 线性插值、本帧峰值归一化，再叠确定性抖动避免右端平齐。
    const step = 8;
    const thick = 4;
    const corner = 16;
    const n = spec.length;
    const pos = vizSettings.position;
    const vertical = pos === 'left' || pos === 'right';
    const spanPx = vertical ? vizH : vizW;                      // 沿边框可排布的长度
    const maxLen = Math.max(1, Math.floor((vertical ? vizW : vizH) * 0.32)); // 条的最大长度
    const count = Math.max(1, Math.floor((spanPx - corner * 2) / step));

    // 只用低中频段（前 55%）：高频能量太低会让顶部一片空白
    const band = Math.max(1, Math.floor(n * 0.55));
    let peak = 24;
    for (let k = 0; k < band; k++) if (spec[k] > peak) peak = spec[k];

    for (let i = 0; i < count; i++) {
      const along = corner + i * step;                          // 距角落起点、沿边框的距离
      const frac = count > 1 ? i / (count - 1) : 0;
      // 线性插值：相邻条不再取同一个 bin
      const p = frac * (band - 1);
      const b0 = Math.floor(p);
      const b1 = Math.min(band - 1, b0 + 1);
      const t = p - b0;
      const val = spec[b0] * (1 - t) + spec[b1] * t;
      // 指数 1.9 拉开峰谷：接近峰值的条很长，弱频段贴近 0，起伏更明显
      const v = Math.pow(val / peak, 1.9);
      // 确定性抖动（黄金比散列）：打破低频饱和造成的平齐
      const jitter = 0.78 + 0.44 * ((i * 0.61803398875) % 1);
      const len = Math.max(1, Math.round(v * maxLen * jitter));
      vizCtx.fillStyle = v > 0.02 ? 'rgba(255, 255, 255, 0.92)' : 'rgba(255, 255, 255, 0.28)';
      if (pos === 'left') vizCtx.fillRect(0, vizH - along - thick, len, thick);
      else if (pos === 'right') vizCtx.fillRect(vizW - len, vizH - along - thick, len, thick);
      else if (pos === 'top') vizCtx.fillRect(along, 0, thick, len);
      else vizCtx.fillRect(along, vizH - len, thick, len);
    }
  }

  function drawReceptors() {
    const laneW = view.laneW;
    const nh = 34;
    const cy = view.judgeY - nh / 2;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 14px "Segoe UI", "Microsoft YaHei", sans-serif';

    for (let i = 0; i < LANES; i++) {
      const cx = view.x + i * laneW + 6;
      const cw = laneW - 12;
      const a = state.flash[i];

      ctx.save();
      ctx.shadowColor = COLORS[i];
      ctx.shadowBlur = 10 + a * 26;
      ctx.fillStyle = 'rgba(8, 13, 24, 0.9)';
      rr(cx, cy, cw, nh, 9);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = hexA(COLORS[i], 0.4 + a * 0.6);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = hexA(COLORS[i], 0.55 + a * 0.45);
      ctx.fillText(LANE_KEYS[i], view.x + i * laneW + laneW / 2, view.judgeY);
    }
  }

  function drawParticles() {
    for (let i = 0; i < state.particles.length; i++) {
      const p = state.particles[i];
      const alpha = Math.max(0, 1 - p.age / p.life);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawEffects() {
    for (let i = 0; i < state.effects.length; i++) {
      const e = state.effects[i];
      const p = e.age / 0.34;
      const cx = view.x + e.lane * view.laneW + view.laneW / 2;
      const col = e.kind === 'miss' ? '#ff5e70' : COLORS[e.lane];

      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p) * 0.9;
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.shadowColor = col;
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.arc(cx, view.judgeY, view.laneW * (0.18 + p * 0.62), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawTexts() {
    const cx = view.w / 2;

    if (state.combo >= 2) {
      const size = Math.min(78, 34 + Math.log2(state.combo + 1) * 9);
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.shadowColor = 'rgba(78, 230, 255, 0.55)';
      ctx.shadowBlur = 22;
      ctx.font = '800 ' + size + 'px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.fillText(String(state.combo), cx, view.judgeY * 0.44);
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(142, 162, 192, 0.75)';
      ctx.font = '600 11px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.fillText('COMBO', cx, view.judgeY * 0.44 + size * 0.75);
      ctx.restore();
    }

    if (state.feedback) {
      const f = state.feedback;
      const p = Math.min(1, f.age / 0.55);
      const alpha = 1 - p * p;
      const color = FEEDBACK_COLORS[f.kind];
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 18;
      ctx.font = '800 26px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.fillText(FEEDBACK_LABELS[f.kind], cx, view.judgeY - 92 - p * 16);
      ctx.restore();
    }
  }

  // 静止彩蛋：屏幕中央轮播调侃文案
  function drawFrozenTaunt() {
    if (!isFrozen() || !state.chart) return;
    const lines = [frozenTauntText(), TAUNTS[Math.floor(state.songTime / 3) % TAUNTS.length]];
    const cx = view.w / 2;
    const cy = view.h / 2;
    const boxW = Math.min(560, view.w - 40);
    const boxH = 104;

    ctx.save();
    ctx.fillStyle = 'rgba(4, 8, 18, 0.78)';
    ctx.strokeStyle = 'rgba(140, 200, 255, 0.32)';
    ctx.lineWidth = 1;
    rr(cx - boxW / 2, cy - boxH / 2, boxW, boxH, 14);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(235, 244, 255, 0.96)';
    ctx.font = '700 21px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.fillText(lines[0], cx, cy - 20);
    ctx.fillStyle = 'rgba(150, 200, 255, 0.86)';
    ctx.font = '500 15px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.fillText(lines[1], cx, cy + 17);
    ctx.restore();
  }

  function render() {
    ctx.clearRect(0, 0, view.w, view.h);
    drawBackground();
    if (state.mode === 'play' || state.mode === 'pause' || state.mode === 'result') {
      drawBeatLines(state.songTime);
      drawNotes(state.songTime);
      drawHiddenCovers();
      drawTopFade();
      drawReceptors();
      drawParticles();
      drawEffects();
      drawTexts();
      drawFrozenTaunt();
    }
  }

  // ---------- 主循环 ----------
  let lastFrame = 0;

  function frame(ts) {
    requestAnimationFrame(frame);
    if (!lastFrame) lastFrame = ts;
    const dt = Math.min((ts - lastFrame) / 1000, 0.05);
    lastFrame = ts;

    if (state.mode === 'play') update(dt);
    render();
    // 音量条只在选歌页显示，进游戏/设置就清干净
    if (state.mode === 'menu' && state.view === 'play') drawMenuViz();
    else clearMenuViz();
  }

  // ---------- 输入 ----------
  window.addEventListener('keydown', (e) => {
    // F11：WebView2 会先截走，网页侧捕获后交给宿主切全屏
    if (e.code === 'F11') {
      e.preventDefault();
      if (e.repeat) return;
      if (window.chrome && window.chrome.webview && window.chrome.webview.postMessage) {
        window.chrome.webview.postMessage({ type: 'toggleFullscreen' });
      } else if (document.documentElement.requestFullscreen) {
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen();
      }
      return;
    }

    // 开局只走「左键双击谱面行」，不再用键盘快捷键进入谱面

    // 长按 ` / ~ 1 秒立即重开，不需要松手；提前松手则取消
    if (e.code === 'Backquote') {
      e.preventDefault();
      if (e.repeat) return;
      restartHoldAt = performance.now();
      clearTimeout(restartHoldTimer);
      restartHoldTimer = setTimeout(() => {
        restartHoldTimer = 0;
        if (!restartHoldAt) return;
        restartHoldAt = 0;
        if (state.mode === 'play' || state.mode === 'pause' || state.mode === 'result') {
          startGame();
        }
      }, 1000);
      return;
    }

    if (state.mode === 'menu' && state.view === 'play') {
      if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
        e.preventDefault();
        moveSelection(e.code === 'ArrowDown' ? 1 : -1);
        return;
      }
      // F1~F4 快捷打开已取消
    }

    if (e.code === 'Escape') {
      // 浮层优先：确认框 → 收藏弹窗 → 收藏夹菜单 → 模式弹窗，再轮到游戏本身
      if (confirmOpen()) { closeConfirm(false); return; }
      if (favPickerOpen()) { closeFavPicker(); return; }
      if (favMenuOpen()) { closeFavMenu(); return; }
      if (modeOpen()) { closeModeModal(); return; }

      if (state.mode === 'menu') {
        if (beatmapOpen()) {
          closeBeatmap();
        } else if (state.view !== 'play') {
          setView('play');
        }
      } else if (state.mode === 'play') {
        pauseGame();
      } else if (state.mode === 'pause') {
        resumeGame();
      }
      return;
    }

    // R 键立即重开已改为长按 ` / ~ 1 秒（见上方 keydown/keyup）

    const lane = KEY_MAP[e.code];
    if (lane !== undefined) {
      e.preventDefault();
      if (e.repeat) return;
      if (state.mode === 'play' && !state.pressed[lane]) pressLane(lane, e.timeStamp);
      state.pressed[lane] = true;
    }
  });

  window.addEventListener('keyup', (e) => {
    const lane = KEY_MAP[e.code];
    if (lane !== undefined) state.pressed[lane] = false;
    if (e.code === 'Backquote') {
      clearTimeout(restartHoldTimer);
      restartHoldTimer = 0;
      restartHoldAt = 0;
    }
  });

  window.addEventListener('blur', () => {
    clearTimeout(restartHoldTimer);
    restartHoldTimer = 0;
    restartHoldAt = 0;
    state.pressed = [false, false, false, false];
    pauseGame();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseGame();
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (state.mode !== 'play') return;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const lane = Math.floor((px - view.x) / view.laneW);
    if (lane < 0 || lane >= LANES) return;
    e.preventDefault();
    pressLane(lane, e.timeStamp);
  });

  el.btnModePanel.addEventListener('click', openModeModal);
  el.btnMods.addEventListener('click', () => setView('settings'));
  el.btnResume.addEventListener('click', resumeGame);
  el.btnRestart.addEventListener('click', startGame);
  el.btnQuit.addEventListener('click', quitToMenu);
  el.btnRetry.addEventListener('click', startGame);
  el.btnMenu.addEventListener('click', quitToMenu);

  // ---------- 选歌页交互 ----------
  el.btnBackSettings.addEventListener('click', () => setView('play'));
  // 关于已并入设置页，btnBackAbout 不再存在

  // ---------- 三个按钮：导入 / 分组 / 搜索 ----------
  const GROUP_MODES = [
    { id: 'createdAsc', label: '旧→新' },
    { id: 'createdDesc', label: '新→旧' },
    { id: 'title', label: '曲名' },
    { id: 'density', label: '密度' },
    { id: 'bpm', label: 'BPM' },
    { id: 'artist', label: '艺术家' }
  ];

  el.btnGroup.addEventListener('click', () => {
    const i = GROUP_MODES.findIndex((m) => m.id === state.groupMode);
    const next = GROUP_MODES[(i + 1) % GROUP_MODES.length];
    state.groupMode = next.id;
    el.groupLabel.textContent = next.label;
    el.btnGroup.classList.toggle('active', state.groupMode !== 'createdAsc');
    renderCharts();
  });

  // 收藏夹：左键循环切换（全部 → 各收藏夹 → 全部），右键新建并命名
  // 收藏夹按钮：左键展开收藏夹列表（列表里可切换 / 删除 / 新建）
  if (el.btnFav) {
    el.btnFav.addEventListener('click', (ev) => {
      ev.stopPropagation();
      toggleFavMenu();
    });

    // 右键不再新建，避免和左键菜单重复
    el.btnFav.addEventListener('contextmenu', (ev) => ev.preventDefault());
  }

  if (el.favMenuList) {
    el.favMenuList.addEventListener('click', (ev) => {
      const del = ev.target.closest('[data-del]');
      if (del) {
        ev.stopPropagation();
        deleteFav(del.dataset.del);
        return;
      }
      const pick = ev.target.closest('[data-pick]');
      if (pick) {
        ev.stopPropagation();
        selectFav(pick.dataset.pick);
      }
    });
  }

  if (el.btnFavNew) {
    el.btnFavNew.addEventListener('click', (ev) => {
      ev.stopPropagation();
      createFavFrom(el.favNewInput, true, () => {
        renderFavMenu();
        renderCharts();
        if (el.favNewInput) el.favNewInput.focus();
      });
    });
  }

  if (el.favNewInput) {
    el.favNewInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        ev.stopPropagation();
        el.btnFavNew.click();
      } else if (ev.key === 'Escape') {
        ev.stopPropagation();
        closeFavMenu();
      }
    });
    el.favNewInput.addEventListener('click', (ev) => ev.stopPropagation());
  }

  // 点菜单以外的地方收起
  document.addEventListener('click', (ev) => {
    if (!favMenuOpen()) return;
    if (ev.target.closest && ev.target.closest('#favMenu, #btnFav')) return;
    closeFavMenu();
  });

  // ---------- 收藏弹窗事件 ----------
  if (el.favPickerList) {
    el.favPickerList.addEventListener('click', (ev) => {
      const pick = ev.target.closest('[data-pick]');
      if (pick) pickFav(pick.dataset.pick);
    });
  }

  if (el.btnFavPickerNew) {
    el.btnFavPickerNew.addEventListener('click', () => {
      createFavFrom(el.favPickerNewInput, false, (fav) => {
        // 批量模式下输入新名字直接回车＝建夹并把整首曲目收进去
        if (favPickerMode === 'batch') {
          pickFav(fav.id);
          return;
        }
        renderFavPicker();
        if (el.favPickerNewInput) el.favPickerNewInput.focus();
      });
    });
  }

  if (el.favPickerNewInput) {
    el.favPickerNewInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        el.btnFavPickerNew.click();
      } else if (ev.key === 'Escape') {
        ev.stopPropagation();
        closeFavPicker();
      }
    });
  }

  if (el.btnFavPickerClose) {
    el.btnFavPickerClose.addEventListener('click', closeFavPicker);
  }

  // ---------- 确认框事件 ----------
  if (el.btnConfirmOk) {
    el.btnConfirmOk.addEventListener('click', () => closeConfirm(true));
  }
  if (el.btnConfirmCancel) {
    el.btnConfirmCancel.addEventListener('click', () => closeConfirm(false));
  }
  if (el.confirmDialog) {
    el.confirmDialog.addEventListener('click', (ev) => {
      if (ev.target === el.confirmDialog) closeConfirm(false);
    });
  }

  if (el.favPicker) {
    // 点遮罩关闭；点卡片内部不关
    el.favPicker.addEventListener('click', (ev) => {
      if (ev.target === el.favPicker) closeFavPicker();
    });
  }

  el.btnSearch.addEventListener('click', () => {
    el.searchBox.classList.remove('hidden');
    el.btnSearch.classList.add('active');
    el.optSearch.focus();
  });

  function closeSearch() {
    el.searchBox.classList.add('hidden');
    el.btnSearch.classList.remove('active');
    if (state.search) {
      el.optSearch.value = '';
      state.search = '';
      renderCharts();
    }
  }

  el.btnSearchClose.addEventListener('click', closeSearch);

  el.optSearch.addEventListener('input', () => {
    state.search = el.optSearch.value;
    renderCharts();
  });

  el.optSearch.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      closeSearch();
    }
  });

  // 导入 .mcz / .osz：浏览器侧读文件，交给 WebView2 宿主解包写进曲库（osu 谱面由 osu.js 直接解析）
  let toastTimer = 0;
  function showToast(message, ms) {
    if (!el.toast) return;
    el.toast.textContent = message;
    el.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.add('hidden'), ms || 3600);
  }

  el.btnImport.addEventListener('click', () => {
    if (el.importFile) el.importFile.click();
  });

  function bytesToBase64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }

  function sendPackToHost(type, name, bytes) {
    window.chrome.webview.postMessage({
      type,
      name,
      data: bytesToBase64(bytes)
    });
  }

  async function importPacks(files) {
    const list = Array.prototype.slice.call(files || []);
    if (!list.length) return;
    if (!window.chrome || !window.chrome.webview) {
      showToast('导入 .mcz / .osz 请在桌面版中进行；网页预览可把文件直接放进 musics 目录。');
      return;
    }

    const names = [];
    for (const file of list) {
      try {
        const isOsz = /\.osz$/i.test(file.name);
        const isMcz = /\.mcz$/i.test(file.name);
        if (!isOsz && !isMcz) throw new Error('不支持的格式：' + file.name);
        const bytes = new Uint8Array(await file.arrayBuffer());
        sendPackToHost(isOsz ? 'importOsz' : 'importMcz', file.name, bytes);
        names.push(file.name);
      } catch (err) {
        showToast('导入失败：' + file.name + ' — ' + (err && err.message ? err.message : String(err)), 5000);
      }
    }
    if (names.length) showToast('正在导入 ' + names.length + ' 个谱面包…', 2600);
  }

  el.importFile.addEventListener('change', () => {
    const files = Array.prototype.slice.call(el.importFile.files || []);
    el.importFile.value = '';
    importPacks(files);
  });

  // 把文件从资源管理器直接拖到游戏窗口里导入
  let dragDepth = 0;
  function dragHasFiles(e) {
    const types = e.dataTransfer && e.dataTransfer.types;
    return types && Array.prototype.indexOf.call(types, 'Files') >= 0;
  }
  function setDropOverlay(show) {
    if (el.dropOverlay) el.dropOverlay.classList.toggle('hidden', !show);
  }

  window.addEventListener('dragenter', (e) => {
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    dragDepth++;
    setDropOverlay(true);
  });
  window.addEventListener('dragover', (e) => {
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    setDropOverlay(true);
  });
  window.addEventListener('dragleave', (e) => {
    if (!dragHasFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) setDropOverlay(false);
  });
  window.addEventListener('drop', (e) => {
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    setDropOverlay(false);
    const files = Array.prototype.slice.call((e.dataTransfer && e.dataTransfer.files) || []);
    const packs = files.filter((f) => /\.(mcz|osz)$/i.test(f.name));
    if (!packs.length && files.length) {
      showToast('只支持 .mcz / .osz 谱面包', 3000);
      return;
    }
    importPacks(packs);
  });

  if (window.chrome && window.chrome.webview) {
    window.chrome.webview.addEventListener('message', async (e) => {
      const msg = e.data;
      if (!msg) return;

      if (msg.type === 'wasteInfo') {
        setWasteInfo(msg.count || 0, msg.bytes || 0);
        return;
      }
      if (msg.type === 'cleanWasteDone') {
        setWasteInfo(0, 0);
        // 清理后重新检测一次，列表可能变了
        if (junkScanDone) queryJunk();
        showToast(msg.message || '清理完成', 3000);
        return;
      }
      if (msg.type === 'junkScanDone') {
        renderJunkList(msg.items || []);
        return;
      }
      if (msg.type === 'junkMoveDone') {
        renderJunkList([]);
        queryWaste();
        showToast(msg.message || '移动完成', 3000);
        return;
      }
      if (msg.type === 'hitSoundList') {
        handleHitSoundList(msg);
        return;
      }

      if (msg.type !== 'importDone') return;
      if (msg.ok) {
        try {
          songs = await library.loadLibrary();
        } catch (err) {
          songs = [];
        }
        renderCharts();
        updateSongInfo();
        showToast(msg.message || '导入成功，谱面已加入曲库。');
      } else {
        showToast('导入失败：' + (msg.message || '未知错误'));
      }
    });
  }

  // 滚轮控制曲目沿弧形轨道滑动：自由位移 + 越界阻尼 + 松手回弹
  if (el.chartList) {
    el.chartList.addEventListener('wheel', (e) => {
      // 详情浮窗打开时也要能滑列表：选中谱面不该锁住滚动
      if (state.mode !== 'menu' || state.view !== 'play') return;
      e.preventDefault();
      const mul = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? arc.viewH : 1;
      arcWheel(e.deltaY * mul);
    }, { passive: false });

    window.addEventListener('beforeunload', arcSave);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) arcSave();
    });
  }

  if (el.densityGraph) {
    el.densityGraph.addEventListener('mousemove', (e) => {
      const rect = el.densityGraph.getBoundingClientRect();
      densityHoverX = e.clientX - rect.left;
      drawDensity();
    });
    el.densityGraph.addEventListener('mouseleave', () => {
      densityHoverX = null;
      if (el.densityTip) el.densityTip.classList.add('hidden');
      drawDensity();
    });
  }

  // 点空白处取消选中：只把「非交互元素」当作空白，列表行间空隙也算。
  // 反馈是列表高亮消失 + 详情浮窗关闭；当前预览的曲目不变，所以按空格仍能开始。
  function clearChartSelection() {
    const selected = el.chartList.querySelectorAll('.track-card.selected');
    if (!selected.length && !beatmapOpen()) return;
    // 光删 class 不够：下次 renderCharts 会按 state.songId 又把高亮加回来
    state.noSelection = true;
    Array.prototype.forEach.call(selected, (card) => card.classList.remove('selected'));
    if (beatmapOpen()) closeBeatmap();
  }

  el.viewPlay.addEventListener('click', (e) => {
    if (state.mode !== 'menu' || state.view !== 'play') return;
    // 这些区域各有自己的点击语义，不能当成空白
    if (e.target.closest &&
        e.target.closest('.track-card, .track-folder, .beatmap-modal, .side-rail, .select-top, button, input, select, label')) {
      return;
    }
    clearChartSelection();
  });

  // 左栏 Options 按钮已移除，谱面详情浮窗只由点谱面行打开
  el.btnModalClose.addEventListener('click', closeBeatmap);
  initPanelDrag();

  // 星形按钮：左键打开「收藏到收藏夹」，右键打开「从收藏夹移除」
  el.btnModalFav.addEventListener('click', () => openFavPicker('add'));

  el.btnModalFav.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    openFavPicker('remove');
  });

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => setView(btn.dataset.view));
  });

  window.addEventListener('resize', resize);
  window.addEventListener('resize', () => {
    if (beatmapOpen()) drawDensity();
  });

  // 防止方向键/空格滚动页面
  window.addEventListener(
    'keydown',
    (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(e.code) >= 0) {
        e.preventDefault();
      }
    },
    { passive: false }
  );

  // ---------- 启动 ----------
  async function boot() {
    resize();
    readVizSettings();
    applyVizSettings(false);
    if (el.optVizEnabled) {
      el.optVizEnabled.addEventListener('change', () => {
        vizSettings.enabled = !!el.optVizEnabled.checked;
        applyVizSettings(true);
      });
    }
    if (el.optVizPosition) {
      el.optVizPosition.addEventListener('change', () => {
        vizSettings.position = el.optVizPosition.value;
        applyVizSettings(true);
      });
    }
    setView('play');
    requestHitSounds();
    requestAnimationFrame(frame);

    try {
      songs = await library.loadLibrary();
    } catch (e) {
      console.error('曲库加载失败', e);
      songs = [];
    }

    if (songs.length) {
      state.songId = songs[0].id;
      state.difficulty = songs[0].charts[0].id;
    }

    renderCharts();
    updateSongInfo();
    // 启动后自动试听默认选中的谱面（从它的 preview 时间开始）
    playSongPreview(currentSong(), currentDiff(), false);

    // 浮窗不自动打开，点谱面行才出现；只把上次拖到的位置取回来
    panelRestore();
    syncFavLabel();
  }

  boot();
})();


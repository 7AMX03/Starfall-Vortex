/* Starfall Vortex — 曲库
 *
 * 目录约定（对齐 osu! 的 Songs 目录）：
 *
 *   musics/
 *     └── 狐火ノ宮/                     ← 单曲目录，以曲名命名
 *           ├── 1720881897.mc          ← Malody 谱面
 *           ├── 1722642935.mc          ← 另一难度
 *           ├── 1720881897.ogg         ← 音轨
 *           └── 狐火ノ宮_xxx.jpg       ← 封面
 *
 * 曲库清单放在 musics/_meta/ 里（_ 开头会被宿主扫描跳过）：
 *   _meta/library.json       曲库列表，浏览器模式兜底
 *   _meta/<曲名>.json        单曲覆盖项（音轨 / 封面 / 谱面顺序）
 * 旧位置 musics/index.json 与 <曲名>/index.json 仍可读取，作为兼容兜底。
 */
(function (global) {
  'use strict';

  const ROOT = 'musics/';

  let blobUrls = [];

  function relUrl(path) {
    return ROOT + path.split('/').map(encodeURIComponent).join('/');
  }

  function revokeAll() {
    blobUrls.forEach((u) => URL.revokeObjectURL(u));
    blobUrls = [];
  }

  // 把内存里的字节封成可用的 blob 链接，便于 <audio> / <img> 直接吃
  function toBlobUrl(data, mime) {
    const url = URL.createObjectURL(new Blob([data], { type: mime }));
    blobUrls.push(url);
    return url;
  }

  function isMcz(name) {
    return /\.mcz$/i.test(name);
  }

  function isChart(name) {
    return /\.(mc|osu)$/i.test(name);
  }

  function isAudio(name) {
    return /\.(ogg|mp3|wav|m4a|flac)$/i.test(name);
  }

  function isImage(name) {
    return /\.(jpg|jpeg|png|gif|bmp|webp)$/i.test(name);
  }

  // osu 谱面目录里的 hit sample：Normal-Hitnormal.wav / Soft-Hitclap.wav 之类。
  // 它们也是 .wav，不能拿来当歌曲音轨。
  function isHitSample(name) {
    return /(^|[-_])(hitnormal|hitclap|hitfinish|hitwhistle)\.(wav|ogg|mp3|m4a|flac)$/i.test(name);
  }

  function findFile(files, name) {
    if (!name) return '';
    const lower = String(name).toLowerCase();
    return files.find((f) => f.toLowerCase() === lower) || '';
  }

  // 谱面自带的默认击打音：优先按 SampleSet 找，其次 Normal，最后任意 hitnormal
  function findHitSampleFile(files, sampleSet) {
    const set = String(sampleSet || '').toLowerCase();
    const wanted = [];
    if (set && set !== 'none') wanted.push(set + '-hitnormal.wav');
    wanted.push('normal-hitnormal.wav', 'hitnormal.wav');
    for (const name of wanted) {
      const found = findFile(files, name);
      if (found) return found;
    }
    return files.find((f) => /(^|[-_])hitnormal\.(wav|ogg|mp3|m4a|flac)$/i.test(f)) || '';
  }

  async function fetchBytes(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error('读取失败：' + url + ' (' + res.status + ')');
    return res.arrayBuffer();
  }

  async function fetchText(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error('读取失败：' + url + ' (' + res.status + ')');
    return res.text();
  }

  // 按顺序尝试多个地址，返回第一个成功的文本；全失败才抛最后一个错误。
  async function fetchTextFirst(urls) {
    let lastErr = null;
    for (const url of urls) {
      try {
        return (await fetchText(url)).replace(/^\uFEFF/, '');
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error('没有可读取的清单文件');
  }

  // ---------- 单曲目录 ----------
  // 一个单曲目录 = 一首歌 + 它底下的所有难度
  //
  // 单曲清单现在是**可选**的：只用来覆盖标题 / 指定音轨封面 / 调整谱面顺序。
  // 新位置在 musics/_meta/<曲名>.json；旧位置 <曲名>/index.json 仍然兼容。
  // 文件列表优先用宿主生成的 musics/_auto.json，所以把文件丢进目录就能被认出来。
  async function loadFolder(folderName, knownFiles) {
    const metaUrls = [
      ROOT + '_meta/' + encodeURIComponent(folderName) + '.json',
      ROOT + encodeURIComponent(folderName) + '/index.json'
    ];
    let manifest = {};

    try {
      const parsed = JSON.parse(await fetchTextFirst(metaUrls));
      if (parsed && typeof parsed === 'object') manifest = parsed;
    } catch (e) {
      // 没有单曲清单不算错，靠 _auto.json 的文件列表继续
      if (!knownFiles || !knownFiles.length) {
        console.warn('跳过 ' + folderName + '：既没有单曲清单，也拿不到文件列表');
        return null;
      }
    }

    // 两边的文件列表取并集，谁都不漏
    const files = [];
    const addFile = (f) => {
      if (f && typeof f === 'string' && files.indexOf(f) < 0) files.push(f);
    };
    (manifest.files || []).forEach(addFile);
    (knownFiles || []).forEach(addFile);

    const title = manifest.title || folderName;
    const artist = manifest.artist || '未知艺术家';
    const song = {
      id: folderName,
      title,
      artist,
      folder: folderName,
      audioUrl: '',
      coverUrl: '',
      charts: [],
      bpm: manifest.bpm || 0,
      length: manifest.length || 0,
      source: manifest.source || ''
    };

    // 封面
    const coverName = manifest.cover || files.find(isImage);
    if (coverName) {
      song.coverUrl = ROOT + encodeURIComponent(folderName) + '/' + encodeURIComponent(coverName);
    }

    // 谱面：单曲清单里列出的优先，目录里其余 .mc / .osu 也一并加载
    const chartFiles = (manifest.charts || []).slice();
    files.filter(isChart).forEach((f) => {
      if (chartFiles.indexOf(f) < 0) chartFiles.push(f);
    });

    for (let i = 0; i < chartFiles.length; i++) {
      const name = chartFiles[i];
      const url = ROOT + encodeURIComponent(folderName) + '/' + encodeURIComponent(name);
      try {
        const text = (await fetchText(url)).replace(/^\uFEFF/, '');
        const isOsu = /\.osu$/i.test(name);
        const chart = isOsu
          ? global.SvOsu.parseChart(text, name.replace(/\.osu$/i, ''))
          : global.MalodyMcz.parseChart(JSON.parse(text), name.replace(/\.mc$/i, ''));
        chart.folder = folderName;
        chart.file = name;
        // Malody 谱面文件名常是 Unix 秒时间戳（如 1720881897.mc = 谱面上传时间），
        // 比文件系统创建时间更能反映「哪张谱先做出来」；osu 文件名没有时间戳，取 0。
        const stamp = name.replace(/\.(mc|osu)$/i, '');
        const sec = /^\d{10}$/.test(stamp) ? Number(stamp) : 0;
        chart.created = (sec > 946684800 && sec < 4102444800) ? sec * 1000 : 0;
        chart.title = chart.title || title;
        chart.artist = chart.artist || artist;
        chart.color = densityColor(chart.density);
        if (isOsu) {
          const hitFile = findHitSampleFile(files, chart.sampleSet);
          chart.hitSound = hitFile ? relUrl(folderName + '/' + hitFile) : '';
          const chartAudio = findFile(files, chart.audio);
          chart.audioUrl = chartAudio ? relUrl(folderName + '/' + chartAudio) : '';
        }
        song.charts.push(chart);
      } catch (e) {
        console.warn('谱面读取失败：' + url, e.message);
      }
    }

    if (!song.charts.length) return null;

    // 按物件数从少到多排（不再做难度评级，用谱面本身的规模排序）
    song.charts.sort((a, b) => a.noteCount - b.noteCount);

    const main = song.charts[0];

    // 音轨以谱面里的 AudioFilename 为准；只有没有谱面信息时才退回第一个
    // 非 hit sample 的音频文件，避免把 Normal-Hitnormal.wav 当成歌曲。
    const audioFile = manifest.audio || findFile(files, main.audio) ||
      files.find((f) => isAudio(f) && !isHitSample(f));
    if (audioFile) {
      song.audioUrl = ROOT + encodeURIComponent(folderName) + '/' + encodeURIComponent(audioFile);
    }

    song.bpm = song.bpm || main.bpm;
    song.length = song.length || Math.max.apply(null, song.charts.map((c) => c.length));
    song.title = main.title || title;
    song.artist = main.artist || artist;

    return song;
  }

  // ---------- .mcz 直接导入 ----------
  async function loadMcz(path, displayName) {
    const bytes = await fetchBytes(relUrl(path));
    const pack = await global.MalodyMcz.readPack(bytes, displayName || path);

    const song = {
      id: 'mcz:' + path,
      title: pack.title,
      artist: pack.artist,
      folder: path,
      charts: [],
      audioUrl: pack.audioFile ? toBlobUrl(pack.audioFile.data, pack.audioFile.mime) : '',
      coverUrl: pack.coverFile ? toBlobUrl(pack.coverFile.data, pack.coverFile.mime) : '',
      source: pack.source,
      imported: true
    };

    pack.charts.forEach((chart) => {
      chart.folder = song.id;
      chart.file = 'mcz';
      chart.color = densityColor(chart.density);
      song.charts.push(chart);
    });
    song.charts.sort((a, b) => a.noteCount - b.noteCount);

    const main = song.charts[0];
    song.bpm = main ? main.bpm : 0;
    song.length = Math.max.apply(null, song.charts.map((c) => c.length).concat([0]));
    return song;
  }

  // ---------- 密度色标 ----------
  // 本游戏不用数字定级，用「整曲平均密度」给谱面行左侧色标上色：
  //
  //   0 键/秒         → 纯白（空白谱面，单独标记，不参与梯度）
  //   0 ~ CAP 键/秒   → 浅暖（奶油黄）→ 深冷（藏青蓝）的九段梯度
  //   ≥ CAP 键/秒     → 取最深那一档，不再变化
  //
  // CAP 取整曲平均 20 键/秒：世界级 4K 玩家能在极短时间爆发 30+ 键/秒，
  // 但整首曲子平均维持在 20 键/秒（4 分钟约 4800 次按键）已接近人类极限，
  // 再高基本只出现在几十秒的手速谱里。想让刻度更宽松/更严格，改这一个数即可。
  const DENSITY_CAP = 20;

  const DENSITY_STOPS = [
    [0.00, [255, 244, 201]], // 奶油黄（最浅、最暖）
    [0.12, [255, 214, 110]], // 浅金
    [0.26, [255, 168, 62]],  // 琥珀
    [0.40, [252, 118, 66]],  // 橙
    [0.52, [236, 82, 96]],   // 珊瑚红
    [0.64, [200, 62, 148]],  // 洋红
    [0.76, [146, 66, 184]],  // 紫
    [0.88, [85, 78, 180]],   // 蓝紫
    [1.00, [48, 72, 158]]    // 藏青蓝（最深、最冷）
  ];

  function densityColor(density) {
    const d = Number(density) || 0;
    if (d <= 0) return { c1: '#ffffff', c2: '#ffffff', glow: 'rgba(255, 255, 255, 0.3)' };

    const t = Math.min(1, d / DENSITY_CAP);
    let rgb = DENSITY_STOPS[DENSITY_STOPS.length - 1][1];

    for (let i = 0; i < DENSITY_STOPS.length - 1; i++) {
      const a = DENSITY_STOPS[i];
      const b = DENSITY_STOPS[i + 1];
      if (t <= b[0]) {
        const k = b[0] === a[0] ? 0 : (t - a[0]) / (b[0] - a[0]);
        rgb = [
          Math.round(a[1][0] + (b[1][0] - a[1][0]) * k),
          Math.round(a[1][1] + (b[1][1] - a[1][1]) * k),
          Math.round(a[1][2] + (b[1][2] - a[1][2]) * k)
        ];
        break;
      }
    }

    return {
      c1: 'rgb(' + rgb[0] + ', ' + rgb[1] + ', ' + rgb[2] + ')',
      c2: 'rgb(' + Math.round(rgb[0] * 0.55) + ', ' + Math.round(rgb[1] * 0.55) + ', ' + Math.round(rgb[2] * 0.55) + ')',
      glow: 'rgba(' + rgb[0] + ', ' + rgb[1] + ', ' + rgb[2] + ', 0.3)'
    };
  }

  // ---------- 整个曲库 ----------
  // 优先读宿主生成的 musics/_auto.json（丢进目录即生效）；
  // 浏览器里没有这个文件，退回手写的 musics/_meta/library.json（旧 musics/index.json 也兼容）。
  async function readAutoListing() {
    try {
      const data = JSON.parse(await fetchText(ROOT + '_auto.json'));
      if (data && Array.isArray(data.songs)) return data.songs;
    } catch (e) {
      /* 没有就是没有，正常 */
    }
    return null;
  }

  async function readManualIndex() {
    try {
      const data = JSON.parse(await fetchTextFirst([
        ROOT + '_meta/library.json',
        ROOT + 'index.json'
      ]));
      return (data && data.songs) || [];
    } catch (e) {
      return null;
    }
  }

  async function loadLibrary() {
    revokeAll();
    const songs = [];

    const auto = await readAutoListing();
    const manual = await readManualIndex();
    let entries;

    if (auto) {
      entries = auto.map((s) => ({
        folder: s.folder, mcz: s.mcz, files: s.files, title: s.title,
        created: Number(s.created) || 0
      }));
      // 手写清单里还有、但目录扫描扫不到的条目（主要是根目录的 .mcz）也补上
      const seen = {};
      entries.forEach((e) => {
        if (e.folder) seen[e.folder] = 1;
        if (e.mcz) seen['mcz:' + e.mcz] = 1;
      });
      (manual || []).forEach((m) => {
        if (m.mcz && !seen['mcz:' + m.mcz]) entries.push(m);
        else if (m.folder && !seen[m.folder]) entries.push(m);
      });
    } else if (manual) {
      entries = manual;
    } else {
      console.error('曲库读取失败：既没有 musics/_auto.json，也没有 musics/_meta/library.json');
      return songs;
    }

    for (const entry of entries) {
      try {
        let song = null;
        if (entry.mcz) {
          song = await loadMcz(entry.mcz, entry.title);
          if (entry.folder) song.id = entry.folder;
          if (entry.cover) song.coverUrl = relUrl(entry.folder ? entry.folder + '/' + entry.cover : entry.cover);
        } else if (entry.folder) {
          song = await loadFolder(entry.folder, entry.files);
        }
        if (song) {
          song.created = Number(entry.created) || 0;
          songs.push(song);
        }
      } catch (e) {
        console.warn('曲目加载失败：' + (entry.folder || entry.mcz), e);
      }
    }

    return songs;
  }

  global.SvLibrary = { loadLibrary, loadFolder, loadMcz, relUrl, ROOT, densityColor, DENSITY_CAP };
})(typeof window !== 'undefined' ? window : globalThis);

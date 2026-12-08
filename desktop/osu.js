/* Starfall Vortex — osu!mania 谱面直接解析
 *
 * 不生成 Malody .mc：直接把 .osu 文本解析成游戏内部使用的谱面结构，
 * 与 mcz.js 的 parseChart() 输出保持一致，这样 library.js / game.js 不用改玩法逻辑。
 * 只处理 4K mania（Mode=3, CircleSize=4）。
 */
(function (global) {
  'use strict';

  function decodeText(bytes) {
    return new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
  }

  function parseSections(text) {
    const sections = {};
    let current = '';
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('//')) continue;
      if (line[0] === '[' && line[line.length - 1] === ']') {
        current = line.slice(1, -1).trim();
        if (!sections[current]) sections[current] = [];
        continue;
      }
      if (!current) continue;
      sections[current].push(line);
    }
    return sections;
  }

  function kv(lines) {
    const out = {};
    for (const line of lines || []) {
      const i = line.indexOf(':');
      if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
    return out;
  }

  function csv(line) {
    return line.split(',').map((s) => s.trim());
  }

  function num(v, fallback) {
    const n = Number(v);
    return isFinite(n) ? n : fallback;
  }

  function findBackground(lines) {
    for (const line of lines || []) {
      const m = /^0,0,"([^"]+)"/.exec(line);
      if (m) return m[1];
    }
    return '';
  }

  // 红线（uninherited=1）决定 BPM。时间从 0 开始积分，
  // 返回 Malody parseChart 风格的 timeTable：[{ beat, bpm }]，beat 是绝对拍数。
  function parseTiming(lines) {
    const reds = [];
    for (const line of lines || []) {
      const p = csv(line);
      if (p.length < 2) continue;
      const t = num(p[0], NaN);
      const beatLength = num(p[1], 0);
      const uninherited = p.length > 6 ? num(p[6], 1) : 1;
      if (!isFinite(t) || uninherited !== 1 || beatLength <= 0) continue;
      reds.push({ time: t, bpm: 60000 / beatLength });
    }
    if (!reds.length) throw new Error('谱面没有可用的 BPM 时间点');
    reds.sort((a, b) => a.time - b.time);

    const table = [{ beat: 0, bpm: reds[0].bpm }];
    let beat = 0;
    let cursor = 0;
    let bpm = reds[0].bpm;
    for (const p of reds) {
      if (p.time <= cursor) continue;
      beat += ((p.time - cursor) / 1000) * (bpm / 60);
      cursor = p.time;
      bpm = p.bpm;
      table.push({ beat: Math.round(beat * 10000) / 10000, bpm: Math.round(bpm * 1000) / 1000 });
    }
    return { table, bpm: Math.round(reds[0].bpm * 1000) / 1000 };
  }

  // 主 BPM：按每个 BPM 段在整张谱里占的时长选最长的一段。
  // 变 BPM 谱（如 Celestial Extraterrestrial Theory）不再拿第一段当主 BPM。
  function dominantBpm(table, lengthSec) {
    if (!table || !table.length) return 120;
    let sec = 0;
    let best = table[0].bpm;
    let bestDur = -1;
    for (let i = 0; i < table.length; i++) {
      const cur = table[i];
      const next = table[i + 1];
      const start = sec;
      if (next) sec += ((next.beat - cur.beat) * 60) / cur.bpm;
      const end = next ? sec : Math.max(sec, Number(lengthSec) || sec);
      const dur = Math.max(0, end - start);
      if (dur > bestDur + 1e-6) {
        bestDur = dur;
        best = cur.bpm;
      }
    }
    return Math.round(best * 1000) / 1000;
  }

  // 输出结构与 MalodyMcz.parseChart() 一致
  function parseChart(text, fallbackId) {
    const sections = parseSections(text.replace(/^\uFEFF/, ''));
    const general = kv(sections.General);
    const metadata = kv(sections.Metadata);
    const difficulty = kv(sections.Difficulty);
    const mode = num(general.Mode, 0);
    const columns = num(difficulty.CircleSize, 4);

    if (mode !== 3) throw new Error('不是 osu!mania 谱面（Mode=' + mode + '）');
    if (columns !== 4) throw new Error('不是 4K 谱面（CircleSize=' + columns + '）');

    const timing = parseTiming(sections.TimingPoints);
    const notes = [];
    let holdCount = 0;

    for (const line of sections.HitObjects || []) {
      const p = csv(line);
      if (p.length < 5) continue;
      const x = num(p[0], 0);
      const ms = num(p[2], NaN);
      const type = num(p[3], 0);
      if (!isFinite(ms)) continue;

      const isHold = !!(type & 128);
      const isTap = !!(type & 1);
      if (!isHold && !isTap) continue; // spinner / slider 在 mania 里忽略

      const lane = Math.max(0, Math.min(3, Math.floor((x * 4) / 512)));
      let hold = 0;
      if (isHold) {
        const endMs = num((p[5] || '').split(':')[0], NaN);
        if (isFinite(endMs) && endMs > ms) hold = (endMs - ms) / 1000;
        holdCount++;
      }
      notes.push({ t: ms / 1000, lane, hold });
    }

    if (!notes.length) throw new Error('谱面没有可打击音符');
    notes.sort((a, b) => a.t - b.t);
    const last = notes[notes.length - 1];
    const length = last.t + last.hold;

    return {
      id: metadata.BeatmapID || String(fallbackId || ''),
      version: metadata.Version || 'osu!mania',
      creator: metadata.Creator || '未知',
      title: metadata.TitleUnicode || metadata.Title || '未知曲目',
      artist: metadata.ArtistUnicode || metadata.Artist || '未知艺术家',
      background: findBackground(sections.Events),
      preview: num(general.PreviewTime, -1) / 1000,
      columns: 4,
      audio: general.AudioFilename || '',
      sampleSet: general.SampleSet || 'Normal',
      bpm: dominantBpm(timing.table, length),
      timeTable: timing.table,
      notes,
      noteCount: notes.length,
      holdCount,
      length,
      density: length > 0 ? notes.length / length : 0
    };
  }

  global.SvOsu = { parseChart, parseTiming, parseSections, decodeText };
})(typeof window !== 'undefined' ? window : globalThis);

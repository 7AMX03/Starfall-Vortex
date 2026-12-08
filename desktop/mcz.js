/* Starfall Vortex — Malody .mcz 谱面包读取与解析
 *
 * .mcz 本质是一个 ZIP 包，内含：
 *   - *.mc      Malody 谱面文件（JSON 文本）
 *   - *.ogg/*.mp3/*.wav  歌曲音频
 *   - *.jpg/*.png        封面图
 *
 * ZIP 解开靠浏览器原生能力：stored 直接切片，deflate 走 DecompressionStream('deflate-raw')。
 * .mc 里的 beat 是 [小节, 小数拍分子, 分母] 的三元组，需要配合 time 表换算成秒。
 */
(function (global) {
  'use strict';

  // ---------- ZIP ----------
  function u16(dv, o) { return dv.getUint16(o, true); }
  function u32(dv, o) { return dv.getUint32(o, true); }

  // 在缓冲区尾部附近搜索 End of Central Directory 记录
  function findEocd(dv, len) {
    const stop = Math.max(0, len - 66 * 1024);
    for (let i = len - 22; i >= stop; i--) {
      if (u32(dv, i) === 0x06054b50) return i;
    }
    return -1;
  }

  function readCentralDirectory(dv, len) {
    const eocd = findEocd(dv, len);
    if (eocd < 0) throw new Error('不是有效的 ZIP 包（找不到目录尾记录）');
    let count = u16(dv, eocd + 10);
    let cdOffset = u32(dv, eocd + 16);

    // ZIP64：字段被填成 0xFFFFFFFF 时要去 ZIP64 扩展记录里取真值
    if (cdOffset === 0xFFFFFFFF || count === 0xFFFF) {
      for (let i = eocd - 20; i >= 0; i--) {
        if (u32(dv, i) === 0x07064b50) {
          const z64 = Number(dv.getBigUint64(i + 8, true));
          if (u32(dv, z64) === 0x06064b50) {
            count = Number(dv.getBigUint64(z64 + 32, true));
            cdOffset = Number(dv.getBigUint64(z64 + 48, true));
          }
          break;
        }
      }
    }

    const entries = [];
    let p = cdOffset;
    for (let i = 0; i < count && p + 46 <= len; i++) {
      if (u32(dv, p) !== 0x02014b50) break;
      const method = u16(dv, p + 10);
      const compSize = u32(dv, p + 20);
      const rawSize = u32(dv, p + 24);
      const nameLen = u16(dv, p + 28);
      const extraLen = u16(dv, p + 30);
      const commentLen = u16(dv, p + 32);
      let localOffset = u32(dv, p + 42);

      const nameBytes = new Uint8Array(dv.buffer, dv.byteOffset + p + 46, nameLen);
      const name = decodeName(nameBytes, u16(dv, p + 8));

      // 从 extra 里捞 ZIP64 尺寸与偏移
      let realComp = compSize;
      let realRaw = rawSize;
      if (compSize === 0xFFFFFFFF || rawSize === 0xFFFFFFFF || localOffset === 0xFFFFFFFF) {
        let e = p + 46 + nameLen;
        const end = e + extraLen;
        while (e + 4 <= end) {
          const id = u16(dv, e);
          const sz = u16(dv, e + 2);
          if (id === 0x0001) {
            let q = e + 4;
            if (rawSize === 0xFFFFFFFF) { realRaw = Number(dv.getBigUint64(q, true)); q += 8; }
            if (compSize === 0xFFFFFFFF) { realComp = Number(dv.getBigUint64(q, true)); q += 8; }
            if (localOffset === 0xFFFFFFFF) { localOffset = Number(dv.getBigUint64(q, true)); q += 8; }
            break;
          }
          e += 4 + sz;
        }
      }

      // 定位实际数据起点：本地头里的文件名/extra 长度可能与目录不同
      const lNameLen = u16(dv, localOffset + 26);
      const lExtraLen = u16(dv, localOffset + 28);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;

      entries.push({ name, method, compSize: realComp, rawSize: realRaw, dataStart });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }

  // 中文文件名常见于 Malody 包（GBK），先试 UTF-8，失败再按 GBK 解
  function decodeName(bytes, flags) {
    if (flags & 0x800) return new TextDecoder('utf-8').decode(bytes);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (e) {
      try { return new TextDecoder('gbk').decode(bytes); } catch (e2) { return new TextDecoder('utf-8').decode(bytes); }
    }
  }

  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('当前环境不支持 DecompressionStream，无法解压');
    }
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  // 解开整个 mcz，返回 { 文件路径 -> { bytes, mime } }
  async function unzip(buffer) {
    const bytes = new Uint8Array(buffer);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const entries = readCentralDirectory(dv, bytes.length);
    const out = [];

    for (const ent of entries) {
      if (ent.name.endsWith('/')) continue; // 目录项
      const raw = bytes.subarray(ent.dataStart, ent.dataStart + ent.compSize);
      let data;
      if (ent.method === 0) {
        data = raw;
      } else if (ent.method === 8) {
        data = await inflateRaw(raw);
      } else {
        continue; // 不支持的压缩方式，跳过
      }
      out.push({
        name: ent.name.replace(/\\/g, '/').split('/').pop(),
        path: ent.name,
        size: data.length,
        mime: mimeOf(ent.name),
        data
      });
    }
    return out;
  }

  function mimeOf(name) {
    const ext = (name.split('.').pop() || '').toLowerCase();
    return {
      ogg: 'audio/ogg', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', flac: 'audio/flac',
      jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp'
    }[ext] || 'application/octet-stream';
  }

  // ---------- .mc 谱面 ----------
  // beat = [小节, 分子, 分母] → 绝对拍数（小节内的位置 = 分子 / 分母）
  function beatToBeats(b) {
    if (!Array.isArray(b) || b.length < 2) return 0;
    const bar = b[0] || 0;
    const num = b[1] || 0;
    const den = b[2] || 1;
    return bar + (den ? num / den : 0);
  }

  // 按 time 表把 beat 坐标换算成秒（支持曲中变速）
  //
  // 单位说明：Malody 的 beat = [小节, 分子, 分母]，一「小节」= 1 拍（不是 4 拍）。
  // 这一点用音频长度验证过：220 BPM 下末音符 872 拍 = 237.8s，音频 240.6s，正好留出收尾；
  // 若按 4 拍/小节算会得出 951s，远超音频长度，显然不对。
  function makeTimeMapper(timeTable) {
    const table = (Array.isArray(timeTable) ? timeTable : [])
      .map((t) => ({ beat: beatToBeats(t.beat), bpm: Number(t.bpm) || 120 }))
      .sort((a, b) => a.beat - b.beat);
    if (!table.length) table.push({ beat: 0, bpm: 120 });

    const segs = [];
    for (let i = 0; i < table.length; i++) {
      const cur = table[i];
      const next = table[i + 1];
      const startBeat = cur.beat;
      const startSec = i === 0 ? 0 : segs[i - 1].endSec;
      let endSec = Infinity;
      if (next) endSec = startSec + ((next.beat - startBeat) * 60) / cur.bpm;
      segs.push({ startBeat, startSec, endSec, bpm: cur.bpm });
    }

    return {
      bpm: table[0].bpm,
      segments: segs,
      toSeconds(absBeats) {
        let s = segs[0];
        for (let i = 0; i < segs.length; i++) {
          if (absBeats >= segs[i].startBeat) s = segs[i]; else break;
        }
        return s.startSec + ((absBeats - s.startBeat) * 60) / s.bpm;
      }
    };
  }

  // 主 BPM：按每个 BPM 段在整张谱里占的时长选最长的一段
  function dominantBpm(segs, lengthSec) {
    if (!segs || !segs.length) return 120;
    const endLimit = Math.max(0, Number(lengthSec) || 0);
    let best = segs[0].bpm;
    let bestDur = -1;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const end = isFinite(s.endSec) ? Math.min(s.endSec, endLimit) : endLimit;
      const dur = Math.max(0, end - s.startSec);
      if (dur > bestDur + 1e-6) {
        bestDur = dur;
        best = s.bpm;
      }
    }
    return Math.round(best * 1000) / 1000;
  }

  // 解析单个 .mc，输出统一的谱面结构
  function parseChart(mc, fallbackId) {
    const meta = mc.meta || {};
    const song = meta.song || {};
    const timeTable = mc.time || [];
    const mapper = makeTimeMapper(timeTable);
    const modeExt = meta.mode_ext || {};
    const columns = Number(modeExt.column) || 4;

    const notes = [];
    let holdCount = 0;
    let lastBeat = 0;

    (mc.note || []).forEach((n) => {
      // type === 1 是"伴奏/音效"标记（通常写在 beat [0,0,1]），不是可打击音符
      if (n.type === 1) return;
      if (typeof n.column !== 'number') return;

      const startBeat = beatToBeats(n.beat);
      const lane = Math.max(0, Math.min(columns - 1, n.column | 0));
      const note = {
        t: mapper.toSeconds(startBeat),
        lane,
        hold: 0
      };

      if (n.endbeat) {
        const endBeat = beatToBeats(n.endbeat);
        const dur = mapper.toSeconds(endBeat) - note.t;
        if (dur > 0.02) {
          note.hold = dur;
          holdCount++;
        }
      }

      notes.push(note);
      if (startBeat > lastBeat) lastBeat = startBeat;
    });

    notes.sort((a, b) => a.t - b.t);

    const chartEnd = notes.length ? notes[notes.length - 1].t + notes[notes.length - 1].hold : 0;

    return {
      id: String(meta.id || fallbackId),
      version: meta.version || '4K',
      creator: meta.creator || '未知',
      artist: song.artist || meta.artist || '未知艺术家',
      title: song.title || meta.title || '未知曲目',
      background: meta.background || '',
      preview: (Number(meta.preview) || 0) / 1000, // 毫秒 → 秒
      columns,
      bpm: dominantBpm(mapper.segments, chartEnd),
      timeTable: timeTable.map((t) => ({ beat: beatToBeats(t.beat), bpm: Number(t.bpm) || 120 })),
      notes,
      noteCount: notes.length,
      holdCount,
      length: chartEnd,
      density: notes.length && chartEnd ? notes.length / chartEnd : 0
    };
  }

  // 把解出来的文件整理成「一张谱面 + 音轨 + 封面」
  async function readPack(buffer, sourceName) {
    const files = await unzip(buffer);

    const mcFiles = files.filter((f) => /\.mc$/i.test(f.name));
    if (!mcFiles.length) throw new Error('包内没有 .mc 谱面文件');

    const text = new TextDecoder('utf-8').decode(mcFiles[0].data).replace(/^\uFEFF/, '');
    const charts = [];
    for (const f of mcFiles) {
      try {
        const t = new TextDecoder('utf-8').decode(f.data).replace(/^\uFEFF/, '');
        const mc = JSON.parse(t);
        charts.push(parseChart(mc, f.name.replace(/\.mc$/i, '')));
      } catch (e) {
        if (f === mcFiles[0]) throw new Error('谱面文件解析失败：' + e.message);
      }
    }

    // 音轨：优先用谱面里引用过的文件名，其次跳过 " (2)" 这类重复副本
    const audioFiles = files.filter((f) => /\.(ogg|mp3|wav|m4a|flac)$/i.test(f.name));
    let audioFile = audioFiles.find((f) => !/ \(\d+\)\./.test(f.name)) || audioFiles[0] || null;

    // 封面优先按 meta.background 匹配，匹配不到就用第一张图（同样跳过副本）
    const bgName = charts[0] && charts[0].background;
    let coverFile = bgName ? files.find((f) => f.name === bgName) : null;
    if (!coverFile) {
      const images = files.filter((f) => /^image\//.test(f.mime));
      coverFile = images.find((f) => !/ \(\d+\)\./.test(f.name)) || images[0] || null;
    }

    return {
      source: sourceName || '',
      title: charts[0].title,
      artist: charts[0].artist,
      charts,
      audioFile: audioFile || null,
      coverFile: coverFile || null,
      files: files.map((f) => ({ name: f.name, size: f.size, mime: f.mime }))
    };
  }

  global.MalodyMcz = { unzip, parseChart, readPack, makeTimeMapper, beatToBeats };

  if (typeof module !== 'undefined' && module.exports) module.exports = global.MalodyMcz;
})(typeof window !== 'undefined' ? window : globalThis);

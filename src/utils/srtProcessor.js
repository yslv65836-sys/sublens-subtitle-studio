// 核心字幕解析、清洗、碎句合并、语境检索、离散分布、可读性与语料统计模块

export const DEFAULT_EN_STOPWORDS = new Set([
  'the', 'be', 'to', 'of', 'and', 'a', 'in', 'that', 'have', 'i',
  'it', 'for', 'not', 'on', 'with', 'he', 'as', 'you', 'do', 'at',
  'this', 'but', 'his', 'by', 'from', 'they', 'we', 'say', 'her', 'she',
  'or', 'an', 'will', 'my', 'one', 'all', 'would', 'there', 'their', 'what',
  'so', 'up', 'out', 'if', 'about', 'who', 'get', 'which', 'go', 'me',
  'when', 'make', 'can', 'like', 'time', 'no', 'just', 'him', 'know', 'take',
  'into', 'your', 'good', 'some', 'could', 'them', 'see', 'other', 'than', 'then',
  'now', 'look', 'only', 'come', 'its', 'over', 'think', 'also', 'back', 'after',
  'use', 'two', 'how', 'our', 'work', 'first', 'well', 'way', 'even', 'new',
  'want', 'because', 'any', 'these', 'give', 'day', 'most', 'us', 'is', 'are',
  'was', 'were', 'been', 'being', 'has', 'had', 'did', 'does', 'doing', 'am',
  'very', 'more', 'much', 'such', 'here', 'where', 'why', 'should', 'might', 'must',
  'still', 'through', 'down', 'off', 'too', 'own', 'same', 'while', 'both', 'each',
  'dont', 'cant', 'wont', 'im', 'youre', 'thats', 'weve', 'theyre', 'ive',
  'isnt', 'arent', 'wasnt', 'werent', 'didnt', 'doesnt', 'havent', 'hasnt', 'really',
  'actually', 'going', 'things', 'thing', 'something', 'everything', 'every', 'many',
  'whether', 'without', 'instead', 'before', 'around', 'using'
]);

const TIME_RE = /(\d{1,2}:)?(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{1,2}:)?(\d{2}):(\d{2})[,.](\d{3})/;
const CJK_RE = /[\u4e00-\u9fff\u3400-\u4dbf]/g;
const LATIN_RE = /[A-Za-z]/g;

export function parseTimeToMs(timeStr) {
  const normalized = timeStr.trim().replace(',', '.');
  const parts = normalized.split(':');
  let h = 0;
  let m = 0;
  let s = 0;
  if (parts.length === 3) {
    h = parseInt(parts[0], 10) || 0;
    m = parseInt(parts[1], 10) || 0;
    s = parseFloat(parts[2]) || 0;
  } else if (parts.length === 2) {
    m = parseInt(parts[0], 10) || 0;
    s = parseFloat(parts[1]) || 0;
  }
  return Math.round((h * 3600 + m * 60 + s) * 1000);
}

export function formatMsToSrt(ms) {
  const safe = Math.max(0, Math.round(ms));
  const h = Math.floor(safe / 3600000);
  const m = Math.floor((safe % 3600000) / 60000);
  const s = Math.floor((safe % 60000) / 1000);
  const milli = safe % 1000;
  return (
    String(h).padStart(2, '0') + ':' +
    String(m).padStart(2, '0') + ':' +
    String(s).padStart(2, '0') + ',' +
    String(milli).padStart(3, '0')
  );
}

export function formatMsShort(ms) {
  const safe = Math.max(0, Math.round(ms));
  const h = Math.floor(safe / 3600000);
  const m = Math.floor((safe % 3600000) / 60000);
  const s = Math.floor((safe % 60000) / 1000);
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function parseSubtitleText(rawText, fileName = '未命名字幕.srt') {
  const normalized = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();

  if (!normalized) return [];

  const blocks = normalized.split(/\n{2,}/);
  const cues = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (lines.length === 0) continue;
    if (/^WEBVTT/i.test(lines[0]) || /^NOTE\b/i.test(lines[0])) continue;

    const timeLineIdx = lines.findIndex((l) => TIME_RE.test(l));
    if (timeLineIdx === -1) continue;

    const match = lines[timeLineIdx].match(TIME_RE);
    const startRaw = `${match[1] || '00:'}${match[2]}:${match[3]},${match[4]}`;
    const endRaw = `${match[5] || '00:'}${match[6]}:${match[7]},${match[8]}`;
    const textLines = lines.slice(timeLineIdx + 1);
    if (textLines.length === 0) continue;

    cues.push({
      id: `${fileName}#${cues.length + 1}`,
      rawIndex: cues.length + 1,
      fileName,
      startMs: parseTimeToMs(startRaw),
      endMs: parseTimeToMs(endRaw),
      rawLines: textLines,
      rawText: textLines.join('\n')
    });
  }

  // 若用户粘贴的是无时间轴的纯文本/双语段落，则按空行或单行自动兜底切分
  if (cues.length === 0 && normalized.length > 0) {
    const fallbackBlocks = normalized.split(/\n{2,}/).filter((b) => b.trim().length > 0);
    const items =
      fallbackBlocks.length > 1
        ? fallbackBlocks.map((b) => b.split('\n').map((l) => l.trim()).filter(Boolean))
        : normalized
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean)
            .map((l) => [l]);

    items.forEach((lines, idx) => {
      cues.push({
        id: `${fileName}#${idx + 1}`,
        rawIndex: idx + 1,
        fileName,
        startMs: idx * 4000,
        endMs: idx * 4000 + 3600,
        rawLines: lines,
        rawText: lines.join('\n')
      });
    });
  }

  return cues;
}

function classifyLineLanguage(line) {
  const cjkCount = (line.match(CJK_RE) || []).length;
  const latinCount = (line.match(LATIN_RE) || []).length;
  if (cjkCount === 0 && latinCount === 0) return 'neutral';
  if (cjkCount >= latinCount) return 'zh';
  return 'en';
}

function cleanLine(line, options) {
  let text = line;
  const removed = [];

  if (options.removeTags) {
    text = text.replace(/\{\\[^}]*\}/g, (m) => {
      removed.push(m);
      return '';
    });
    text = text.replace(/<\/?[a-z][^>]*>/gi, (m) => {
      removed.push(m);
      return '';
    });
    text = text.replace(/^(?:>>\s*|[A-Z][A-Z0-9\s]{1,18}:\s*)/, (m) => {
      removed.push(m.trim());
      return '';
    });
  }

  if (options.removeNoise) {
    text = text.replace(/\[[^\]]{1,40}\]/g, (m) => {
      removed.push(m);
      return '';
    });
    text = text.replace(/【[^】]{1,30}】/g, (m) => {
      removed.push(m);
      return '';
    });
    text = text.replace(
      /\((?:music|applause|laughter|laughs|cheering|sighs|chuckles|inaudible|background[^)]*|sfx[^)]*)\)/gi,
      (m) => {
        removed.push(m);
        return '';
      }
    );
    text = text.replace(/（(?:音乐|掌声|笑声|欢呼|叹气|轻笑|背景音|画外音)）/g, (m) => {
      removed.push(m);
      return '';
    });
    text = text.replace(/[♪♫]+[^♪♫]*[♪♫]+|[♪♫]+/g, (m) => {
      removed.push(m);
      return '';
    });
  }

  text = text.replace(/\s{2,}/g, ' ').trim();
  return { text, removed };
}

function isSentenceComplete(en, zh) {
  const trimmedEn = en.trim();
  const trimmedZh = zh.trim();
  if (trimmedEn) {
    if (
      /[.?!]["'”’)\]]*$/.test(trimmedEn) &&
      !/\b(?:Mr|Mrs|Ms|Dr|Prof|St|vs|etc|e\.g|i\.e)\.$/i.test(trimmedEn)
    ) {
      return true;
    }
    return false;
  }
  if (trimmedZh) {
    return /[。？！…」”】]$/.test(trimmedZh);
  }
  return true;
}

function joinEnglish(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (a.endsWith('-')) return a.slice(0, -1) + b;
  return `${a} ${b}`;
}

function joinChinese(a, b) {
  if (!a) return b;
  if (!b) return a;
  const needsPause = !/[，。？！、；：,.?!;:\s]$/.test(a) && !/^[，。？！、；：,.?!;:]/.test(b);
  return needsPause ? `${a}，${b}` : `${a}${b}`;
}

export function processSubtitles(rawCues, options = {}) {
  const opts = {
    removeNoise: true,
    removeTags: true,
    mergeFragments: true,
    maxGapMs: 2200,
    ...options
  };

  let totalNoiseRemoved = 0;
  const cleanedCues = [];

  for (const cue of rawCues) {
    const enParts = [];
    const zhParts = [];
    const removedItems = [];

    for (const rawLine of cue.rawLines) {
      const { text, removed } = cleanLine(rawLine, opts);
      removedItems.push(...removed);
      if (!text) continue;
      const lang = classifyLineLanguage(text);
      if (lang === 'zh') {
        zhParts.push(text);
      } else {
        enParts.push(text);
      }
    }

    totalNoiseRemoved += removedItems.length;
    const en = enParts.join(' ').replace(/\s{2,}/g, ' ').trim();
    const zh = zhParts.join(' ').replace(/\s{2,}/g, ' ').trim();

    if (!en && !zh) continue;

    cleanedCues.push({
      id: cue.id,
      fileName: cue.fileName,
      startMs: cue.startMs,
      endMs: cue.endMs,
      en,
      zh,
      rawCues: [cue],
      removedItems,
      mergedCount: 1
    });
  }

  if (!opts.mergeFragments) {
    return {
      sentences: cleanedCues.map((item, idx) => ({ ...item, seq: idx + 1 })),
      stats: {
        rawCueCount: rawCues.length,
        cleanedCueCount: cleanedCues.length,
        sentenceCount: cleanedCues.length,
        noiseRemovedCount: totalNoiseRemoved,
        mergedGroups: 0
      }
    };
  }

  const merged = [];
  let mergedGroups = 0;

  for (const item of cleanedCues) {
    if (merged.length === 0) {
      merged.push({ ...item });
      continue;
    }

    const prev = merged[merged.length - 1];
    const sameFile = prev.fileName === item.fileName;
    const gap = item.startMs - prev.endMs;
    const prevIncomplete = !isSentenceComplete(prev.en, prev.zh);
    const withinLimit = prev.mergedCount < 5 && gap <= opts.maxGapMs && gap >= -500;

    if (sameFile && prevIncomplete && withinLimit) {
      prev.endMs = Math.max(prev.endMs, item.endMs);
      prev.en = joinEnglish(prev.en, item.en);
      prev.zh = joinChinese(prev.zh, item.zh);
      prev.rawCues = [...prev.rawCues, ...item.rawCues];
      prev.removedItems = [...prev.removedItems, ...item.removedItems];
      if (prev.mergedCount === 1) mergedGroups += 1;
      prev.mergedCount += 1;
    } else {
      merged.push({ ...item });
    }
  }

  return {
    sentences: merged.map((item, idx) => ({ ...item, seq: idx + 1 })),
    stats: {
      rawCueCount: rawCues.length,
      cleanedCueCount: cleanedCues.length,
      sentenceCount: merged.length,
      noiseRemovedCount: totalNoiseRemoved,
      mergedGroups
    }
  };
}

export function tokenizeEnglish(text) {
  return text.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) || [];
}

function countSyllables(word) {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return 0;
  if (clean.length <= 3) return 1;
  const trimmed = clean.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const matches = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, matches ? matches.length : 1);
}

export function analyzeCorpus(sentences, extraStopwords = []) {
  const stopSet = new Set(DEFAULT_EN_STOPWORDS);
  for (const w of extraStopwords) {
    const clean = w.trim().toLowerCase();
    if (clean) stopSet.add(clean);
  }

  const allTokens = [];
  const wordFreq = new Map();
  const bigramFreq = new Map();
  const sentenceLengths = [];
  let totalSyllables = 0;

  for (const s of sentences) {
    const tokens = tokenizeEnglish(s.en || '');
    if (tokens.length > 0) {
      sentenceLengths.push({ seq: s.seq, count: tokens.length });
    }
    for (const tok of tokens) {
      allTokens.push(tok);
      totalSyllables += countSyllables(tok);
      const norm = tok.replace(/'/g, '');
      if (tok.length >= 2 && !stopSet.has(tok) && !stopSet.has(norm)) {
        wordFreq.set(tok, (wordFreq.get(tok) || 0) + 1);
      }
    }

    for (let i = 0; i < tokens.length - 1; i++) {
      const w1 = tokens[i];
      const w2 = tokens[i + 1];
      if (
        w1.length >= 2 &&
        w2.length >= 2 &&
        !stopSet.has(w1) &&
        !stopSet.has(w2) &&
        !stopSet.has(w1.replace(/'/g, '')) &&
        !stopSet.has(w2.replace(/'/g, ''))
      ) {
        const pair = `${w1} ${w2}`;
        bigramFreq.set(pair, (bigramFreq.get(pair) || 0) + 1);
      }
    }
  }

  const tokenCount = allTokens.length;
  const typeCount = new Set(allTokens).size;
  const ttr = tokenCount > 0 ? typeCount / tokenCount : 0;
  const enSentenceCount = sentenceLengths.length;
  const avgWordsPerSentence = enSentenceCount > 0 ? tokenCount / enSentenceCount : 0;

  // Flesch Reading Ease 可读性指数（越高越易读，大学学术/演讲常见 45-70）
  const fleschScore =
    tokenCount > 0 && enSentenceCount > 0
      ? Math.max(
          0,
          Math.min(
            100,
            206.835 - 1.015 * avgWordsPerSentence - 84.6 * (totalSyllables / tokenCount)
          )
        )
      : 0;

  // 句长分布分桶（短句 <=10 词、中句 11-18 词、较长句 19-25 词、长难句 >25 词）
  const lengthBuckets = [
    { label: '1-10 词', count: 0 },
    { label: '11-16 词', count: 0 },
    { label: '17-22 词', count: 0 },
    { label: '23 词以上', count: 0 }
  ];
  for (const item of sentenceLengths) {
    if (item.count <= 10) lengthBuckets[0].count += 1;
    else if (item.count <= 16) lengthBuckets[1].count += 1;
    else if (item.count <= 22) lengthBuckets[2].count += 1;
    else lengthBuckets[3].count += 1;
  }

  const topWords = Array.from(wordFreq.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 30)
    .map(([word, count], idx) => ({
      key: word,
      rank: idx + 1,
      word,
      count,
      share: tokenCount > 0 ? (count / tokenCount) * 100 : 0
    }));

  const rawTokenCounts = new Map();
  for (const t of allTokens) {
    rawTokenCounts.set(t, (rawTokenCounts.get(t) || 0) + 1);
  }

  const topBigrams = Array.from(bigramFreq.entries())
    .filter(([, count]) => count >= 2 || sentences.length <= 22)
    .map(([phrase, count]) => {
      const [w1, w2] = phrase.split(' ');
      const p1 = (rawTokenCounts.get(w1) || 1) / Math.max(1, tokenCount);
      const p2 = (rawTokenCounts.get(w2) || 1) / Math.max(1, tokenCount);
      const p12 = count / Math.max(1, tokenCount - 1);
      const pmi = Math.log2(p12 / (p1 * p2));
      return {
        key: phrase,
        phrase,
        count,
        pmi: Number(pmi.toFixed(2))
      };
    })
    .sort((a, b) => b.count - a.count || b.pmi - a.pmi)
    .slice(0, 20)
    .map((item, idx) => ({ ...item, rank: idx + 1 }));

  return {
    tokenCount,
    typeCount,
    ttr,
    avgWordsPerSentence,
    fleschScore,
    lengthBuckets,
    sentenceLengths,
    topWords,
    topBigrams
  };
}

export function searchConcordance(sentences, query, options = {}) {
  const q = (query || '').trim();
  if (!q) return { hits: [], error: null };

  let regex;
  try {
    if (options.useRegex) {
      regex = new RegExp(q, options.caseSensitive ? 'g' : 'gi');
    } else {
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const useWordBoundary =
        options.wholeWord &&
        options.scope !== 'zh' &&
        /^[A-Za-z0-9]/.test(q) &&
        /[A-Za-z0-9]$/.test(q);
      const pattern = useWordBoundary ? `\\b${escaped}\\b` : escaped;
      regex = new RegExp(pattern, options.caseSensitive ? 'g' : 'gi');
    }
  } catch (err) {
    return { hits: [], error: `正则表达式语法无效：${err.message}` };
  }

  const hits = [];
  const contextChars = 48;
  const totalSentences = Math.max(1, sentences.length);

  for (let sIdx = 0; sIdx < sentences.length; sIdx++) {
    const s = sentences[sIdx];
    const targetText = options.scope === 'zh' ? s.zh : s.en;
    if (!targetText) continue;

    regex.lastIndex = 0;
    let m;
    let safety = 0;
    while ((m = regex.exec(targetText)) !== null && safety < 20) {
      safety += 1;
      if (m[0].length === 0) {
        regex.lastIndex += 1;
        continue;
      }
      const start = m.index;
      const end = start + m[0].length;
      const leftRaw = targetText.slice(Math.max(0, start - contextChars), start);
      const rightRaw = targetText.slice(end, Math.min(targetText.length, end + contextChars));
      const left = (start > contextChars ? '…' : '') + leftRaw;
      const right = rightRaw + (end + contextChars < targetText.length ? '…' : '');
      const positionRatio = totalSentences > 1 ? sIdx / (totalSentences - 1) : 0.5;

      hits.push({
        key: `${s.id}-${hits.length}`,
        seq: s.seq,
        sentence: s,
        timeLabel: `${formatMsShort(s.startMs)} - ${formatMsShort(s.endMs)}`,
        fileName: s.fileName,
        left,
        match: m[0],
        right,
        translation: options.scope === 'zh' ? s.en : s.zh,
        positionRatio
      });
    }
  }

  return { hits, error: null };
}

export function generateClozeItems(sentences, density = 0.22) {
  const safeDensity = Math.min(0.45, Math.max(0.08, density));

  return sentences
    .filter((s) => s.en && s.en.trim().length > 0)
    .map((s) => {
      const parts = s.en.split(/([A-Za-z]+(?:'[A-Za-z]+)?)/g);
      const candidateIndices = [];

      parts.forEach((part, idx) => {
        if (/^[A-Za-z]{4,}$/.test(part) && !DEFAULT_EN_STOPWORDS.has(part.toLowerCase())) {
          candidateIndices.push(idx);
        }
      });

      const targetBlanks = Math.max(1, Math.round(candidateIndices.length * safeDensity));
      const step = candidateIndices.length > 0 ? candidateIndices.length / targetBlanks : 1;
      const blankSet = new Set();

      for (let i = 0; i < targetBlanks && i < candidateIndices.length; i++) {
        const pickIdx =
          candidateIndices[Math.min(candidateIndices.length - 1, Math.floor(i * step + step / 2))];
        blankSet.add(pickIdx);
      }

      const tokens = parts.map((part, idx) => {
        if (blankSet.has(idx)) {
          return {
            type: 'blank',
            id: `${s.seq}-${idx}`,
            answer: part
          };
        }
        return { type: 'text', value: part };
      });

      return {
        seq: s.seq,
        timeLabel: `${formatMsShort(s.startMs)} - ${formatMsShort(s.endMs)}`,
        zh: s.zh,
        en: s.en,
        tokens,
        blankCount: blankSet.size
      };
    });
}

export function exportAsStudyText(sentences, mode = 'bilingual', includeTime = true) {
  return sentences
    .map((s) => {
      const header = includeTime ? `[${formatMsShort(s.startMs)} - ${formatMsShort(s.endMs)}] ` : '';
      if (mode === 'en') return `${header}${s.en}`;
      if (mode === 'zh') return `${header}${s.zh}`;
      return `${header}${s.en}\n${s.zh}`;
    })
    .join('\n\n');
}

export function exportAsCleanSrt(sentences, mode = 'bilingual') {
  return sentences
    .map((s, idx) => {
      const lines = [];
      if (mode === 'bilingual' || mode === 'en') {
        if (s.en) lines.push(s.en);
      }
      if (mode === 'bilingual' || mode === 'zh') {
        if (s.zh) lines.push(s.zh);
      }
      return `${idx + 1}\n${formatMsToSrt(s.startMs)} --> ${formatMsToSrt(s.endMs)}\n${lines.join('\n')}`;
    })
    .join('\n\n');
}

export function exportAsAnkiCsv(sentences) {
  const escapeCsv = (val) => `"${String(val || '').replace(/"/g, '""')}"`;
  const header = ['English', 'Chinese', 'Timecode', 'Source'].join(',');
  const rows = sentences.map((s) =>
    [
      escapeCsv(s.en),
      escapeCsv(s.zh),
      escapeCsv(`${formatMsShort(s.startMs)} - ${formatMsShort(s.endMs)}`),
      escapeCsv(s.fileName)
    ].join(',')
  );
  return '\uFEFF' + [header, ...rows].join('\n');
}

export function exportAsClozeSheet(clozeItems) {
  const body = clozeItems
    .map((item) => {
      const masked = item.tokens
        .map((t) => (t.type === 'blank' ? '________' : t.value))
        .join('');
      return `${item.seq}. [${item.timeLabel}] ${masked}\n   ${item.zh}`;
    })
    .join('\n\n');

  const answers = clozeItems
    .map((item) => {
      const ans = item.tokens
        .filter((t) => t.type === 'blank')
        .map((t) => t.answer)
        .join(' / ');
      return `${item.seq}. ${ans}`;
    })
    .join('\n');

  return `双语字幕挖空精听练习稿\n${'='.repeat(40)}\n\n${body}\n\n${'='.repeat(40)}\n参考答案\n${answers}\n`;
}

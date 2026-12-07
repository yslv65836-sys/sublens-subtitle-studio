// 可选 AI 深度语言解析服务（兼容 DeepSeek 及任意 OpenAI 格式接口，密钥仅保存在用户浏览器本地）

const AI_CONFIG_KEY = 'sublens_ai_config_v1';

export const DEFAULT_AI_CONFIG = {
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-chat',
  apiKey: ''
};

export function loadAiConfig() {
  try {
    const raw = localStorage.getItem(AI_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_AI_CONFIG };
    const parsed = JSON.parse(raw);
    return {
      baseUrl: parsed.baseUrl || DEFAULT_AI_CONFIG.baseUrl,
      model: parsed.model || DEFAULT_AI_CONFIG.model,
      apiKey: parsed.apiKey || ''
    };
  } catch {
    return { ...DEFAULT_AI_CONFIG };
  }
}

export function saveAiConfig(config) {
  try {
    localStorage.setItem(
      AI_CONFIG_KEY,
      JSON.stringify({
        baseUrl: (config.baseUrl || DEFAULT_AI_CONFIG.baseUrl).trim().replace(/\/+$/, ''),
        model: (config.model || DEFAULT_AI_CONFIG.model).trim(),
        apiKey: (config.apiKey || '').trim()
      })
    );
  } catch {
    // 忽略受限存储环境异常
  }
}

function buildEndpoint(baseUrl) {
  const clean = (baseUrl || DEFAULT_AI_CONFIG.baseUrl).trim().replace(/\/+$/, '');
  if (clean.endsWith('/chat/completions')) return clean;
  if (clean.endsWith('/v1')) return `${clean}/chat/completions`;
  return `${clean}/chat/completions`;
}

async function callChatCompletion(config, systemPrompt, userPrompt) {
  const apiKey = (config.apiKey || '').trim();
  if (!apiKey) {
    throw new Error('NO_API_KEY');
  }

  const endpoint = buildEndpoint(config.baseUrl);
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: config.model || 'deepseek-chat',
      temperature: 0.3,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    })
  });

  if (!res.ok) {
    let errDetail = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      errDetail = errJson?.error?.message || errDetail;
    } catch {
      // ignore
    }
    throw new Error(`接口调用失败：${errDetail}`);
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error('模型未返回有效文本内容');
  }
  return content;
}

function parseJsonSafe(rawText) {
  const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : rawText.trim();
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
  }
  return JSON.parse(candidate);
}

export async function analyzeSentenceWithAI(sentence, config) {
  const systemPrompt =
    '你是一位应用语言学与英汉翻译教学专家。请严格输出一个合法 JSON 对象，不要输出其他多余说明。' +
    'JSON 字段包括：expressions（字符串数组，列出 2 到 4 个地道表达或核心搭配及简明中文释义）、' +
    'syntax（字符串，50 字内点评句法结构或衔接特点）、' +
    'translationTip（字符串，60 字内点评原中译文采用的翻译策略及可优化之处）、' +
    'example（字符串，给出 1 句包含核心表达的实用英文迁移例句及中文译文）。';

  const userPrompt = `英文原句：${sentence.en}\n中文译文：${sentence.zh || '（无）'}`;
  const raw = await callChatCompletion(config, systemPrompt, userPrompt);

  try {
    const parsed = parseJsonSafe(raw);
    return {
      mode: 'live',
      expressions: Array.isArray(parsed.expressions) ? parsed.expressions : [],
      syntax: parsed.syntax || '',
      translationTip: parsed.translationTip || '',
      example: parsed.example || ''
    };
  } catch {
    return {
      mode: 'live',
      expressions: [],
      syntax: raw,
      translationTip: '',
      example: ''
    };
  }
}

export async function analyzeCorpusWithAI(sentences, metrics, config) {
  const sampleLines = sentences
    .slice(0, 25)
    .map((s) => `${s.seq}. ${s.en}`)
    .join('\n');
  const topWords = metrics.topWords
    .slice(0, 12)
    .map((w) => `${w.word}(${w.count})`)
    .join(', ');
  const topBigrams = metrics.topBigrams
    .slice(0, 8)
    .map((b) => b.phrase)
    .join(', ');

  const systemPrompt =
    '你是一位语料库语言学分析助手。请严格输出一个合法 JSON 对象，字段包括：' +
    'topic（字符串，一句话概括语料核心主题）、' +
    'register（字符串，说明语域风格、目标受众与口语/学术特征，60 字内）、' +
    'studyFocus（字符串数组，给出 3 条结合高频表达与句式特征的专业学习建议）。';

  const userPrompt =
    `语料指标：总词数 ${metrics.tokenCount}，词汇量 ${metrics.typeCount}，TTR ${(metrics.ttr * 100).toFixed(1)}%，平均句长 ${metrics.avgWordsPerSentence.toFixed(1)} 词。\n` +
    `高频实词：${topWords}\n核心搭配：${topBigrams}\n文本节选：\n${sampleLines}`;

  const raw = await callChatCompletion(config, systemPrompt, userPrompt);
  try {
    const parsed = parseJsonSafe(raw);
    return {
      mode: 'live',
      topic: parsed.topic || '',
      register: parsed.register || '',
      studyFocus: Array.isArray(parsed.studyFocus) ? parsed.studyFocus : []
    };
  } catch {
    return {
      mode: 'live',
      topic: raw,
      register: '',
      studyFocus: []
    };
  }
}

export function buildLocalPreviewSentenceAnalysis(sentence) {
  const words = (sentence.en || '').match(/[A-Za-z]{6,}/g) || [];
  const picked = Array.from(new Set(words)).slice(0, 3);
  return {
    mode: 'preview',
    expressions:
      picked.length > 0
        ? picked.map((w) => `${w}：句中核心实词，可在语境检索页反查其在全篇的共现搭配`)
        : ['请配置 DeepSeek API 密钥以获取模型实时拆解的固定搭配与词义解析'],
    syntax: `本句英文共 ${(sentence.en || '').trim().split(/\s+/).filter(Boolean).length} 词，由 ${sentence.mergedCount} 条原始字幕重组而成，保留了完整的主谓语序与语义停顿。`,
    translationTip:
      '当前展示为本地结构化示例视图。在右上角“AI 接口”填入 DeepSeek API 密钥后，可实时生成逐句翻译策略点评与迁移造句。',
    example: `原句回顾：${sentence.en}`
  };
}

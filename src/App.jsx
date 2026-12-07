import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Descriptions,
  Drawer,
  Empty,
  Input,
  Modal,
  Segmented,
  Select,
  Slider,
  Spin,
  Switch,
  Table,
  Tooltip,
  Upload,
  message
} from 'antd';
import {
  ApiOutlined,
  CopyOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EyeOutlined,
  FileTextOutlined,
  InboxOutlined,
  PauseCircleOutlined,
  SearchOutlined,
  SoundOutlined,
  StarFilled,
  StarOutlined,
  ThunderboltOutlined
} from '@ant-design/icons';
import { SAMPLE_SUBTITLES } from './data/sampleSubtitles.js';
import {
  analyzeCorpus,
  exportAsAnkiCsv,
  exportAsCleanSrt,
  exportAsClozeSheet,
  exportAsStudyText,
  formatMsShort,
  generateClozeItems,
  parseSubtitleText,
  processSubtitles,
  searchConcordance
} from './utils/srtProcessor.js';
import {
  DEFAULT_AI_CONFIG,
  analyzeCorpusWithAI,
  analyzeSentenceWithAI,
  buildLocalPreviewSentenceAnalysis,
  loadAiConfig,
  saveAiConfig
} from './utils/aiService.js';

const FAVORITES_KEY = 'sublens_favorites_v1';

function loadFavorites() {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function triggerDownload(content, filename, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function renderRawWithStrikes(rawText, removedItems) {
  if (!removedItems || removedItems.length === 0) return rawText;
  const unique = Array.from(new Set(removedItems.filter(Boolean))).sort((a, b) => b.length - a.length);
  if (unique.length === 0) return rawText;
  const pattern = new RegExp(
    `(${unique.map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`,
    'g'
  );
  const parts = rawText.split(pattern);
  return parts.map((part, idx) =>
    unique.includes(part) ? (
      <span key={idx} className="noise-strike">
        {part}
      </span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export default function App() {
  const [messageApi, contextHolder] = message.useMessage();
  const [activeNav, setActiveNav] = useState('clean');
  const [selectedSampleKey, setSelectedSampleKey] = useState(SAMPLE_SUBTITLES[0].key);

  const [files, setFiles] = useState(() => {
    const first = SAMPLE_SUBTITLES[0];
    return [
      {
        id: first.key,
        fileName: first.fileName,
        cues: parseSubtitleText(first.content, first.fileName)
      }
    ];
  });

  // 清洗规则
  const [removeNoise, setRemoveNoise] = useState(true);
  const [removeTags, setRemoveTags] = useState(true);
  const [mergeFragments, setMergeFragments] = useState(true);
  const [maxGapSec, setMaxGapSec] = useState(2.2);
  const [showTimecode, setShowTimecode] = useState(true);
  const [cleanViewMode, setCleanViewMode] = useState('bilingual');
  const [filterText, setFilterText] = useState('');

  // 语境检索
  const [kwicQuery, setKwicQuery] = useState('language');
  const [kwicScope, setKwicScope] = useState('en');
  const [kwicRegex, setKwicRegex] = useState(false);
  const [kwicWholeWord, setKwicWholeWord] = useState(true);

  // 高频统计与自定义停用词
  const [customStopwordsInput, setCustomStopwordsInput] = useState('');

  // 精听挖空与语音朗读
  const [clozeDensity, setClozeDensity] = useState(22);
  const [clozeAnswers, setClozeAnswers] = useState({});
  const [clozeChecked, setClozeChecked] = useState(false);
  const [clozeRevealAll, setClozeRevealAll] = useState(false);
  const [speechRate, setSpeechRate] = useState(1.0);
  const [speakingSeq, setSpeakingSeq] = useState(null);

  // 收藏夹
  const [favorites, setFavorites] = useState(loadFavorites);
  const [favDrawerOpen, setFavDrawerOpen] = useState(false);

  // 粘贴字幕弹窗
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [pasteFileName, setPasteFileName] = useState('自定义粘贴字幕.srt');
  const [pasteContent, setPasteContent] = useState('');

  // 导出与语境抽屉
  const [exportDrawerOpen, setExportDrawerOpen] = useState(false);
  const [contextSentenceSeq, setContextSentenceSeq] = useState(null);

  // AI 接口配置与分析结果
  const [aiConfig, setAiConfig] = useState(loadAiConfig);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiDraft, setAiDraft] = useState(loadAiConfig);
  const [aiSentenceMap, setAiSentenceMap] = useState({});
  const [aiSentenceLoading, setAiSentenceLoading] = useState(false);
  const [aiCorpusSummary, setAiCorpusSummary] = useState(null);
  const [aiCorpusLoading, setAiCorpusLoading] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
    } catch {
      // ignore
    }
  }, [favorites]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const hasAiKey = Boolean((aiConfig.apiKey || '').trim());

  const allRawCues = useMemo(() => files.flatMap((f) => f.cues), [files]);

  const { sentences, stats } = useMemo(
    () =>
      processSubtitles(allRawCues, {
        removeNoise,
        removeTags,
        mergeFragments,
        maxGapMs: Math.round(maxGapSec * 1000)
      }),
    [allRawCues, removeNoise, removeTags, mergeFragments, maxGapSec]
  );

  const corpusMetrics = useMemo(() => {
    const extra = customStopwordsInput
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return analyzeCorpus(sentences, extra);
  }, [sentences, customStopwordsInput]);

  const filteredSentences = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return sentences;
    return sentences.filter(
      (s) => (s.en || '').toLowerCase().includes(q) || (s.zh || '').toLowerCase().includes(q)
    );
  }, [sentences, filterText]);

  const kwicResult = useMemo(
    () =>
      searchConcordance(sentences, kwicQuery, {
        scope: kwicScope,
        useRegex: kwicRegex,
        wholeWord: kwicWholeWord
      }),
    [sentences, kwicQuery, kwicScope, kwicRegex, kwicWholeWord]
  );

  const clozeItems = useMemo(
    () => generateClozeItems(sentences, clozeDensity / 100),
    [sentences, clozeDensity]
  );

  const clozeScore = useMemo(() => {
    let total = 0;
    let correct = 0;
    for (const item of clozeItems) {
      for (const tok of item.tokens) {
        if (tok.type === 'blank') {
          total += 1;
          const userVal = (clozeAnswers[tok.id] || '').trim().toLowerCase();
          if (userVal && userVal === tok.answer.toLowerCase()) {
            correct += 1;
          }
        }
      }
    }
    return { total, correct };
  }, [clozeItems, clozeAnswers]);

  const favoriteKeySet = useMemo(() => new Set(favorites.map((f) => f.en)), [favorites]);

  const speakSentence = (seq, text) => {
    if (typeof window === 'undefined' || !window.speechSynthesis) {
      messageApi.warning('当前浏览器不支持原生语音合成朗读');
      return;
    }
    if (speakingSeq === seq) {
      window.speechSynthesis.cancel();
      setSpeakingSeq(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'en-US';
    utter.rate = speechRate;
    utter.onend = () => setSpeakingSeq(null);
    utter.onerror = () => setSpeakingSeq(null);
    setSpeakingSeq(seq);
    window.speechSynthesis.speak(utter);
  };

  const toggleFavorite = (sentence) => {
    const exists = favoriteKeySet.has(sentence.en);
    if (exists) {
      setFavorites((prev) => prev.filter((item) => item.en !== sentence.en));
      messageApi.info('已从收藏本移除');
    } else {
      setFavorites((prev) => [
        {
          id: `${Date.now()}-${sentence.seq}`,
          en: sentence.en,
          zh: sentence.zh,
          startMs: sentence.startMs,
          endMs: sentence.endMs,
          fileName: sentence.fileName
        },
        ...prev
      ]);
      messageApi.success('已加入例句收藏本');
    }
  };

  const handleSampleChange = (key) => {
    setSelectedSampleKey(key);
    setClozeAnswers({});
    setClozeChecked(false);
    setClozeRevealAll(false);
    setAiCorpusSummary(null);

    if (key === '__all__') {
      const mergedFiles = SAMPLE_SUBTITLES.map((s) => ({
        id: s.key,
        fileName: s.fileName,
        cues: parseSubtitleText(s.content, s.fileName)
      }));
      setFiles(mergedFiles);
      setKwicQuery('language');
      messageApi.success('已联合加载全部 3 份示例字幕语料');
      return;
    }

    const target = SAMPLE_SUBTITLES.find((s) => s.key === key);
    if (!target) return;
    const parsed = parseSubtitleText(target.content, target.fileName);
    setFiles([{ id: target.key, fileName: target.fileName, cues: parsed }]);
    setKwicQuery(
      key === 'cinema-cross-cultural'
        ? 'translation'
        : key === 'lecture-ai-corpus'
          ? 'corpus'
          : 'language'
    );
    messageApi.success(`已切换语料：${target.fileName}`);
  };

  const handleFileUpload = (file) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = String(e.target?.result || '');
      const parsed = parseSubtitleText(text, file.name);
      if (parsed.length === 0) {
        messageApi.error(`未在 ${file.name} 中识别到有效的字幕文本`);
        return;
      }
      setFiles((prev) => {
        const isAllBuiltin = prev.every((item) =>
          SAMPLE_SUBTITLES.some((s) => s.key === item.id)
        );
        const nextList = isAllBuiltin ? [] : prev.filter((item) => item.fileName !== file.name);
        return [...nextList, { id: `${file.name}-${Date.now()}`, fileName: file.name, cues: parsed }];
      });
      setSelectedSampleKey(undefined);
      setClozeAnswers({});
      setClozeChecked(false);
      setAiCorpusSummary(null);
      messageApi.success(`已导入 ${file.name}，解析 ${parsed.length} 条记录`);
    };
    reader.readAsText(file, 'utf-8');
    return false;
  };

  const handlePasteImport = () => {
    const trimmed = pasteContent.trim();
    if (!trimmed) {
      messageApi.warning('请先粘贴字幕或双语文本内容');
      return;
    }
    const name = pasteFileName.trim() || '自定义粘贴字幕.srt';
    const parsed = parseSubtitleText(trimmed, name);
    if (parsed.length === 0) {
      messageApi.error('未能解析到有效文本行');
      return;
    }
    setFiles((prev) => {
      const isAllBuiltin = prev.every((item) =>
        SAMPLE_SUBTITLES.some((s) => s.key === item.id)
      );
      const nextList = isAllBuiltin ? [] : prev.filter((item) => item.fileName !== name);
      return [...nextList, { id: `paste-${Date.now()}`, fileName: name, cues: parsed }];
    });
    setSelectedSampleKey(undefined);
    setPasteModalOpen(false);
    setPasteContent('');
    setAiCorpusSummary(null);
    messageApi.success(`已解析粘贴文本，共 ${parsed.length} 条`);
  };

  const handleRemoveFile = (id) => {
    setFiles((prev) => prev.filter((f) => f.id !== id));
    setAiCorpusSummary(null);
  };

  const handleCopyText = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      messageApi.success('已复制到剪贴板');
    } catch {
      messageApi.info('请手动选中文本复制');
    }
  };

  const jumpToKwic = (term) => {
    setKwicScope('en');
    setKwicRegex(false);
    setKwicWholeWord(!term.includes(' '));
    setKwicQuery(term);
    setActiveNav('kwic');
  };

  const handleRunSentenceAI = async (sentence, usePreviewIfNoKey = false) => {
    if (!hasAiKey) {
      if (usePreviewIfNoKey) {
        setAiSentenceMap((prev) => ({
          ...prev,
          [sentence.id]: buildLocalPreviewSentenceAnalysis(sentence)
        }));
        return;
      }
      setAiDraft(aiConfig);
      setAiModalOpen(true);
      messageApi.info('请先填入 DeepSeek API 密钥以开启实时 AI 精讲');
      return;
    }
    setAiSentenceLoading(true);
    try {
      const result = await analyzeSentenceWithAI(sentence, aiConfig);
      setAiSentenceMap((prev) => ({ ...prev, [sentence.id]: result }));
    } catch (err) {
      messageApi.error(err.message || 'AI 解析请求失败，请检查密钥与网络');
    } finally {
      setAiSentenceLoading(false);
    }
  };

  const handleRunCorpusAI = async () => {
    if (!hasAiKey) {
      setAiDraft(aiConfig);
      setAiModalOpen(true);
      messageApi.info('请先在 AI 接口配置中填写 DeepSeek API 密钥');
      return;
    }
    setAiCorpusLoading(true);
    try {
      const res = await analyzeCorpusWithAI(sentences, corpusMetrics, aiConfig);
      setAiCorpusSummary(res);
    } catch (err) {
      messageApi.error(err.message || 'AI 语料综述生成失败');
    } finally {
      setAiCorpusLoading(false);
    }
  };

  const handleSaveAiConfig = () => {
    const next = {
      baseUrl: (aiDraft.baseUrl || DEFAULT_AI_CONFIG.baseUrl).trim(),
      model: (aiDraft.model || DEFAULT_AI_CONFIG.model).trim(),
      apiKey: (aiDraft.apiKey || '').trim()
    };
    setAiConfig(next);
    saveAiConfig(next);
    setAiModalOpen(false);
    messageApi.success(next.apiKey ? 'AI 接口配置已保存至本机浏览器' : '已清除本地 API 密钥');
  };

  const baseExportName = useMemo(() => {
    if (files.length === 1) {
      return files[0].fileName.replace(/\.(srt|vtt|txt)$/i, '');
    }
    return '双语字幕合并语料';
  }, [files]);

  const contextPair = useMemo(() => {
    if (contextSentenceSeq == null) return null;
    const idx = sentences.findIndex((s) => s.seq === contextSentenceSeq);
    if (idx === -1) return null;
    return {
      prev: idx > 0 ? sentences[idx - 1] : null,
      current: sentences[idx],
      next: idx < sentences.length - 1 ? sentences[idx + 1] : null
    };
  }, [contextSentenceSeq, sentences]);

  const kwicColumns = [
    {
      title: '时间轴',
      dataIndex: 'timeLabel',
      width: 118,
      render: (val) => <span className="tabular">{val}</span>
    },
    {
      title: '左语境',
      dataIndex: 'left',
      align: 'right',
      render: (val) => <div className="kwic-left">{val}</div>
    },
    {
      title: '关键词',
      dataIndex: 'match',
      align: 'center',
      width: 132,
      render: (val) => <span className="kwic-hit">{val}</span>
    },
    {
      title: '右语境',
      dataIndex: 'right',
      render: (val) => <div className="kwic-right">{val}</div>
    },
    {
      title: '对照译文',
      dataIndex: 'translation',
      width: 230
    },
    {
      title: '详情',
      key: 'action',
      width: 72,
      align: 'center',
      render: (_, record) => (
        <Button type="link" size="small" onClick={() => setContextSentenceSeq(record.seq)}>
          查看
        </Button>
      )
    }
  ];

  const maxWordCount = corpusMetrics.topWords[0]?.count || 1;
  const wordColumns = [
    {
      title: '排名',
      dataIndex: 'rank',
      width: 56,
      render: (val) => <span className="tabular">{val}</span>
    },
    {
      title: '实词',
      dataIndex: 'word',
      render: (val) => <strong>{val}</strong>
    },
    {
      title: '频次与占比',
      dataIndex: 'count',
      width: 160,
      render: (val) => (
        <div className="freq-bar-wrap">
          <span className="tabular" style={{ width: 26 }}>
            {val}
          </span>
          <div className="freq-bar-track">
            <div
              className="freq-bar-fill"
              style={{ width: `${Math.max(8, Math.round((val / maxWordCount) * 100))}%` }}
            />
          </div>
        </div>
      )
    },
    {
      title: '操作',
      key: 'jump',
      width: 78,
      align: 'right',
      render: (_, record) => (
        <Button type="link" size="small" onClick={() => jumpToKwic(record.word)}>
          查例句
        </Button>
      )
    }
  ];

  const bigramColumns = [
    {
      title: '排名',
      dataIndex: 'rank',
      width: 56,
      render: (val) => <span className="tabular">{val}</span>
    },
    {
      title: '二元搭配',
      dataIndex: 'phrase',
      render: (val) => <strong>{val}</strong>
    },
    {
      title: '共现',
      dataIndex: 'count',
      width: 64,
      render: (val) => <span className="tabular">{val}</span>
    },
    {
      title: 'PMI 强度',
      dataIndex: 'pmi',
      width: 84,
      render: (val) => <span className="tabular">{val.toFixed(2)}</span>
    },
    {
      title: '操作',
      key: 'jump',
      width: 78,
      align: 'right',
      render: (_, record) => (
        <Button type="link" size="small" onClick={() => jumpToKwic(record.phrase)}>
          查例句
        </Button>
      )
    }
  ];

  const maxBucket = Math.max(1, ...corpusMetrics.lengthBuckets.map((b) => b.count));

  return (
    <div className="app-shell">
      {contextHolder}

      <header className="app-header">
        <div className="brand-group">
          <svg className="brand-mark" viewBox="0 0 28 28" fill="none" aria-hidden="true">
            <rect width="28" height="28" rx="6" fill="#0F172A" />
            <rect x="6" y="9" width="16" height="2.6" rx="1.3" fill="#FFFFFF" />
            <rect x="6" y="14.5" width="11" height="2.6" rx="1.3" fill="#93C5FD" />
            <circle cx="20.5" cy="15.8" r="1.8" fill="#FEF08A" />
          </svg>
          <h1 className="brand-title">译影语境</h1>
        </div>

        <nav className="header-nav" aria-label="功能视图切换">
          <Segmented
            value={activeNav}
            onChange={setActiveNav}
            options={[
              { label: '字幕清洗', value: 'clean' },
              { label: '语境检索', value: 'kwic' },
              { label: '高频词与搭配', value: 'stats' },
              { label: '精听与导出', value: 'cloze' }
            ]}
          />
        </nav>

        <div className="header-actions">
          <Select
            className="sample-select"
            value={selectedSampleKey}
            placeholder="切换示例语料"
            onChange={handleSampleChange}
            options={[
              ...SAMPLE_SUBTITLES.map((s) => ({ label: s.label, value: s.key })),
              { label: '合并全部 3 份示例（多文件）', value: '__all__' }
            ]}
          />
          <Button
            icon={favorites.length > 0 ? <StarFilled style={{ color: '#D97706' }} /> : <StarOutlined />}
            onClick={() => setFavDrawerOpen(true)}
          >
            收藏{favorites.length > 0 ? ` (${favorites.length})` : ''}
          </Button>
          <Button
            icon={<ApiOutlined />}
            onClick={() => {
              setAiDraft(aiConfig);
              setAiModalOpen(true);
            }}
          >
            {hasAiKey && <span className="ai-dot" />}
            AI 接口
          </Button>
        </div>
      </header>

      <div className="workspace-grid">
        <aside className="left-rail">
          <section className="rail-section">
            <div className="section-heading-row">
              <h2 className="section-heading">语料文件</h2>
              <Button
                type="link"
                size="small"
                icon={<FileTextOutlined />}
                style={{ padding: 0 }}
                onClick={() => setPasteModalOpen(true)}
              >
                粘贴文本
              </Button>
            </div>

            <div className="upload-dragger-compact">
              <Upload.Dragger
                accept=".srt,.vtt,.txt"
                multiple
                showUploadList={false}
                beforeUpload={handleFileUpload}
              >
                <p style={{ margin: '0 0 4px 0', color: '#1D4ED8', fontSize: 18 }}>
                  <InboxOutlined />
                </p>
                <p style={{ margin: 0, fontSize: 13, color: '#334155' }}>
                  拖入或点击上传 SRT / VTT 字幕
                </p>
              </Upload.Dragger>
            </div>

            {files.length > 0 && (
              <div className="file-list">
                {files.map((file) => (
                  <div key={file.id} className="file-row">
                    <span className="file-name" title={file.fileName}>
                      {file.fileName}
                    </span>
                    <span className="file-meta tabular">
                      {file.cues.length} 条
                      <Button
                        type="text"
                        size="small"
                        icon={<DeleteOutlined />}
                        aria-label={`移除 ${file.fileName}`}
                        onClick={() => handleRemoveFile(file.id)}
                      />
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rail-section">
            <h2 className="section-heading">清洗规则</h2>
            <div className="rule-list">
              <div className="rule-row">
                <span>清除环境音与舞台提示</span>
                <Switch size="small" checked={removeNoise} onChange={setRemoveNoise} />
              </div>
              <div className="rule-row">
                <span>清除样式标签与说话人</span>
                <Switch size="small" checked={removeTags} onChange={setRemoveTags} />
              </div>
              <div className="rule-row">
                <span>智能合并碎裂句段</span>
                <Switch size="small" checked={mergeFragments} onChange={setMergeFragments} />
              </div>
              {mergeFragments && (
                <div className="gap-slider-row">
                  <div className="gap-slider-header">
                    <span>允许最大间隔</span>
                    <span className="tabular">{maxGapSec.toFixed(1)} 秒</span>
                  </div>
                  <Slider
                    min={0.5}
                    max={4.0}
                    step={0.1}
                    value={maxGapSec}
                    onChange={setMaxGapSec}
                    tooltip={{ formatter: (v) => `${v} 秒` }}
                  />
                </div>
              )}
            </div>
          </section>

          <section className="rail-section">
            <h2 className="section-heading">当前统计</h2>
            <div className="metric-grid">
              <div className="metric-item">
                <span className="metric-value tabular">
                  {stats.sentenceCount}
                  <span style={{ fontSize: 13, fontWeight: 400, color: '#64748B' }}>
                    {' '}
                    / {stats.rawCueCount}
                  </span>
                </span>
                <span className="metric-label">成句数 / 原始条数</span>
              </div>
              <div className="metric-item">
                <span className="metric-value tabular">{stats.noiseRemovedCount}</span>
                <span className="metric-label">已清除噪声标签</span>
              </div>
              <div className="metric-item">
                <span className="metric-value tabular">{corpusMetrics.tokenCount}</span>
                <span className="metric-label">英文总词数</span>
              </div>
              <div className="metric-item">
                <span className="metric-value tabular">
                  {(corpusMetrics.ttr * 100).toFixed(1)}%
                </span>
                <span className="metric-label">词汇丰富度 TTR</span>
              </div>
            </div>
          </section>
        </aside>

        <main className="main-stage">
          {sentences.length === 0 ? (
            <div style={{ padding: '72px 24px' }}>
              <Empty description="尚未加载字幕文件，请在左侧上传、粘贴或在顶部切换示例字幕" />
            </div>
          ) : (
            <>
              {activeNav === 'clean' && (
                <>
                  <div className="stage-toolbar">
                    <div className="toolbar-left">
                      <Segmented
                        value={cleanViewMode}
                        onChange={setCleanViewMode}
                        options={[
                          { label: '双语对照', value: 'bilingual' },
                          { label: '清洗前后对比', value: 'diff' },
                          { label: '仅英文', value: 'en' },
                          { label: '仅中文', value: 'zh' }
                        ]}
                      />
                      <Input
                        allowClear
                        prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
                        placeholder="筛选当前句段"
                        value={filterText}
                        onChange={(e) => setFilterText(e.target.value)}
                        style={{ width: 190 }}
                      />
                    </div>
                    <div className="toolbar-right">
                      <label className="inline-switch-label">
                        <span>显示时间轴</span>
                        <Switch size="small" checked={showTimecode} onChange={setShowTimecode} />
                      </label>
                      <Button
                        type="primary"
                        icon={<DownloadOutlined />}
                        onClick={() => setExportDrawerOpen(true)}
                      >
                        导出文稿
                      </Button>
                    </div>
                  </div>

                  <div className="ledger-container">
                    {filteredSentences.length === 0 ? (
                      <div style={{ padding: '48px 0' }}>
                        <Empty description="当前筛选条件下没有匹配的句段" />
                      </div>
                    ) : cleanViewMode === 'diff' ? (
                      <>
                        <div className="diff-header">
                          <span>清洗前原始字幕片段</span>
                          <span>清洗与断句重组结果</span>
                        </div>
                        {filteredSentences.map((item) => (
                          <div key={item.id} className="diff-row">
                            <div className="diff-raw-col">
                              {item.rawCues.map((rc) => (
                                <div key={rc.id} className="raw-cue-block">
                                  <span className="raw-cue-time tabular">
                                    #{rc.rawIndex} {formatMsShort(rc.startMs)}
                                  </span>
                                  <span>
                                    {renderRawWithStrikes(
                                      rc.rawLines.join(' / '),
                                      item.removedItems
                                    )}
                                  </span>
                                </div>
                              ))}
                            </div>
                            <div className="diff-clean-col">
                              <div className="diff-clean-meta tabular">
                                <span>第 {item.seq} 句</span>
                                {showTimecode && (
                                  <span>
                                    {formatMsShort(item.startMs)} - {formatMsShort(item.endMs)}
                                  </span>
                                )}
                                {item.mergedCount > 1 && (
                                  <span className="row-merge-note">
                                    合并 {item.mergedCount} 条原字幕
                                  </span>
                                )}
                              </div>
                              {item.en && <p className="line-en">{item.en}</p>}
                              {item.zh && <p className="line-zh">{item.zh}</p>}
                            </div>
                          </div>
                        ))}
                      </>
                    ) : (
                      filteredSentences.map((item) => {
                        const isStarred = favoriteKeySet.has(item.en);
                        const isSpeaking = speakingSeq === item.seq;
                        return (
                          <div key={item.id} className="subtitle-row">
                            <div className="row-time tabular">
                              <span className="row-seq">#{String(item.seq).padStart(2, '0')}</span>
                              {showTimecode && (
                                <span>
                                  {formatMsShort(item.startMs)} - {formatMsShort(item.endMs)}
                                </span>
                              )}
                              {item.mergedCount > 1 && (
                                <span className="row-merge-note">合并 {item.mergedCount} 条</span>
                              )}
                            </div>

                            <div className="row-content">
                              {(cleanViewMode === 'bilingual' || cleanViewMode === 'en') &&
                                item.en && <p className="line-en">{item.en}</p>}
                              {(cleanViewMode === 'bilingual' || cleanViewMode === 'zh') &&
                                item.zh && <p className="line-zh">{item.zh}</p>}
                            </div>

                            <div className="row-actions">
                              {item.en && (
                                <Tooltip title={isSpeaking ? '停止朗读' : '朗读英文原句'}>
                                  <Button
                                    type="text"
                                    size="small"
                                    icon={
                                      isSpeaking ? (
                                        <PauseCircleOutlined style={{ color: '#1D4ED8' }} />
                                      ) : (
                                        <SoundOutlined />
                                      )
                                    }
                                    onClick={() => speakSentence(item.seq, item.en)}
                                  />
                                </Tooltip>
                              )}
                              <Tooltip title={isStarred ? '取消收藏' : '收藏到生词本'}>
                                <Button
                                  type="text"
                                  size="small"
                                  icon={
                                    isStarred ? (
                                      <StarFilled style={{ color: '#D97706' }} />
                                    ) : (
                                      <StarOutlined />
                                    )
                                  }
                                  onClick={() => toggleFavorite(item)}
                                />
                              </Tooltip>
                              <Tooltip title="复制句段">
                                <Button
                                  type="text"
                                  size="small"
                                  icon={<CopyOutlined />}
                                  onClick={() =>
                                    handleCopyText(
                                      cleanViewMode === 'en'
                                        ? item.en
                                        : cleanViewMode === 'zh'
                                          ? item.zh
                                          : `${item.en}\n${item.zh}`
                                    )
                                  }
                                />
                              </Tooltip>
                              <Tooltip title="语境详情与 AI 精讲">
                                <Button
                                  type="text"
                                  size="small"
                                  icon={<EyeOutlined />}
                                  onClick={() => setContextSentenceSeq(item.seq)}
                                />
                              </Tooltip>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              )}

              {activeNav === 'kwic' && (
                <>
                  <div className="kwic-bar">
                    <div className="kwic-controls">
                      <Input.Search
                        allowClear
                        placeholder="输入词组、中文词或正则表达式检索真实语境"
                        value={kwicQuery}
                        onChange={(e) => setKwicQuery(e.target.value)}
                        style={{ width: 320 }}
                      />
                      <Segmented
                        value={kwicScope}
                        onChange={setKwicScope}
                        options={[
                          { label: '检索英文', value: 'en' },
                          { label: '检索中文', value: 'zh' }
                        ]}
                      />
                      <label className="inline-switch-label">
                        <span>全词匹配</span>
                        <Switch
                          size="small"
                          checked={kwicWholeWord}
                          disabled={kwicRegex || kwicScope === 'zh'}
                          onChange={setKwicWholeWord}
                        />
                      </label>
                      <label className="inline-switch-label">
                        <span>正则模式</span>
                        <Switch size="small" checked={kwicRegex} onChange={setKwicRegex} />
                      </label>
                      <span className="tabular" style={{ fontSize: 13, color: '#64748B' }}>
                        命中 {kwicResult.hits.length} 处语境
                      </span>
                    </div>

                    {corpusMetrics.topWords.length > 0 && (
                      <div className="kwic-quick-terms">
                        <span>高频词直查：</span>
                        {corpusMetrics.topWords.slice(0, 8).map((w) => (
                          <button
                            key={w.word}
                            type="button"
                            className="kwic-term-link"
                            onClick={() => {
                              setKwicScope('en');
                              setKwicRegex(false);
                              setKwicWholeWord(true);
                              setKwicQuery(w.word);
                            }}
                          >
                            {w.word}
                          </button>
                        ))}
                      </div>
                    )}

                    {kwicResult.error && (
                      <div style={{ fontSize: 13, color: '#B91C1C' }}>{kwicResult.error}</div>
                    )}
                  </div>

                  {kwicResult.hits.length > 0 && (
                    <div className="dispersion-strip">
                      <div className="dispersion-header">
                        <span>关键词在语篇中的离散分布（点击刻度查看对应句段）</span>
                        <span className="tabular">
                          第 1 句 → 第 {sentences.length} 句
                        </span>
                      </div>
                      <svg
                        className="dispersion-svg"
                        viewBox="0 0 800 36"
                        preserveAspectRatio="none"
                        role="img"
                        aria-label="关键词离散分布图"
                      >
                        <rect x="0" y="16" width="800" height="4" rx="2" fill="#E2E8F0" />
                        {kwicResult.hits.map((hit) => {
                          const x = 10 + hit.positionRatio * 780;
                          return (
                            <rect
                              key={hit.key}
                              className="dispersion-tick"
                              x={x - 3}
                              y="4"
                              width="6"
                              height="28"
                              rx="2"
                              fill="#1D4ED8"
                              onClick={() => setContextSentenceSeq(hit.seq)}
                            >
                              <title>
                                第 {hit.seq} 句 ({hit.timeLabel}): {hit.sentence.en}
                              </title>
                            </rect>
                          );
                        })}
                      </svg>
                    </div>
                  )}

                  <div className="kwic-table-wrap">
                    <Table
                      size="small"
                      columns={kwicColumns}
                      dataSource={kwicResult.hits}
                      pagination={{ pageSize: 12, hideOnSinglePage: true }}
                      locale={{ emptyText: '输入关键词后将在此展示左中右对齐的语境共现结果' }}
                      scroll={{ x: 760 }}
                    />
                  </div>
                </>
              )}

              {activeNav === 'stats' && (
                <>
                  <div className="stats-strip">
                    <div className="stats-cell">
                      <div className="stats-cell-num tabular">{corpusMetrics.tokenCount}</div>
                      <div className="stats-cell-label">总词数 Token</div>
                    </div>
                    <div className="stats-cell">
                      <div className="stats-cell-num tabular">{corpusMetrics.typeCount}</div>
                      <div className="stats-cell-label">不重复词形 Type</div>
                    </div>
                    <div className="stats-cell">
                      <div className="stats-cell-num tabular">
                        {(corpusMetrics.ttr * 100).toFixed(1)}%
                      </div>
                      <div className="stats-cell-label">词汇丰富度 TTR</div>
                    </div>
                    <div className="stats-cell">
                      <div className="stats-cell-num tabular">
                        {corpusMetrics.avgWordsPerSentence.toFixed(1)}
                      </div>
                      <div className="stats-cell-label">平均英文句长（词）</div>
                    </div>
                    <div className="stats-cell">
                      <div className="stats-cell-num tabular">
                        {corpusMetrics.fleschScore.toFixed(1)}
                      </div>
                      <div className="stats-cell-label">Flesch 可读性分</div>
                    </div>
                  </div>

                  <div className="distribution-row">
                    <div>
                      <h2 className="section-heading" style={{ marginBottom: 10 }}>
                        英文句长分布
                      </h2>
                      <div className="dist-bars">
                        {corpusMetrics.lengthBuckets.map((b) => (
                          <div key={b.label} className="dist-col">
                            <div className="dist-col-top">
                              <span>{b.label}</span>
                              <span className="tabular">{b.count} 句</span>
                            </div>
                            <div className="dist-track">
                              <div
                                className="dist-fill"
                                style={{
                                  width: `${b.count > 0 ? Math.max(10, Math.round((b.count / maxBucket) * 100)) : 0}%`
                                }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <Input
                        allowClear
                        placeholder="补充自定义停用词，逗号或空格分隔"
                        value={customStopwordsInput}
                        onChange={(e) => setCustomStopwordsInput(e.target.value)}
                      />
                      <div style={{ display: 'flex', gap: 8 }}>
                        <Button
                          type="primary"
                          icon={<ThunderboltOutlined />}
                          loading={aiCorpusLoading}
                          onClick={handleRunCorpusAI}
                        >
                          AI 语料综述
                        </Button>
                        <Button
                          icon={<DownloadOutlined />}
                          onClick={() => {
                            const csv =
                              '\uFEFFRank,Word,Count,SharePercent\n' +
                              corpusMetrics.topWords
                                .map(
                                  (w) => `${w.rank},"${w.word}",${w.count},${w.share.toFixed(2)}`
                                )
                                .join('\n');
                            triggerDownload(
                              csv,
                              `${baseExportName}_高频词表.csv`,
                              'text/csv;charset=utf-8'
                            );
                            messageApi.success('已导出高频词统计表');
                          }}
                        >
                          导出词频 CSV
                        </Button>
                      </div>
                    </div>
                  </div>

                  {aiCorpusSummary && (
                    <div className="ai-summary-panel">
                      <div className="ai-field-label">AI 语料综述（{aiConfig.model}）</div>
                      <p style={{ margin: '4px 0 6px 0', color: '#0F172A' }}>
                        <strong>主题概括：</strong>
                        {aiCorpusSummary.topic}
                      </p>
                      {aiCorpusSummary.register && (
                        <p style={{ margin: '0 0 6px 0', color: '#475569' }}>
                          <strong>语域特征：</strong>
                          {aiCorpusSummary.register}
                        </p>
                      )}
                      {aiCorpusSummary.studyFocus?.length > 0 && (
                        <ul className="ai-list">
                          {aiCorpusSummary.studyFocus.map((tip, i) => (
                            <li key={i}>{tip}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  <div className="stats-split">
                    <div className="stats-pane">
                      <h2 className="section-heading">高频实词排行</h2>
                      <Table
                        size="small"
                        columns={wordColumns}
                        dataSource={corpusMetrics.topWords}
                        pagination={{ pageSize: 10, hideOnSinglePage: true }}
                      />
                    </div>
                    <div className="stats-pane">
                      <h2 className="section-heading">高频二元搭配与 PMI 互信息</h2>
                      <Table
                        size="small"
                        columns={bigramColumns}
                        dataSource={corpusMetrics.topBigrams}
                        pagination={{ pageSize: 10, hideOnSinglePage: true }}
                        locale={{ emptyText: '语料较短，可切换“合并全部 3 份示例”查看更多重复搭配' }}
                      />
                    </div>
                  </div>
                </>
              )}

              {activeNav === 'cloze' && (
                <>
                  <div className="stage-toolbar">
                    <div className="toolbar-left">
                      <span style={{ fontSize: 13, color: '#475569' }}>挖空密度</span>
                      <div style={{ width: 110 }}>
                        <Slider
                          min={10}
                          max={40}
                          step={4}
                          value={clozeDensity}
                          onChange={(val) => {
                            setClozeDensity(val);
                            setClozeChecked(false);
                          }}
                          tooltip={{ formatter: (v) => `${v}%` }}
                        />
                      </div>
                      <span className="tabular" style={{ fontSize: 13, color: '#475569' }}>
                        {clozeDensity}%
                      </span>
                      <Select
                        size="small"
                        value={speechRate}
                        onChange={setSpeechRate}
                        style={{ width: 96 }}
                        options={[
                          { label: '0.75x 慢速', value: 0.75 },
                          { label: '1.0x 原速', value: 1.0 },
                          { label: '1.25x 较快', value: 1.25 }
                        ]}
                      />
                      {clozeChecked && (
                        <span
                          className="tabular"
                          style={{ fontSize: 14, fontWeight: 600, color: '#1D4ED8' }}
                        >
                          核对结果：{clozeScore.correct} / {clozeScore.total} 空正确
                        </span>
                      )}
                    </div>

                    <div className="toolbar-right">
                      <Button onClick={() => setClozeChecked(true)}>核对答案</Button>
                      <Button onClick={() => setClozeRevealAll((v) => !v)}>
                        {clozeRevealAll ? '隐藏参考答案' : '显示参考答案'}
                      </Button>
                      <Button
                        onClick={() => {
                          setClozeAnswers({});
                          setClozeChecked(false);
                          setClozeRevealAll(false);
                        }}
                      >
                        清空作答
                      </Button>
                      <Button
                        type="primary"
                        icon={<DownloadOutlined />}
                        onClick={() => {
                          triggerDownload(
                            exportAsClozeSheet(clozeItems),
                            `${baseExportName}_挖空精听练习稿.txt`
                          );
                          messageApi.success('已导出挖空精听练习稿');
                        }}
                      >
                        导出练习稿
                      </Button>
                    </div>
                  </div>

                  <div className="cloze-list">
                    {clozeItems.map((item) => {
                      const isSpeaking = speakingSeq === item.seq;
                      return (
                        <div key={item.seq} className="cloze-item">
                          <div className="cloze-item-top">
                            <div className="diff-clean-meta tabular" style={{ marginBottom: 0 }}>
                              <span>第 {item.seq} 句</span>
                              <span>{item.timeLabel}</span>
                            </div>
                            <Button
                              size="small"
                              type={isSpeaking ? 'primary' : 'default'}
                              ghost={isSpeaking}
                              icon={isSpeaking ? <PauseCircleOutlined /> : <SoundOutlined />}
                              onClick={() => speakSentence(item.seq, item.en)}
                            >
                              {isSpeaking ? '停止朗读' : '朗读听写'}
                            </Button>
                          </div>

                          <div className="cloze-line">
                            {item.tokens.map((tok, tIdx) => {
                              if (tok.type === 'text') {
                                return <React.Fragment key={tIdx}>{tok.value}</React.Fragment>;
                              }
                              const val = clozeAnswers[tok.id] || '';
                              const isCorrect =
                                val.trim().toLowerCase() === tok.answer.toLowerCase();
                              const statusCls = clozeChecked
                                ? isCorrect
                                  ? 'cloze-input-ok'
                                  : 'cloze-input-err'
                                : '';
                              return (
                                <span key={tok.id} className="cloze-blank-wrap">
                                  <Input
                                    size="small"
                                    className={`cloze-input ${statusCls}`}
                                    style={{
                                      width: Math.max(
                                        76,
                                        Math.min(168, tok.answer.length * 10 + 26)
                                      )
                                    }}
                                    placeholder={`${tok.answer[0]}...`}
                                    value={val}
                                    onChange={(e) => {
                                      setClozeAnswers((prev) => ({
                                        ...prev,
                                        [tok.id]: e.target.value
                                      }));
                                    }}
                                  />
                                  {(clozeRevealAll || (clozeChecked && !isCorrect)) && (
                                    <span className="cloze-answer-hint">{tok.answer}</span>
                                  )}
                                </span>
                              );
                            })}
                          </div>
                          {item.zh && <p className="line-zh">{item.zh}</p>}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </>
          )}
        </main>
      </div>

      {/* 粘贴字幕弹窗 */}
      <Modal
        title="直接粘贴字幕或双语文本"
        open={pasteModalOpen}
        onCancel={() => setPasteModalOpen(false)}
        onOk={handlePasteImport}
        okText="解析并导入"
        cancelText="取消"
        width={580}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 8 }}>
          <Input
            addonBefore="语料名称"
            value={pasteFileName}
            onChange={(e) => setPasteFileName(e.target.value)}
            placeholder="例如：TED_Clip.srt"
          />
          <Input.TextArea
            rows={10}
            value={pasteContent}
            onChange={(e) => setPasteContent(e.target.value)}
            placeholder="粘贴标准 SRT / VTT 字幕内容，或直接粘贴中英双语段落文本..."
          />
        </div>
      </Modal>

      {/* AI 接口配置弹窗 */}
      <Modal
        title="配置 DeepSeek / OpenAI 兼容接口"
        open={aiModalOpen}
        onCancel={() => setAiModalOpen(false)}
        onOk={handleSaveAiConfig}
        okText="保存配置"
        cancelText="取消"
        width={520}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 8 }}>
          <Alert
            type="info"
            showIcon
            message="密钥仅保存在你当前浏览器的本地存储中，不会上传至任何第三方服务器，也无需写入源码。"
          />
          <div>
            <div className="ai-field-label">API Base URL</div>
            <Input
              value={aiDraft.baseUrl}
              onChange={(e) => setAiDraft((d) => ({ ...d, baseUrl: e.target.value }))}
              placeholder="https://api.deepseek.com"
            />
          </div>
          <div>
            <div className="ai-field-label">模型名称</div>
            <Input
              value={aiDraft.model}
              onChange={(e) => setAiDraft((d) => ({ ...d, model: e.target.value }))}
              placeholder="deepseek-chat"
            />
          </div>
          <div>
            <div className="ai-field-label">API Key</div>
            <Input.Password
              value={aiDraft.apiKey}
              onChange={(e) => setAiDraft((d) => ({ ...d, apiKey: e.target.value }))}
              placeholder="sk-..."
            />
          </div>
          {aiDraft.apiKey && (
            <div>
              <Button
                size="small"
                danger
                onClick={() => setAiDraft((d) => ({ ...d, apiKey: '' }))}
              >
                清空密钥
              </Button>
            </div>
          )}
        </div>
      </Modal>

      {/* 导出文稿抽屉 */}
      <Drawer
        title="导出清洗与学习文稿"
        open={exportDrawerOpen}
        onClose={() => setExportDrawerOpen(false)}
        width={420}
      >
        <div className="export-list">
          <div className="export-row">
            <div>
              <div className="export-title">双语精读文稿（TXT）</div>
              <div className="export-meta">包含完整重组后的中英对照句段</div>
            </div>
            <Button
              type="primary"
              size="small"
              onClick={() => {
                triggerDownload(
                  exportAsStudyText(sentences, 'bilingual', showTimecode),
                  `${baseExportName}_双语精读.txt`
                );
                messageApi.success('已导出双语精读文稿');
              }}
            >
              下载
            </Button>
          </div>

          <div className="export-row">
            <div>
              <div className="export-title">纯英文文本（TXT）</div>
              <div className="export-meta">便于继续做语料库统计或跟读打印</div>
            </div>
            <Button
              size="small"
              onClick={() => {
                triggerDownload(
                  exportAsStudyText(sentences, 'en', showTimecode),
                  `${baseExportName}_纯英文.txt`
                );
                messageApi.success('已导出纯英文文本');
              }}
            >
              下载
            </Button>
          </div>

          <div className="export-row">
            <div>
              <div className="export-title">清洗合并后的标准字幕（SRT）</div>
              <div className="export-meta">保留准确起止时间轴，可直接导回播放器</div>
            </div>
            <Button
              size="small"
              onClick={() => {
                triggerDownload(
                  exportAsCleanSrt(sentences, 'bilingual'),
                  `${baseExportName}_已清洗.srt`
                );
                messageApi.success('已导出标准 SRT 字幕');
              }}
            >
              下载
            </Button>
          </div>

          <div className="export-row">
            <div>
              <div className="export-title">Anki 记忆卡片表格（CSV）</div>
              <div className="export-meta">含英文正面、中文背面、时间轴与来源列</div>
            </div>
            <Button
              size="small"
              onClick={() => {
                triggerDownload(
                  exportAsAnkiCsv(sentences),
                  `${baseExportName}_Anki卡片.csv`,
                  'text/csv;charset=utf-8'
                );
                messageApi.success('已导出 Anki CSV 卡片');
              }}
            >
              下载
            </Button>
          </div>

          <div className="export-row">
            <div>
              <div className="export-title">挖空精听练习稿（TXT）</div>
              <div className="export-meta">按当前 {clozeDensity}% 挖空密度生成并附参考答案</div>
            </div>
            <Button
              size="small"
              onClick={() => {
                triggerDownload(
                  exportAsClozeSheet(clozeItems),
                  `${baseExportName}_挖空精听练习稿.txt`
                );
                messageApi.success('已导出挖空精听练习稿');
              }}
            >
              下载
            </Button>
          </div>
        </div>
      </Drawer>

      {/* 例句收藏本抽屉 */}
      <Drawer
        title={`例句收藏本（${favorites.length}）`}
        open={favDrawerOpen}
        onClose={() => setFavDrawerOpen(false)}
        width={460}
        extra={
          favorites.length > 0 && (
            <Button
              type="primary"
              size="small"
              icon={<DownloadOutlined />}
              onClick={() => {
                triggerDownload(
                  exportAsAnkiCsv(favorites),
                  '收藏例句_Anki卡片.csv',
                  'text/csv;charset=utf-8'
                );
                messageApi.success('已将收藏例句导出为 Anki CSV');
              }}
            >
              导出 Anki
            </Button>
          )
        }
      >
        {favorites.length === 0 ? (
          <Empty description="在双语对照页点击星标即可收藏重点例句" />
        ) : (
          favorites.map((item) => (
            <div key={item.id} className="context-block">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 4
                }}
              >
                <span className="raw-cue-time tabular">
                  {item.fileName} · {formatMsShort(item.startMs)}
                </span>
                <Button
                  type="text"
                  size="small"
                  icon={<DeleteOutlined />}
                  onClick={() => setFavorites((prev) => prev.filter((f) => f.id !== item.id))}
                />
              </div>
              <p className="line-en" style={{ fontSize: 15 }}>
                {item.en}
              </p>
              <p className="line-zh">{item.zh}</p>
            </div>
          ))
        )}
      </Drawer>

      {/* 语境详情与 AI 精讲抽屉 */}
      <Drawer
        title={contextPair ? `第 ${contextPair.current.seq} 句语境与 AI 精讲` : '语境详情'}
        open={contextPair !== null}
        onClose={() => setContextSentenceSeq(null)}
        width={520}
      >
        {contextPair && (
          <>
            <Descriptions
              column={2}
              size="small"
              bordered
              style={{ marginBottom: 18 }}
              items={[
                {
                  key: 'file',
                  label: '来源文件',
                  children: contextPair.current.fileName,
                  span: 2
                },
                {
                  key: 'time',
                  label: '时间轴',
                  children: (
                    <span className="tabular">
                      {formatMsShort(contextPair.current.startMs)} -{' '}
                      {formatMsShort(contextPair.current.endMs)}
                    </span>
                  )
                },
                {
                  key: 'merged',
                  label: '重组情况',
                  children: `${contextPair.current.mergedCount} 条合并`
                }
              ]}
            />

            <h3 className="section-heading">上下文语境</h3>
            {contextPair.prev && (
              <div className="context-block">
                <p className="line-en" style={{ color: '#475569', fontSize: 14 }}>
                  {contextPair.prev.en}
                </p>
                <p className="line-zh" style={{ fontSize: 13 }}>
                  {contextPair.prev.zh}
                </p>
              </div>
            )}
            <div className="context-block-active">
              <p className="line-en">{contextPair.current.en}</p>
              <p className="line-zh">{contextPair.current.zh}</p>
            </div>
            {contextPair.next && (
              <div className="context-block">
                <p className="line-en" style={{ color: '#475569', fontSize: 14 }}>
                  {contextPair.next.en}
                </p>
                <p className="line-zh" style={{ fontSize: 13 }}>
                  {contextPair.next.zh}
                </p>
              </div>
            )}

            <div className="ai-section">
              <div className="section-heading-row">
                <h3 className="section-heading">AI 逐句语言精讲</h3>
                <div style={{ display: 'flex', gap: 8 }}>
                  {!hasAiKey && (
                    <Button
                      size="small"
                      onClick={() => handleRunSentenceAI(contextPair.current, true)}
                    >
                      预览解析格式
                    </Button>
                  )}
                  <Button
                    type="primary"
                    size="small"
                    icon={<ThunderboltOutlined />}
                    loading={aiSentenceLoading}
                    onClick={() => handleRunSentenceAI(contextPair.current, false)}
                  >
                    {hasAiKey ? '生成 AI 精讲' : '配置密钥并解析'}
                  </Button>
                </div>
              </div>

              {aiSentenceLoading && (
                <div style={{ padding: '16px 0', textAlign: 'center' }}>
                  <Spin size="small" /> <span style={{ marginLeft: 8 }}>正在调用模型解析中…</span>
                </div>
              )}

              {!aiSentenceLoading && aiSentenceMap[contextPair.current.id] && (
                <div className="ai-result-block">
                  {aiSentenceMap[contextPair.current.id].mode === 'preview' && (
                    <div style={{ fontSize: 12, color: '#B45309' }}>
                      本地格式预览（在右上角配置 DeepSeek API 密钥后可对任意句段实时深度精讲）
                    </div>
                  )}
                  {aiSentenceMap[contextPair.current.id].expressions?.length > 0 && (
                    <div>
                      <div className="ai-field-label">地道表达与核心词</div>
                      <ul className="ai-list">
                        {aiSentenceMap[contextPair.current.id].expressions.map((exp, idx) => (
                          <li key={idx}>{exp}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {aiSentenceMap[contextPair.current.id].syntax && (
                    <div>
                      <div className="ai-field-label">句法结构点评</div>
                      <div style={{ color: '#334155' }}>
                        {aiSentenceMap[contextPair.current.id].syntax}
                      </div>
                    </div>
                  )}
                  {aiSentenceMap[contextPair.current.id].translationTip && (
                    <div>
                      <div className="ai-field-label">翻译策略点评</div>
                      <div style={{ color: '#334155' }}>
                        {aiSentenceMap[contextPair.current.id].translationTip}
                      </div>
                    </div>
                  )}
                  {aiSentenceMap[contextPair.current.id].example && (
                    <div>
                      <div className="ai-field-label">迁移例句</div>
                      <div style={{ color: '#334155' }}>
                        {aiSentenceMap[contextPair.current.id].example}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <h3 className="section-heading" style={{ marginTop: 22 }}>
              对应的清洗前原始字幕
            </h3>
            {contextPair.current.rawCues.map((rc) => (
              <div key={rc.id} className="context-block">
                <div className="raw-cue-time tabular">
                  原始第 {rc.rawIndex} 条 · {formatMsShort(rc.startMs)} - {formatMsShort(rc.endMs)}
                </div>
                <div style={{ marginTop: 4, fontSize: 13, color: '#334155' }}>
                  {renderRawWithStrikes(
                    rc.rawLines.join('\n'),
                    contextPair.current.removedItems
                  )}
                </div>
              </div>
            ))}
          </>
        )}
      </Drawer>
    </div>
  );
}

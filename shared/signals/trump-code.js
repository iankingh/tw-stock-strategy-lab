import { EXTERNAL_SIGNAL_DISCLAIMER, EXTERNAL_SIGNAL_LINKS } from './sources.js';
import { round2, normalizeDateString } from './parse.js';

/**
 * 將任意方向關鍵字映射為標準多空偏向。
 * @param {unknown} value
 * @returns {{bias: 'BULL'|'BEAR'|'NEUTRAL'|'UNKNOWN', label: string}}
 */
function classifySignalDirection(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return { bias: 'UNKNOWN', label: '尚無訊號' };
  }
  const v = value.trim().toLowerCase();
  const tokens = v.split(/[\s/_|,-]+/).filter(Boolean);
  const hasToken = /** @param {string[]} list */ (list) => tokens.some((t) => list.includes(t));
  if (
    v.includes('bull') ||
    hasToken(['long', 'buy', 'up']) ||
    v.includes('positive') ||
    v.includes('看多') ||
    v.includes('偏多') ||
    v.includes('做多') ||
    v === '多' ||
    v === '漲'
  ) {
    return { bias: 'BULL', label: '偏多' };
  }
  if (
    v.includes('bear') ||
    hasToken(['short', 'sell', 'down']) ||
    v.includes('negative') ||
    v.includes('看空') ||
    v.includes('偏空') ||
    v.includes('做空') ||
    v === '空' ||
    v === '跌'
  ) {
    return { bias: 'BEAR', label: '偏空' };
  }
  if (
    v.includes('neutral') ||
    hasToken(['flat', 'hold', 'watch', 'wait', 'none']) ||
    v.includes('中立') ||
    v.includes('觀望') ||
    v.includes('持平')
  ) {
    return { bias: 'NEUTRAL', label: '中立觀望' };
  }
  return { bias: 'UNKNOWN', label: value.trim().slice(0, 24) };
}

/**
 * 解析信心指標（支援 0~1 小數、0~100 百分比、字串百分比或高中低等級）。
 * @param {unknown} rawConf
 * @returns {{confidence: number|null, confidenceLabel: string}}
 */
function parseConfidenceValue(rawConf) {
  if (typeof rawConf === 'number' && Number.isFinite(rawConf) && rawConf >= 0) {
    const pct = rawConf <= 1 && rawConf > 0 ? round2(rawConf * 100) : round2(Math.min(100, rawConf));
    return { confidence: pct, confidenceLabel: `${pct.toFixed(1)}%` };
  }
  if (typeof rawConf === 'string' && rawConf.trim()) {
    const str = rawConf.trim();
    const numMatch = /^(\d+(?:\.\d+)?)\s*%?$/.exec(str);
    if (numMatch) {
      const val = Number(numMatch[1]);
      if (Number.isFinite(val) && val >= 0) {
        const pct = !str.includes('%') && val <= 1 && val > 0 ? round2(val * 100) : round2(Math.min(100, val));
        return { confidence: pct, confidenceLabel: `${pct.toFixed(1)}%` };
      }
    }
    const lower = str.toLowerCase();
    if (lower === 'high' || str.includes('高')) return { confidence: null, confidenceLabel: '高' };
    if (lower === 'medium' || lower === 'mid' || str.includes('中')) return { confidence: null, confidenceLabel: '中' };
    if (lower === 'low' || str.includes('低')) return { confidence: null, confidenceLabel: '低' };
    return { confidence: null, confidenceLabel: str.slice(0, 16) };
  }
  return { confidence: null, confidenceLabel: '—' };
}

/**
 * 安全解析 Trump Code `daily_report.json`（容錯擷取日期、摘要／訊號方向與信心指標，格式變動或空值絕不拋錯）。
 * @param {unknown} raw
 * @returns {{
 *   available: boolean,
 *   date: string|null,
 *   bias: 'BULL'|'BEAR'|'NEUTRAL'|'UNKNOWN',
 *   direction: string,
 *   summary: string,
 *   confidence: number|null,
 *   confidenceLabel: string,
 *   signalCount: number,
 *   sourceUrl: string,
 *   disclaimer: string
 * }}
 */
export function parseTrumpCodeReport(raw) {
  const emptyResult = {
    available: false,
    date: null,
    bias: /** @type {'BULL'|'BEAR'|'NEUTRAL'|'UNKNOWN'} */ ('UNKNOWN'),
    direction: '',
    summary: '',
    confidence: null,
    confidenceLabel: '—',
    signalCount: 0,
    sourceUrl: EXTERNAL_SIGNAL_LINKS.trumpCode,
    disclaimer: EXTERNAL_SIGNAL_DISCLAIMER
  };

  /** @type {any} */
  let data = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return emptyResult;
    try {
      data = JSON.parse(trimmed);
    } catch {
      return emptyResult;
    }
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return emptyResult;
  }

  const dateCandidate =
    data.date ??
    data.report_date ??
    data.reportDate ??
    data.as_of ??
    data.generated_at ??
    data.updated_at ??
    data.timestamp ??
    data.meta?.date ??
    null;
  const date = normalizeDateString(dateCandidate);

  const signalArray = [data.signals, data.signals_detected, data.predictions, data.active_signals, data.items]
    .find(Array.isArray) ?? [];
  const signalCount = typeof data.signal_count === 'number' ? data.signal_count : signalArray.length;

  // 方向擷取：優先頂層欄位，否則依訊號陣列統計多空票數
  const rawDir =
    data.direction ??
    data.direction_summary?.consensus ??
    data.signal ??
    data.overall_signal ??
    data.market_bias ??
    data.stance ??
    data.sentiment ??
    data.action ??
    data.prediction?.direction ??
    (typeof data.market_impact === 'string' ? data.market_impact : data.market_impact?.direction) ??
    null;

  let dirInfo = classifySignalDirection(rawDir);
  if (dirInfo.bias === 'UNKNOWN' && signalArray.length > 0) {
    let bullCount = 0;
    let bearCount = 0;
    for (const item of signalArray) {
      if (!item || typeof item !== 'object') continue;
      const c = classifySignalDirection(item.direction ?? item.signal ?? item.action ?? item.stance ?? item.bias);
      if (c.bias === 'BULL') bullCount++;
      else if (c.bias === 'BEAR') bearCount++;
    }
    if (bullCount > bearCount) dirInfo = { bias: 'BULL', label: '偏多' };
    else if (bearCount > bullCount) dirInfo = { bias: 'BEAR', label: '偏空' };
    else if (signalArray.length > 0) dirInfo = { bias: 'NEUTRAL', label: '中立觀望' };
  }

  // 摘要擷取
  const summaryCandidates = [
    typeof data.summary === 'string' ? data.summary : null,
    typeof data.summary?.zh === 'string' ? data.summary.zh : null,
    typeof data.summary?.zh_tw === 'string' ? data.summary.zh_tw : null,
    typeof data.summary?.en === 'string' ? data.summary.en : null,
    typeof data.summary_zh === 'string' ? data.summary_zh : null,
    typeof data.headline === 'string' ? data.headline : null,
    typeof data.overview === 'string' ? data.overview : null,
    typeof data.conclusion === 'string' ? data.conclusion : null,
    typeof data.market_summary === 'string' ? data.market_summary : null,
    typeof data.market_outlook === 'string' ? data.market_outlook : null,
    typeof data.analysis === 'string' ? data.analysis : (typeof data.analysis?.summary === 'string' ? data.analysis.summary : null),
    typeof data.title === 'string' ? data.title : null,
    Array.isArray(data.highlights) && typeof data.highlights[0] === 'string' ? data.highlights[0] : null,
    signalArray[0] && typeof signalArray[0] === 'object'
      ? (signalArray[0].summary ?? signalArray[0].reason ?? signalArray[0].title ?? null)
      : null
  ];

  let summaryText = '';
  for (const cand of summaryCandidates) {
    if (typeof cand === 'string' && cand.trim()) {
      summaryText = cand.trim();
      break;
    }
  }
  // 信心指標擷取（避免將 1–10 影響力分數誤判為百分比信心值）
  const safeScoreAsConf =
    (typeof data.score === 'number' && data.score >= 0 && data.score <= 1) ||
    (typeof data.score === 'string' && data.score.includes('%'))
      ? data.score
      : null;
  const rawConf =
    data.confidence ??
    data.confidence_score ??
    data.avg_confidence ??
    data.hit_rate ??
    data.accuracy ??
    data.probability ??
    safeScoreAsConf ??
    data.prediction?.confidence ??
    (signalArray[0] && typeof signalArray[0] === 'object'
      ? (signalArray[0].confidence ?? signalArray[0].hit_rate ?? signalArray[0].probability)
      : null);
  const confInfo = parseConfidenceValue(rawConf);

  const hasMeaningfulContent = Boolean(
    date !== null ||
    summaryText !== '' ||
    dirInfo.bias !== 'UNKNOWN' ||
    confInfo.confidence !== null ||
    signalCount > 0
  );

  if (!hasMeaningfulContent) return emptyResult;

  return {
    available: true,
    date,
    bias: dirInfo.bias,
    direction: dirInfo.label,
    summary: summaryText || (signalCount > 0 ? `當日收錄 ${signalCount} 筆訊號紀錄` : '當日尚無文字摘要'),
    confidence: confInfo.confidence,
    confidenceLabel: confInfo.confidenceLabel,
    signalCount,
    sourceUrl: EXTERNAL_SIGNAL_LINKS.trumpCode,
    disclaimer: EXTERNAL_SIGNAL_DISCLAIMER
  };
}

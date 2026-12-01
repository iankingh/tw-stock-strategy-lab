/**
 * 盤前與外部多空風向輔助解析模組（MIT 潔淨室獨立實作）。
 * 嚴格與正式預測模型 `workstation-ma20-v2`（shared/forecast-model.js）隔離，僅供介面輔助參考。
 */

export const EXTERNAL_SIGNAL_DISCLAIMER =
  '外部訊號、台指期夜盤與社群反指標僅供盤前輔助觀察，完全獨立且不影響正式 workstation-ma20-v2 預測模型。';

/**
 * 外部公開多空參考連結（純淨直連網址，嚴禁夾帶任何第三方轉址參數）。
 */
export const EXTERNAL_SIGNAL_LINKS = Object.freeze({
  trumpCode: 'https://trumpcode.washinmura.jp/',
  trumpCodeReportJson: 'https://raw.githubusercontent.com/sstklen/trump-code/main/data/daily_report.json',
  taifexNightQuote: 'https://mis.taifex.com.tw/futures/AfterHoursSession/EquityIndices/FuturesDomestic/',
  taifexOpenApi: 'https://openapi.taifex.com.tw/v1/DailyMarketReportFut',
  baniniTracker: 'https://hansai-art.github.io/8zz-banini-tracker/'
});

/** @param {number} value @returns {number} */
function round2(value) {
  const rounded = Number(value.toFixed(2));
  return rounded === 0 ? 0 : rounded;
}

/**
 * 將各式台灣／西元日期字串正規化為 YYYY-MM-DD。
 * @param {unknown} input
 * @returns {string|null}
 */
function normalizeDateString(input) {
  if (typeof input !== 'string' && typeof input !== 'number') return null;
  const raw = String(input).trim();
  if (!raw || raw === '-' || raw === '--') return null;

  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(raw);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }

  const compactMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(raw);
  if (compactMatch) {
    return `${compactMatch[1]}-${compactMatch[2]}-${compactMatch[3]}`;
  }

  // 民國年格式（如 115/11/27）
  const rocMatch = /^(\d{2,3})[-/](\d{1,2})[-/](\d{1,2})$/.exec(raw);
  if (rocMatch) {
    const year = Number(rocMatch[1]) + 1911;
    return `${year}-${rocMatch[2].padStart(2, '0')}-${rocMatch[3].padStart(2, '0')}`;
  }

  return null;
}

/**
 * 安全解析期貨報表數值（過濾 "-"、"--"、空字串、千分位與漲跌箭頭符號）。
 * @param {unknown} rawVal
 * @returns {number|null}
 */
function parseMarketNumber(rawVal) {
  if (typeof rawVal === 'number') {
    return Number.isFinite(rawVal) ? rawVal : null;
  }
  if (typeof rawVal !== 'string') return null;
  const trimmed = rawVal.trim();
  if (!trimmed || trimmed === '-' || trimmed === '--' || trimmed === 'N/A' || trimmed === '---') {
    return null;
  }
  const negativeArrow = trimmed.includes('▼') || trimmed.includes('跌');
  const cleaned = trimmed
    .replace(/[▲△▼▽漲跌+%$,\s]/g, '')
    .trim();
  if (!cleaned || cleaned === '-' || cleaned === '+') return null;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return null;
  if (negativeArrow && parsed > 0) return -parsed;
  return parsed;
}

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
  if (
    v.includes('bull') ||
    v === 'long' ||
    v === 'buy' ||
    v === 'up' ||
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
    v === 'short' ||
    v === 'sell' ||
    v === 'down' ||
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
    v.includes('flat') ||
    v.includes('hold') ||
    v.includes('watch') ||
    v.includes('wait') ||
    v.includes('none') ||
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

  const signalArray = Array.isArray(data.signals)
    ? data.signals
    : Array.isArray(data.predictions)
      ? data.predictions
      : Array.isArray(data.active_signals)
        ? data.active_signals
        : Array.isArray(data.items)
          ? data.items
          : [];
  const signalCount = typeof data.signal_count === 'number' ? data.signal_count : signalArray.length;

  // 方向擷取：優先頂層欄位，否則依訊號陣列統計多空票數
  const rawDir =
    data.direction ??
    data.signal ??
    data.overall_signal ??
    data.market_bias ??
    data.stance ??
    data.sentiment ??
    data.action ??
    data.prediction?.direction ??
    data.market_impact?.direction ??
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
    typeof data.market_outlook === 'string' ? data.market_outlook : null,
    typeof data.analysis === 'string' ? data.analysis : null,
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
  if (summaryText.length > 220) {
    summaryText = `${summaryText.slice(0, 217)}…`;
  }

  // 信心指標擷取
  const rawConf =
    data.confidence ??
    data.confidence_score ??
    data.avg_confidence ??
    data.hit_rate ??
    data.accuracy ??
    data.probability ??
    data.score ??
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

/**
 * 判斷是否為期貨盤後（夜盤）交易時段。
 * @param {unknown} sessionRaw
 * @returns {boolean}
 */
function isAfterHoursSession(sessionRaw) {
  if (typeof sessionRaw !== 'string') return false;
  const s = sessionRaw.trim().toLowerCase();
  if (!s) return false;
  return (
    s === 'after_market' ||
    s === 'afterhours' ||
    s === 'after_hours' ||
    s === 'ah' ||
    s.includes('盤後') ||
    s.includes('夜盤')
  );
}

/**
 * 解析台指期（TX）盤後／夜盤摘要，支援期交所 OpenAPI `DailyMarketReportFut` 與 FinMind `TaiwanFuturesDaily`。
 * 明確標註所屬交易日，避免將昨日盤後收盤誤判為今日即時報價。
 * @param {unknown} raw
 * @returns {{
 *   contract: string,
 *   sessionDate: string|null,
 *   close: number|null,
 *   change: number|null,
 *   changePct: number|null,
 *   sourceLabel: string,
 *   contractMonth: string|null,
 *   available: boolean
 * }}
 */
export function parseTxNightSummary(raw) {
  const unavailable = {
    contract: 'TX',
    sessionDate: null,
    close: null,
    change: null,
    changePct: null,
    sourceLabel: '尚無可用台指期夜盤資料',
    contractMonth: null,
    available: false
  };

  /** @type {any} */
  let unpacked = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return unavailable;
    try {
      unpacked = JSON.parse(trimmed);
    } catch {
      return unavailable;
    }
  }

  /** @type {any[]} */
  let rows = [];
  if (Array.isArray(unpacked)) {
    rows = unpacked;
  } else if (unpacked && typeof unpacked === 'object') {
    if (Array.isArray(unpacked.data)) rows = unpacked.data;
    else if (Array.isArray(unpacked.records)) rows = unpacked.records;
    else if (Array.isArray(unpacked.result)) rows = unpacked.result;
    else rows = [unpacked];
  }

  if (!rows.length) return unavailable;

  /**
   * @type {Array<{
   *   contract: string,
   *   sessionDate: string,
   *   contractMonth: string,
   *   isStandardMonth: boolean,
   *   volume: number,
   *   close: number,
   *   change: number|null,
   *   changePct: number|null,
   *   provider: 'taifex'|'finmind'
   * }>}
   */
  const candidates = [];

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;

    // 辨識契約代號（TX）
    const contractCode = String(row.Contract ?? row.futures_id ?? row.data_id ?? row.contract ?? '').trim().toUpperCase();
    if (contractCode !== 'TX') continue;

    // 辨識盤後時段（FinMind: trading_session === 'after_market'；期交所: TradingSession === '盤後'）
    const sessionField = row.trading_session ?? row.TradingSession ?? row.Session ?? row.session ?? '';
    if (!isAfterHoursSession(sessionField)) continue;

    // 排除跨月價差單（如 "202612/202701"）
    const contractMonth = String(
      row['ContractMonth(Week)'] ?? row.ContractMonth ?? row.DeliveryMonth ?? row.contract_date ?? ''
    ).trim();
    if (contractMonth.includes('/')) continue;

    const isFinMind = 'trading_session' in row || 'futures_id' in row || 'spread_per' in row;
    const sessionDate = normalizeDateString(row.Date ?? row.date ?? row.trade_date);
    if (!sessionDate) continue;

    // 擷取收盤／最後成交價，過濾 "-" 空值與非正數
    const closeVal = isFinMind
      ? (parseMarketNumber(row.close) ?? parseMarketNumber(row.settlement_price))
      : (parseMarketNumber(row.Last) ?? parseMarketNumber(row.Close) ?? parseMarketNumber(row.SettlementPrice));
    if (closeVal === null || closeVal <= 0) continue;

    let changeVal = isFinMind
      ? parseMarketNumber(row.spread ?? row.change)
      : parseMarketNumber(row.Change ?? row.change);

    let changePctVal = isFinMind
      ? parseMarketNumber(row.spread_per ?? row.change_percent ?? row.changePct)
      : parseMarketNumber(row['Change%'] ?? row.ChangePercent ?? row.ChangePct);

    if (changeVal !== null && changePctVal === null) {
      const impliedPrev = closeVal - changeVal;
      if (impliedPrev > 0) {
        changePctVal = (changeVal / impliedPrev) * 100;
      }
    }

    const volumeVal = parseMarketNumber(row.Volume ?? row.volume ?? row.Trading_Volume) ?? 0;
    const isStandardMonth = /^\d{6}$/.test(contractMonth);

    candidates.push({
      contract: 'TX',
      sessionDate,
      contractMonth,
      isStandardMonth,
      volume: volumeVal,
      close: round2(closeVal),
      change: changeVal === null ? null : round2(changeVal),
      changePct: changePctVal === null ? null : round2(changePctVal),
      provider: isFinMind ? 'finmind' : 'taifex'
    });
  }

  if (!candidates.length) return unavailable;

  // 排序：1. 最新交易日優先 → 2. 標準月契約優先於週契約 → 3. 成交量最大（主力近月）優先 → 4. 最近到期月份優先
  candidates.sort((a, b) => {
    if (a.sessionDate !== b.sessionDate) return b.sessionDate.localeCompare(a.sessionDate);
    if (a.isStandardMonth !== b.isStandardMonth) return Number(b.isStandardMonth) - Number(a.isStandardMonth);
    if (a.volume !== b.volume) return b.volume - a.volume;
    return a.contractMonth.localeCompare(b.contractMonth);
  });

  const best = candidates[0];
  const providerName = best.provider === 'finmind' ? 'FinMind 台指期盤後' : '期交所台指期盤後';
  const monthSuffix = best.contractMonth ? ` · ${best.contractMonth}` : '';
  const sourceLabel = `${providerName}（${best.sessionDate} 夜盤收盤${monthSuffix}）`;

  return {
    contract: 'TX',
    sessionDate: best.sessionDate,
    close: best.close,
    change: best.change,
    changePct: best.changePct,
    sourceLabel,
    contractMonth: best.contractMonth || null,
    available: true
  };
}

/**
 * 正規化社群／8ZZ 原始多空表態。
 * @param {unknown} input
 * @returns {{stance: 'BULL'|'BEAR'|'NONE', label: '看多'|'看空'|'未表態'}}
 */
function normalizeCommunityStance(input) {
  if (typeof input !== 'string' || !input.trim()) {
    return { stance: 'NONE', label: '未表態' };
  }
  const v = input.trim().toLowerCase();
  if (v === 'bull' || v === 'bullish' || v === 'long' || v === 'up' || v.includes('多')) {
    return { stance: 'BULL', label: '看多' };
  }
  if (v === 'bear' || v === 'bearish' || v === 'short' || v === 'down' || v.includes('空')) {
    return { stance: 'BEAR', label: '看空' };
  }
  return { stance: 'NONE', label: '未表態' };
}

/**
 * 潔淨室「8ZZ 反指標」反向檢視輔助計算（MIT 原創實作，完全隔離於正式預測模型）。
 * @param {{
 *   enabled?: boolean,
 *   contrarianEnabled?: boolean,
 *   active?: boolean,
 *   sentiment?: string|null,
 *   stance?: string|null,
 *   direction?: string|null
 * }|null} [options]
 * @returns {{
 *   enabled: boolean,
 *   rawStance: 'BULL'|'BEAR'|'NONE',
 *   rawLabel: '看多'|'看空'|'未表態',
 *   contrarianBias: 'BEAR'|'BULL'|'NEUTRAL',
 *   contrarianLabel: string,
 *   contrarianReading: string,
 *   label: string,
 *   headline: string,
 *   summary: string,
 *   screenshotTag: string|null,
 *   disclaimer: string,
 *   isolatedFromOfficialModel: true,
 *   trackerUrl: string
 * }}
 */
export function evaluateContrarian8zz(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const enabled = Boolean(opts.enabled ?? opts.contrarianEnabled ?? opts.active ?? false);
  const { stance: rawStance, label: rawLabel } = normalizeCommunityStance(
    opts.sentiment ?? opts.stance ?? opts.direction ?? ''
  );

  if (!enabled) {
    const headline = rawStance === 'NONE'
      ? '8ZZ 反指標反向檢視未啟用'
      : `8ZZ 原始風向紀錄：${rawLabel}（反向檢視未啟用）`;
    return {
      enabled: false,
      rawStance,
      rawLabel,
      contrarianBias: 'NEUTRAL',
      contrarianLabel: '反向檢視關閉',
      contrarianReading: headline,
      label: '反向檢視關閉',
      headline,
      summary: '開啟「反指標反向檢視」並選擇當前社群多空表態後，可顯示反向情緒警示供策略對照。',
      screenshotTag: null,
      disclaimer: EXTERNAL_SIGNAL_DISCLAIMER,
      isolatedFromOfficialModel: true,
      trackerUrl: EXTERNAL_SIGNAL_LINKS.baniniTracker
    };
  }

  if (rawStance === 'BULL') {
    const headline = '8ZZ 喊多 → 反指標警示偏空留意拉回';
    return {
      enabled: true,
      rawStance: 'BULL',
      rawLabel: '看多',
      contrarianBias: 'BEAR',
      contrarianLabel: '反指標警示偏空',
      contrarianReading: headline,
      label: '反指標警示偏空',
      headline,
      summary: '社群情緒集中看多時，反向對作視角提示提防短線過熱追高風險，宜對照 S4 正乖離與上影線訊號分批調節。',
      screenshotTag: '8ZZ反指標參考：喊多 → 反指標警示偏空留意拉回（非正式模型）',
      disclaimer: EXTERNAL_SIGNAL_DISCLAIMER,
      isolatedFromOfficialModel: true,
      trackerUrl: EXTERNAL_SIGNAL_LINKS.baniniTracker
    };
  }

  if (rawStance === 'BEAR') {
    const headline = '8ZZ 喊空 → 反指標觀察偏多止穩契機';
    return {
      enabled: true,
      rawStance: 'BEAR',
      rawLabel: '看空',
      contrarianBias: 'BULL',
      contrarianLabel: '反指標觀察偏多',
      contrarianReading: headline,
      label: '反指標觀察偏多',
      headline,
      summary: '社群情緒恐慌看空時，反向對作視角提示留意超跌止穩契機，宜搭配 B4 負乖離或均線支撐確認後再評估。',
      screenshotTag: '8ZZ反指標參考：喊空 → 反指標觀察偏多止穩契機（非正式模型）',
      disclaimer: EXTERNAL_SIGNAL_DISCLAIMER,
      isolatedFromOfficialModel: true,
      trackerUrl: EXTERNAL_SIGNAL_LINKS.baniniTracker
    };
  }

  const headline = '8ZZ 未表態 → 暫無反指標對作訊號，回歸均線紀律';
  return {
    enabled: true,
    rawStance: 'NONE',
    rawLabel: '未表態',
    contrarianBias: 'NEUTRAL',
    contrarianLabel: '暫無反向訊號',
    contrarianReading: headline,
    label: '暫無反向訊號',
    headline,
    summary: '目前已開啟反向檢視，請選擇社群最新多空風向（看多／看空）；未表態時以均線與布林通道客觀訊號為主。',
    screenshotTag: '8ZZ反指標參考：未表態（回歸均線紀律）',
    disclaimer: EXTERNAL_SIGNAL_DISCLAIMER,
    isolatedFromOfficialModel: true,
    trackerUrl: EXTERNAL_SIGNAL_LINKS.baniniTracker
  };
}

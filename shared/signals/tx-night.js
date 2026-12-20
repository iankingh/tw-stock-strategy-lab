import { round2, normalizeDateString, parseMarketNumber } from './parse.js';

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

import * as calendar from '../../../shared/trading-calendar.js';
import { formatPriceDelta } from '../../../shared/indicators.js';
import { EXTERNAL_SIGNAL_LINKS, parseTrumpCodeReport, parseTxNightSummary } from '../../../shared/external-signals.js';
import { dailyChangeColor } from '../core/format.js';

export function createSignals({ state, window, document, todayInTaipei }) {
  async function loadExternalSignals() {
    if (typeof window.fetch !== 'function') return;
    const timeoutSignal = () => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined);

    state.externalSignals.trumpStatus = 'loading';
    state.externalSignals.txStatus = 'loading';
    renderExternalSignalsPanel();

    const trumpTask = (async () => {
      try {
        const res = await window.fetch(EXTERNAL_SIGNAL_LINKS.trumpCodeReportJson, { signal: timeoutSignal() });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const parsed = parseTrumpCodeReport(json);
        state.externalSignals.trump = parsed;
        state.externalSignals.trumpStatus = parsed ? 'ready' : 'unavailable';
      } catch {
        state.externalSignals.trumpStatus = 'unavailable';
      }
      renderExternalSignalsPanel();
    })();

    const txTask = (async () => {
      try {
        /** @type {ReturnType<typeof parseTxNightSummary>|null} */
        let summary = null;
        try {
          const res = await window.fetch(EXTERNAL_SIGNAL_LINKS.taifexOpenApi, { signal: timeoutSignal() });
          if (res.ok) {
            summary = parseTxNightSummary(await res.json());
          }
        } catch {}

        if (!summary || !Number.isFinite(summary.close)) {
          const startDate = calendar.shiftDate(todayInTaipei(), -10);
          const params = new URLSearchParams({ dataset: 'TaiwanFuturesDaily', data_id: 'TX', start_date: startDate });
          const fmRes = await window.fetch(`https://api.finmindtrade.com/api/v4/data?${params}`, { signal: timeoutSignal() });
          if (fmRes.ok) {
            const fmPayload = await fmRes.json();
            summary = parseTxNightSummary(fmPayload?.data ?? fmPayload);
          }
        }

        if (summary && Number.isFinite(summary.close)) {
          state.externalSignals.txNight = summary;
          state.externalSignals.txStatus = 'ready';
        } else {
          state.externalSignals.txStatus = 'unavailable';
        }
      } catch {
        state.externalSignals.txStatus = 'unavailable';
      }
      renderExternalSignalsPanel();
    })();

    await Promise.allSettled([trumpTask, txTask]);
  }

  function renderExternalSignalsPanel() {
    const trumpLink = document.getElementById('trump-code-link');
    if (trumpLink && EXTERNAL_SIGNAL_LINKS?.trumpCode) trumpLink.href = EXTERNAL_SIGNAL_LINKS.trumpCode;
    const txLink = document.getElementById('taifex-night-link');
    if (txLink && EXTERNAL_SIGNAL_LINKS?.taifexNightQuote) txLink.href = EXTERNAL_SIGNAL_LINKS.taifexNightQuote;

    // (a) Trump Code
    const trumpSummaryEl = document.getElementById('trump-code-summary');
    const trumpMetaEl = document.getElementById('trump-code-meta');
    if (trumpSummaryEl && trumpMetaEl) {
      const trump = state.externalSignals.trump;
      const details = document.getElementById('trump-details');
      details.hidden = !trump?.summary;
      document.getElementById('trump-full-summary').textContent = trump?.summary ?? '';
      if (trump && (trump.available || trump.summary || trump.direction)) {
        const dir = trump.direction && trump.direction !== '尚無訊號' ? trump.direction : '';
        trumpSummaryEl.textContent = `${dir || '方向未提供'} · ${trump.signalCount} 筆訊號`;
        const dateStr = trump.date || '';
        const confLabel = trump.confidenceLabel && trump.confidenceLabel !== '—'
          ? trump.confidenceLabel
          : (trump.confidence != null ? String(trump.confidence) : '');
        const confStr = confLabel ? ` · 信心指標 ${confLabel}` : '';
        trumpMetaEl.textContent = `Trump Code · ${dateStr || '日期未提供'}${confStr}`;
      } else if (state.externalSignals.trumpStatus === 'loading') {
        trumpSummaryEl.textContent = '載入公開報表摘要中…';
        trumpMetaEl.textContent = '';
      } else {
        trumpSummaryEl.textContent = '外部公開報表暫無即時摘要，可點右上角開啟公開觀測站檢視。';
        trumpMetaEl.textContent = '來源：trumpcode.washinmura.jp';
      }
    }

    // (b) 台股夜盤 TX 盤後
    const txSummaryEl = document.getElementById('tx-night-summary');
    const txMetaEl = document.getElementById('tx-night-meta');
    if (txSummaryEl && txMetaEl) {
      const tx = state.externalSignals.txNight;
      if (tx && Number.isFinite(tx.close)) {
        const closeFormatted = Number(tx.close).toLocaleString('zh-TW', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
        const deltaFormatted = formatPriceDelta(tx.change, tx.changePct, { isIndex: true });
        txSummaryEl.textContent = deltaFormatted !== '—'
          ? `${tx.contract || 'TX'} 收盤 ${closeFormatted} 點　${deltaFormatted}`
          : `${tx.contract || 'TX'} 收盤 ${closeFormatted} 點`;
        txSummaryEl.style.color = dailyChangeColor(tx.changePct ?? tx.change ?? 0);
        const sessionDate = tx.sessionDate || '';
        const sourceLabel = tx.sourceLabel || '台指期盤後交易時段';
        txMetaEl.textContent = sessionDate && !sourceLabel.includes(sessionDate)
          ? `所屬交易日 ${sessionDate} · ${sourceLabel}`
          : sourceLabel;
      } else if (state.externalSignals.txStatus === 'loading') {
        txSummaryEl.textContent = '載入台指期盤後參考中…';
        txSummaryEl.style.color = '#e2e8f0';
        txMetaEl.textContent = '';
      } else {
        txSummaryEl.textContent = '暫無夜盤收盤資料，可至期交所查看盤後即時行情。';
        txSummaryEl.style.color = '#cbd5e1';
        txMetaEl.textContent = '';
      }
    }
  }

  return { loadExternalSignals, renderExternalSignalsPanel };
}

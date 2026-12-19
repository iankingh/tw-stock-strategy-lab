import { scoreGranvilleRule } from '../../../shared/indicators.js';
import { formatIndicator, formatPercent } from '../core/format.js';

export function createSidebar({ state, document, stockInfo, candleInfo }) {
  function renderRightSidebar() {
    const c = candleInfo.getActiveCandle();
    const dateLabel = document.getElementById('checklist-date-subtitle');
    const scoreEl = document.getElementById('checklist-score-val');
    const items = document.getElementById('checklist-items-container');
    if (!c) {
      dateLabel.textContent = '';
      scoreEl.textContent = '—';
      scoreEl.className = 'text-xl font-mono font-bold text-slate-400';
      items.replaceChildren?.();
      return;
    }

    const candleDeltaText = candleInfo.formatCandleDelta(c);
    const deltaSuffix = candleDeltaText !== '—' ? `（${candleDeltaText}）` : '';
    dateLabel.textContent = `${c.dateWithDay || c.date}　${candleInfo.getCandleSourceLabel(c)}　收盤 ${stockInfo.displayLevel(c.close)}${stockInfo.isMarketIndex() ? '' : ' 元'}${deltaSuffix}`;

    const unavailable = { status: 'UNAVAILABLE', title: '資料不足', detail: `至少需要 ${state.maPeriod} 筆日 K。` };
    const bbStatus = c.isSqueeze === null ? unavailable : {
      status: c.isSqueeze ? 'WARN' : 'PASS',
      title: c.isSqueeze ? '布林通道收縮' : '布林通道未達收縮門檻',
      detail: `通道寬度 ${formatIndicator(c.bbBandwidth)}%。`
    };

    let granvilleStatus = unavailable;
    if (c.bias20 !== null) {
      const aboveAverage = c.close >= c.ma20;
      granvilleStatus = {
        status: aboveAverage ? 'PASS' : 'FAIL',
        title: `收盤位於 MA${state.maPeriod} ${aboveAverage ? '上方或持平' : '下方'}`,
        detail: `均線 ${stockInfo.displayLevel(c.ma20)}${stockInfo.isMarketIndex() ? '' : ' 元'}，乖離率 ${formatPercent(c.bias20)}。`
      };
      if (Math.abs(c.bias20) > 5.2) {
        granvilleStatus.status = 'WARN';
        granvilleStatus.title = c.bias20 > 0 ? '正乖離偏大' : '負乖離偏大';
      }
    }

    const macdStatus = c.dif >= 0
      ? { status: c.divergence === 'TOP' ? 'FAIL' : 'PASS', title: c.divergence === 'TOP' ? '警訊：MACD 出現高檔頂背離！' : `MACD 位於零軸之上 (DIF: ${c.dif})`, detail: c.divergence === 'TOP' ? '股價創高但 MACD 未創高，提防趨勢反轉 (S1)。' : '選定日的 DIF 大於或等於零。' }
      : { status: c.divergence === 'BOTTOM' ? 'PASS' : 'WARN', title: c.divergence === 'BOTTOM' ? '訊號：MACD 出現低檔底背離！' : `MACD 位於零軸之下 (DIF: ${c.dif})`, detail: '選定日的 DIF 小於零。' };

    const isBullCandle = c.close >= c.open;
    const paStatus = c.paPattern
      ? { status: c.rule?.startsWith('B') || c.autoPA?.bias === 'BULL' ? 'PASS' : 'WARN', title: c.isPresetScenario ? c.paPattern : `關鍵K線訊號：${c.paPattern}`, detail: c.isPresetScenario ? '情境模型在固定交易日安排的點位。' : '依圖中資料標記的 K 線型態。' }
      : { status: isBullCandle ? 'PASS' : 'WARN', title: isBullCandle ? '一般紅 K 棒' : '一般綠 K 棒', detail: '此根 K 線沒有標記特定型態。' };

    let score = 50;
    if (bbStatus.status === 'PASS') score += 12;
    if (granvilleStatus.status === 'PASS') score += 18;
    if (granvilleStatus.status === 'FAIL') score -= 18;
    if (macdStatus.status === 'PASS') score += 12;
    if (macdStatus.status === 'FAIL') score -= 20;
    score += scoreGranvilleRule(c.rule);
    score = Math.min(98, Math.max(25, score));

    scoreEl.className = `text-xl font-mono font-bold ${score >= 75 ? 'text-emerald-400' : score >= 55 ? 'text-amber-400' : 'text-rose-400'}`;
    if (c.ma20 === null) {
      scoreEl.className = 'text-xl font-mono font-bold text-slate-400';
      scoreEl.textContent = '—';
    } else {
      scoreEl.innerHTML = `${score} <span class="text-xs font-normal">/ 100</span>`;
    }

    const steps = [
      { step: '步驟 1. 布林通道 (環境過濾)', item: bbStatus },
      { step: '步驟 2. 葛蘭碧均線位階 (趨勢與乖離)', item: granvilleStatus },
      { step: '步驟 3. MACD 動能確認 (防假突破/背離)', item: macdStatus },
      { step: '步驟 4. Price Action (關鍵K線板機)', item: paStatus }
    ];

    items.innerHTML = steps
      .map(({ step, item }) => {
        const icon = item.status === 'PASS' ? '<span class="text-emerald-400 font-bold">✔</span>' : item.status === 'WARN' ? '<span class="text-amber-400 font-bold">⚠</span>' : item.status === 'FAIL' ? '<span class="text-rose-400 font-bold">✖</span>' : '<span class="text-slate-400">—</span>';
        return `
        <div class="flex items-start gap-2.5 py-2.5">
          <div class="mt-0.5 text-sm">${icon}</div>
          <div class="text-xs">
            <div class="text-[11px] text-slate-400 font-medium">${step}</div>
            <div class="font-bold text-slate-100 mt-0.5">${item.title}</div>
            <div class="text-slate-400 text-[11px] leading-relaxed mt-0.5">${item.detail}</div>
          </div>
        </div>
      `;
      })
      .join('');
  }

  return { renderRightSidebar };
}

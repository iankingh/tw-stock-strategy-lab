import { createWatchlistFiles } from './watchlist-files.js';
import { normalizeStockEntry, serializeTrackedStocksJSON } from '../../../shared/tracked-stocks.js';
import { STORAGE_KEYS } from '../core/constants.js';
import { formatStockLabel, escapeHtmlAttr } from '../core/format.js';
import { refreshOfficialStocks } from '../core/state.js';

export function createWatchlist({
  state, window, document, clockNow, todayInTaipei,
  storage, stockInfo, feedback, buttons, summaryView, chartView
}) {
  function persistWatchlist() {
    state.hasCustomWatchlist = true;
    storage.storageSet(STORAGE_KEYS.watchlist, serializeTrackedStocksJSON(state.watchlist));
    storage.storageSet(STORAGE_KEYS.customNames, JSON.stringify(state.stockNames));
  }

  function refreshWatchlistUI({ keepRows = false, forceModal = false } = {}) {
    stockInfo.invalidateSearch();
    buttons.renderPresetButtons();
    if (!keepRows) renderWatchlistModal({ force: forceModal });
    summaryView.renderSummaryBanner();
    summaryView.renderPremarketSummary();
    stockInfo.updateStockSuggestions();
  }

  function addWatchlistStock(rawCodeOrName, customName = '') {
    const resolved = stockInfo.resolveStockSearchInput(rawCodeOrName);
    if (!resolved) {
      return { ok: false, message: '請輸入有效的台股代號或中文股名（如 2454、聯發科、0050）。' };
    }
    if (resolved.code === 'TAIEX') {
      return { ok: false, message: '大盤（TAIEX）已固定保留於導覽列首項。' };
    }
    const trimmedCustom = String(customName ?? '').trim();
    const finalName = trimmedCustom || resolved.name || resolved.code;
    if (finalName && finalName !== resolved.code) {
      state.stockNames[resolved.code] = finalName;
    }

    const existing = state.watchlist.find(item => item.code === resolved.code);
    if (existing) {
      existing.name = finalName;
      existing.enabled = true;
      persistWatchlist();
      refreshWatchlistUI();
      return { ok: true, code: resolved.code, name: finalName, updated: true };
    }

    const preset = state.stockPresets[resolved.code];
    let entry;
    try {
      entry = normalizeStockEntry({
        code: resolved.code,
        name: finalName,
        enName: resolved.enName || preset?.enName || '',
        sector: resolved.sector || preset?.sector || '自選觀測標的',
        startDate: preset?.startDate || todayInTaipei(),
        enabled: true,
        basePrice: preset?.basePrice ?? null,
        peakPrice: preset?.peakPrice ?? null,
        dipPrice: preset?.dipPrice ?? null
      });
    } catch {
      return { ok: false, message: `代號 ${resolved.code} 格式暫不支援加入觀察清單。` };
    }
    state.watchlist.push(entry);
    persistWatchlist();
    refreshWatchlistUI();
    return { ok: true, code: resolved.code, name: finalName, updated: false };
  }

  function updateWatchlistStockName(code, newName) {
    const target = state.watchlist.find(item => item.code === code);
    const trimmed = String(newName ?? '').trim();
    if (trimmed) {
      state.stockNames[code] = trimmed;
      if (target) target.name = trimmed;
    } else {
      delete state.stockNames[code];
      if (target) target.name = '';
      const fallback = stockInfo.getStockMeta(code).name;
      if (target) target.name = fallback;
    }
    persistWatchlist();
    // 改名時不能移除正在接收下一次點擊或 Tab 焦點的列。
    refreshWatchlistUI({ keepRows: true });
    chartView.renderMainChartSVG();
  }

  function moveWatchlistStock(code, step) {
    const idx = state.watchlist.findIndex(item => item.code === code);
    const nextIdx = idx + step;
    if (idx === -1 || nextIdx < 0 || nextIdx >= state.watchlist.length) return false;
    const [moved] = state.watchlist.splice(idx, 1);
    state.watchlist.splice(nextIdx, 0, moved);
    persistWatchlist();
    refreshWatchlistUI({ forceModal: true });
    return true;
  }

  function removeWatchlistStock(code) {
    const before = state.watchlist.length;
    state.watchlist = state.watchlist.filter(item => item.code !== code);
    if (state.watchlist.length === before) return false;
    persistWatchlist();
    refreshWatchlistUI({ forceModal: true });
    return true;
  }

  const { bindImport, ...files } = createWatchlistFiles({
    state, window, document, stockInfo, feedback, persistWatchlist, refreshWatchlistUI, setWatchlistFeedback
  });

  function resetWatchlistToDefault() {
    state.hasCustomWatchlist = false;
    state.stockNames = {};
    storage.storageRemove(STORAGE_KEYS.watchlist);
    storage.storageRemove(STORAGE_KEYS.customNames);
    refreshOfficialStocks(state, clockNow);
    refreshWatchlistUI();
    chartView.renderMainChartSVG();
  }

  function setWatchlistFeedback(message) {
    const el = document.getElementById('watchlist-feedback');
    if (!el) return;
    el.hidden = !message;
    el.textContent = message || '';
  }

  function updateWatchlistCodePreview(rawInput) {
    const codeInput = document.getElementById('watchlist-add-code');
    const nameInput = document.getElementById('watchlist-add-name');
    const previewEl = document.getElementById('watchlist-code-preview');
    const query = rawInput !== undefined ? String(rawInput) : String(codeInput?.value ?? '');
    const trimmed = query.trim();
    if (!trimmed) {
      if (nameInput) nameInput.placeholder = '自訂中文名稱（選填）';
      if (previewEl) {
        previewEl.hidden = true;
        previewEl.textContent = '';
      }
      return;
    }
    const resolved = stockInfo.resolveStockSearchInput(trimmed);
    if (resolved && resolved.code !== 'TAIEX' && resolved.name && resolved.name !== resolved.code) {
      if (nameInput) nameInput.placeholder = `自動帶入：${resolved.name}`;
      if (previewEl) {
        previewEl.hidden = false;
        const sectorTag = resolved.sector && resolved.sector !== '台股觀測標的' ? ` · ${resolved.sector}` : '';
        previewEl.textContent = `對應中文股名：${resolved.code} ${resolved.name}${sectorTag}`;
      }
    } else if (resolved && resolved.code === 'TAIEX') {
      if (nameInput) nameInput.placeholder = '大盤已固定保留於首項';
      if (previewEl) {
        previewEl.hidden = false;
        previewEl.textContent = '台灣加權指數（TAIEX）已固定列於導覽列首顆按鈕。';
      }
    } else {
      if (nameInput) nameInput.placeholder = '請輸入自訂中文名稱';
      if (previewEl) {
        previewEl.hidden = false;
        previewEl.textContent = resolved?.code
          ? `代號 ${resolved.code}：尚未查得內建中文名稱，可於右側輸入自訂股名`
          : '尚未匹配到對應代號或中文股名';
      }
    }
  }

  function openWatchlistModal() {
    const modal = document.getElementById('watchlist-modal');
    if (!modal) return;
    setWatchlistFeedback('');
    updateWatchlistCodePreview();
    modal.hidden = false;
    modal.showModal?.();
    renderWatchlistModal({ force: true });
    document.getElementById('watchlist-add-code')?.focus?.();
  }

  function closeWatchlistModal() {
    const preview = document.getElementById('import-preview');
    if (preview?.open) preview.close?.();
    files.cancelImport();
    const modal = document.getElementById('watchlist-modal');
    if (!modal || modal.hidden) return;
    modal.close?.();
    modal.hidden = true;
    document.getElementById('open-watchlist-btn')?.focus?.();
  }

  function renderWatchlistModal({ force = false } = {}) {
    const listEl = document.getElementById('watchlist-items-list');
    if (!listEl) return;
    const modal = document.getElementById('watchlist-modal');
    if (!force) {
      if (modal && (modal.hidden === true || modal.open === false)) return;
      const activeEl = document.activeElement;
      if (activeEl && listEl.contains?.(activeEl)) return;
    }
    if (!state.watchlist.length) {
      listEl.innerHTML = '<p class="rounded-lg border border-slate-800 bg-slate-900/60 p-3 text-xs text-slate-400">目前個人自選清單為空（導覽列仍顯示大盤與預設排程標的）。可於上方新增自選股票，或點選「重設回預設清單」。</p>';
      return;
    }
    const presets = stockInfo.getPresetsMap();
    listEl.innerHTML = state.watchlist
      .map((item, idx) => {
        const displayName = stockInfo.getStockMeta(item.code, presets).name;
        const officialBadge = state.officialCodeSet.has(item.code)
          ? '<span class="shrink-0 whitespace-nowrap rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-300">預設排程</span>'
          : '<span class="shrink-0 whitespace-nowrap rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">自選</span>';
        return `
        <div class="flex flex-col gap-2 rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-xs md:flex-row md:items-center md:px-3">
          <div class="flex min-w-0 flex-1 items-center gap-2">
            <button type="button" data-stock="${escapeHtmlAttr(item.code)}"
              class="shrink-0 rounded bg-slate-800 px-2 py-1 font-mono font-bold text-amber-300 hover:bg-slate-700">${escapeHtmlAttr(item.code)}</button>
            <input type="text" value="${escapeHtmlAttr(displayName)}" data-watchlist-name="${escapeHtmlAttr(item.code)}"
              aria-label="${escapeHtmlAttr(item.code)} 中文名稱"
              class="min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100" />
            ${officialBadge}
          </div>
          <div class="flex items-center justify-end gap-2">
            <button type="button" data-watchlist-move="-1" data-watchlist-code="${escapeHtmlAttr(item.code)}"
              ${idx === 0 ? 'disabled' : ''} aria-label="上移 ${escapeHtmlAttr(item.code)}" class="chart-button min-w-11 px-2 text-xs">↑</button>
            <button type="button" data-watchlist-move="1" data-watchlist-code="${escapeHtmlAttr(item.code)}"
              ${idx === state.watchlist.length - 1 ? 'disabled' : ''} aria-label="下移 ${escapeHtmlAttr(item.code)}" class="chart-button min-w-11 px-2 text-xs">↓</button>
            <button type="button" data-watchlist-remove="${escapeHtmlAttr(item.code)}"
              aria-label="刪除 ${escapeHtmlAttr(item.code)}" class="chart-button border-rose-500/40 px-2 text-xs text-rose-300 hover:bg-rose-500/15">刪除</button>
          </div>
        </div>
      `;
      })
      .join('');
  }

  function bindWatchlist() {
    bindImport();

    // 綁定觀察清單新增表單與檔案匯入
    const wlCodeInput = document.getElementById('watchlist-add-code');
    const wlNameInput = document.getElementById('watchlist-add-name');
    wlCodeInput?.addEventListener?.('input', () => {
      stockInfo.updateStockSuggestions(wlCodeInput.value);
      updateWatchlistCodePreview(wlCodeInput.value);
    });
    wlCodeInput?.addEventListener?.('focus', () => {
      updateWatchlistCodePreview(wlCodeInput.value);
    });
    document.getElementById('watchlist-add-form')?.addEventListener?.('submit', (event) => {
      event.preventDefault();
      const result = addWatchlistStock(wlCodeInput?.value ?? '', wlNameInput?.value ?? '');
      setWatchlistFeedback(result.ok
        ? `已${result.updated ? '更新' : '新增'} ${formatStockLabel(result.code, result.name)}！`
        : result.message);
      if (result.ok) {
        if (wlCodeInput) wlCodeInput.value = '';
        if (wlNameInput) wlNameInput.value = '';
        updateWatchlistCodePreview('');
      }
    });
  }

  return {
    refreshWatchlistUI,
    addWatchlistStock,
    updateWatchlistStockName,
    moveWatchlistStock,
    removeWatchlistStock,
    resetWatchlistToDefault,
    setWatchlistFeedback,
    updateWatchlistCodePreview,
    openWatchlistModal,
    closeWatchlistModal,
    renderWatchlistModal,
    bindWatchlist,
    ...files
  };
}

import { parseTrackedStocksText, serializeStockList } from '../../../shared/tracked-stocks.js';

export function createWatchlistFiles({
  state, window, document, stockInfo, feedback, persistWatchlist, refreshWatchlistUI, setWatchlistFeedback
}) {
  /** @typedef {import('../../../shared/tracked-stocks.js').TrackedStockEntry[]} Entries */
  /** @param {string} text
   * @returns {{ok:true, entries:Entries}|{ok:false, message:string}}
   */
  function parseWatchlistImport(text) {
    const raw = String(text ?? '').trim();
    if (!raw) return { ok: false, message: '請提供 CSV 或 JSON 觀察清單內容。' };
    let parsed = [];
    try {
      parsed = parseTrackedStocksText(raw).filter(item => item.code !== 'TAIEX');
    } catch {
      return { ok: false, message: '解析失敗，請檢查 CSV 表頭或 JSON 語法是否正確。' };
    }
    if (!parsed.length) {
      return { ok: false, message: '未找到有效的股票代號，請確認格式（例如：2454,聯發科）。' };
    }
    return { ok: true, entries: parsed };
  }

  function applyWatchlistImport(entries, mode = 'merge') {
    if (mode === 'replace') {
      state.stockNames = {};
      stockInfo.invalidateSearch();
    }
    const keep = mode === 'merge' ? state.watchlist : [];
    const existing = new Set(keep.map(item => item.code));
    const additions = entries.filter(item => !existing.has(item.code)).map(entry => {
      const name = entry.name && entry.name !== entry.code ? entry.name : stockInfo.getStockMeta(entry.code).name;
      if (name && name !== entry.code) state.stockNames[entry.code] = name;
      return { ...entry, name };
    });
    state.watchlist = [...keep, ...additions];
    persistWatchlist();
    refreshWatchlistUI();
    return state.watchlist.length;
  }

  let importRequest = 0;
  /** @type {{entries:Entries, source:'file'|'text'} | null} */
  let importPreview = null;

  function previewWatchlistImport(text, source) {
    const result = parseWatchlistImport(text);
    if (!result.ok) return setWatchlistFeedback(result.message);
    const existing = new Set(state.watchlist.map(item => item.code));
    const added = result.entries.filter(item => !existing.has(item.code)).length;
    importPreview = { entries: result.entries, source };
    document.getElementById('import-count').textContent =
      `目前 ${existing.size} 檔，匯入 ${result.entries.length} 檔。合併將新增 ${added} 檔，共 ${existing.size + added} 檔。`;
    document.getElementById('import-preview').showModal();
  }

  function finishWatchlistImport(mode) {
    if (!importPreview) return;
    const { entries, source } = importPreview;
    if (mode === 'replace' && !window.confirm(`確定用這 ${entries.length} 檔取代目前的個人清單？原有排序及名稱將被覆蓋。`)) return;
    document.getElementById('import-preview').close();
    importPreview = null;
    if (mode === 'cancel') return;
    const count = applyWatchlistImport(entries, mode);
    if (source === 'text') document.getElementById('watchlist-import-textarea').value = '';
    setWatchlistFeedback(`已${mode === 'merge' ? '合併' : '取代'}清單，目前共 ${count} 檔。`);
  }

  function exportWatchlistFile(format) {
    const isCsv = format === 'csv';
    const presets = stockInfo.getPresetsMap();
    const entries = state.watchlist.filter(item => item.enabled !== false)
      .map(item => ({ code: item.code, name: stockInfo.getStockMeta(item.code, presets).name }));
    const body = (isCsv ? '\uFEFF' : '') + serializeStockList(entries, format);
    const mime = isCsv ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8';
    const filename = isCsv ? 'tracked-stocks.csv' : 'tracked-stocks.json';
    feedback.triggerBlobDownload(new Blob([body], { type: mime }), filename);
    feedback.showToast(`已匯出觀察清單（${filename}）！`);
  }

  function bindImport() {
    document.getElementById('import-preview').addEventListener('cancel', cancelImport);
    document.getElementById('watchlist-import-file')?.addEventListener?.('change', async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      const id = ++importRequest;
      event.target.value = '';
      try {
        const text = await file.text();
        if (id === importRequest) previewWatchlistImport(text, 'file');
      } catch {
        if (id === importRequest) setWatchlistFeedback('讀取檔案失敗，請確認檔案編碼為 UTF-8。');
      }
    });
  }

  function cancelImport() {
    importRequest++;
    importPreview = null;
  }

  function previewTextImport() {
    importRequest++;
    previewWatchlistImport(document.getElementById('watchlist-import-textarea').value, 'text');
  }

  return { bindImport, parseWatchlistImport, applyWatchlistImport, finishWatchlistImport, exportWatchlistFile, cancelImport, previewTextImport };
}

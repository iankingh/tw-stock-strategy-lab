import { formatStockLabel } from '../core/format.js';

export function keepFocusInside(event, container) {
  const controls = Array.from(container.querySelectorAll(
    'button, input, select, textarea, a[href], summary, [tabindex="0"]'
  )).filter(el => !el.disabled && el.getClientRects().length &&
    (el.matches('summary') || !el.closest('details:not([open])')));
  const first = controls[0];
  const last = controls.at(-1);
  if (!first) return;
  const edge = event.shiftKey ? first : last;
  if (container.ownerDocument.activeElement === edge || !container.contains(container.ownerDocument.activeElement)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

export function bindEvents({
  window, document, stockInfo, feedback, watchlist,
  incidents, downloads, interaction, controls
}) {
  for (const [id, close] of [['watchlist-modal', watchlist.closeWatchlistModal], ['incidents-modal', incidents.closeIncidentsModal]]) {
    document.getElementById(id).addEventListener('cancel', event => {
      event.preventDefault();
      close();
    });
  }
  for (const dialog of document.querySelectorAll('dialog:not(#chart-overlay)')) {
    dialog.addEventListener('keydown', event => {
      if (event.key === 'Tab') keepFocusInside(event, dialog);
    });
  }

  document.addEventListener('click', event => {
    if (event.target?.closest?.('a[href]')) return;

    const importPreviewDialog = document.getElementById('import-preview');
    if (importPreviewDialog?.open && event.target === importPreviewDialog) {
      const rect = importPreviewDialog.getBoundingClientRect?.();
      const clickedBackdrop = !rect ||
        event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom;
      if (clickedBackdrop) {
        importPreviewDialog.close?.();
        watchlist.cancelImport();
        return;
      }
    }
    const watchlistModal = document.getElementById('watchlist-modal');
    if (watchlistModal && !watchlistModal.hidden && event.target === watchlistModal) {
      watchlist.closeWatchlistModal();
      return;
    }
    const incidentsModal = document.getElementById('incidents-modal');
    if (incidentsModal && !incidentsModal.hidden && event.target === incidentsModal) {
      incidents.closeIncidentsModal();
      return;
    }

    const button = event.target.closest?.('button');
    if (!button || button.disabled) return;
    const data = button.dataset;

    if (button.id === 'open-watchlist-btn') watchlist.openWatchlistModal();
    else if (button.id === 'close-watchlist-btn') watchlist.closeWatchlistModal();
    else if (button.id === 'open-incidents-btn') incidents.openIncidentsModal();
    else if (button.id === 'close-incidents-btn') incidents.closeIncidentsModal();
    else if (button.id === 'add-current-stock-btn') {
      const stock = stockInfo.getCurrentStock();
      const res = watchlist.addWatchlistStock(stock.code, stock.name);
      if (res.ok) feedback.showToast(`已將 ${formatStockLabel(res.code, res.name)} 加入觀察清單！`);
    } else if (data.watchlistMove && data.watchlistCode) {
      watchlist.moveWatchlistStock(data.watchlistCode, Number(data.watchlistMove));
    } else if (data.watchlistRemove) {
      watchlist.removeWatchlistStock(data.watchlistRemove);
      watchlist.setWatchlistFeedback(`已從觀察清單移除 ${data.watchlistRemove}。`);
    } else if (data.watchlistAction === 'export-csv') {
      watchlist.exportWatchlistFile('csv');
    } else if (data.watchlistAction === 'export-json') {
      watchlist.exportWatchlistFile('json');
    } else if (data.watchlistAction === 'reset') {
      if (!window.confirm('確定重設回預設清單？個人標的、排序與自訂名稱將被清除。')) return;
      watchlist.resetWatchlistToDefault();
      watchlist.setWatchlistFeedback('已重設回預設觀察清單。');
      feedback.showToast('已重設回預設觀察清單！');
    } else if (data.watchlistAction === 'import-text') {
      watchlist.previewTextImport();
    } else if (['merge', 'replace', 'cancel'].includes(data.watchlistAction)) {
      watchlist.finishWatchlistImport(data.watchlistAction);
    } else if (data.stock) controls.selectStock(data.stock);
    else if (data.mode) controls.setChartMode(data.mode);
    else if (data.filter) controls.toggleFilter(data.filter);
    else if (data.dayStep) interaction.moveChartSelection(Number(data.dayStep));
    else if (data.ruleJump) interaction.selectRule(data.ruleJump);
    else if (data.selectBar) interaction.focusBarIndex(Number(data.selectBar), true);
    else if ('resetSelection' in data) interaction.resetChartSelection();
    else if (data.download === 'csv') downloads.exportChartDataCSV();
    else if (data.download === 'json') downloads.exportStrategyJSON();
    else if (data.screenshot) downloads.triggerStrategyScreenshot(data.screenshot);
  });

  document.addEventListener('change', event => {
    const target = event.target;
    if (target?.dataset?.watchlistName) {
      watchlist.updateWatchlistStockName(target.dataset.watchlistName, target.value);
      target.value = stockInfo.getStockMeta(target.dataset.watchlistName).name;
      watchlist.setWatchlistFeedback(`已更新 ${target.dataset.watchlistName} 名稱。`);
    } else if (target?.id === 'incidents-month-select') {
      incidents.loadIncidentsReport(target.value);
    }
  });
}

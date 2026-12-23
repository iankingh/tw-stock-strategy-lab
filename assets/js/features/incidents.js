import * as calendar from '../../../shared/trading-calendar.js';
import { escapeHtmlAttr } from '../core/format.js';

export function createIncidents({ state, window, document, todayInTaipei }) {
  function getIncidentMonths(baseDate = todayInTaipei()) {
    const currentMonth = String(baseDate ?? '').slice(0, 7) || '2026-12';
    const months = [];
    let cursor = currentMonth + '-01';
    for (let i = 0; i < 36; i++) {
      const ym = cursor.slice(0, 7);
      if (!months.includes(ym)) months.push(ym);
      if (ym <= '2026-11') break;
      cursor = calendar.shiftDate(ym + '-01', -1).slice(0, 7) + '-01';
    }
    if (!months.includes('2026-11')) months.push('2026-11');
    return months;
  }

  function formatIncidentCellHtml(rawCell) {
    const escaped = escapeHtmlAttr(rawCell);
    return escaped.replace(
      /\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer" class="text-sky-300 underline hover:text-sky-200">$1 ↗</a>'
    );
  }

  function parseIncidentsMarkdown(markdown) {
    const lines = String(markdown ?? '').split(/\r?\n/);
    let title = '';
    let note = '';
    let headers = [];
    const rows = [];

    for (const rawLine of lines) {
      const cleaned = rawLine.replace(/<!--[\s\S]*?-->/g, '').trim();
      if (!cleaned) continue;
      if (cleaned.startsWith('#')) {
        title = cleaned.replace(/^#+\s*/, '').trim();
        continue;
      }
      if (!cleaned.startsWith('|')) {
        if (!note) note = cleaned;
        continue;
      }
      const cells = cleaned
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map(c => c.trim());
      if (!cells.length || cells.every(c => /^:?-+:?$/.test(c))) continue;
      if (!headers.length) {
        headers = cells;
      } else {
        rows.push(cells);
      }
    }
    rows.sort((a, b) => b[0].localeCompare(a[0]) || (b[3] ?? '').localeCompare(a[3] ?? ''));
    return { title, note, headers, rows };
  }

  async function loadIncidentsReport(month) {
    const targetMonth = String(month || state.incidents.month || todayInTaipei().slice(0, 7));
    const reqId = ++state.incidents.requestId;
    if (!/^\d{4}-\d{2}$/.test(targetMonth)) {
      state.incidents.status = 'error';
      renderIncidentsModal();
      return;
    }
    state.incidents.month = targetMonth;
    state.incidents.status = 'loading';
    renderIncidentsModal();

    if (typeof window.fetch !== 'function') {
      state.incidents.status = 'error';
      renderIncidentsModal();
      return;
    }

    try {
      const [mdRes, checkRes] = await Promise.all([
        window.fetch(`./data/tracking-incidents/${targetMonth}.md`, { cache: 'no-cache' }),
        window.fetch('./data/tracking-incidents/last-check.json', { cache: 'no-cache' }).catch(() => null)
      ]);
      if (reqId !== state.incidents.requestId) return;
      if (checkRes?.ok) {
        const progress = await checkRes.json().catch(() => null);
        if (reqId !== state.incidents.requestId) return;
        state.incidents.lastCheck = calendar.validDate(progress?.lastCheck) ? progress.lastCheck : '';
      }
      if (mdRes.status === 404) {
        state.incidents.headers = [];
        state.incidents.rows = [];
        state.incidents.status = 'empty';
      } else if (!mdRes.ok) {
        throw new Error(`HTTP ${mdRes.status}`);
      } else {
        const mdText = await mdRes.text();
        if (reqId !== state.incidents.requestId) return;
        const parsed = parseIncidentsMarkdown(mdText);
        state.incidents.title = parsed.title;
        state.incidents.note = parsed.note;
        state.incidents.headers = parsed.headers;
        state.incidents.rows = parsed.rows;
        state.incidents.status = parsed.rows.length ? 'ready' : 'empty';
      }
    } catch {
      if (reqId !== state.incidents.requestId) return;
      state.incidents.status = 'error';
    }
    renderIncidentsModal();
  }

  function openIncidentsModal(month) {
    const modal = document.getElementById('incidents-modal');
    if (!modal) return Promise.resolve();
    modal.hidden = false;
    modal.showModal?.();
    document.getElementById('close-incidents-btn')?.focus?.();
    return loadIncidentsReport(month || state.incidents.month || todayInTaipei().slice(0, 7));
  }

  function closeIncidentsModal() {
    const modal = document.getElementById('incidents-modal');
    if (!modal || modal.hidden) return;
    modal.close?.();
    modal.hidden = true;
    document.getElementById('open-incidents-btn')?.focus?.();
  }

  function renderIncidentsModal() {
    const selectEl = document.getElementById('incidents-month-select');
    const lastCheckEl = document.getElementById('incidents-last-check');
    const statusEl = document.getElementById('incidents-status');
    const tableContainer = document.getElementById('incidents-table-container');
    if (!tableContainer) return;

    const months = getIncidentMonths(todayInTaipei());
    const activeMonth = state.incidents.month || months[0];
    if (!months.includes(activeMonth)) months.unshift(activeMonth);
    if (selectEl) {
      selectEl.innerHTML = months
        .map(m => `<option value="${escapeHtmlAttr(m)}"${m === activeMonth ? ' selected' : ''}>${escapeHtmlAttr(m)}</option>`)
        .join('');
      selectEl.value = activeMonth;
    }
    if (lastCheckEl) {
      lastCheckEl.textContent = state.incidents.lastCheck ? `最近稽核日：${state.incidents.lastCheck}` : '';
    }

    if (state.incidents.status === 'loading') {
      if (statusEl) {
        statusEl.hidden = false;
        statusEl.textContent = `載入 ${activeMonth} 排程異常紀錄中…`;
      }
      tableContainer.innerHTML = '';
      return;
    }
    if (state.incidents.status === 'error') {
      if (statusEl) {
        statusEl.hidden = false;
        statusEl.textContent = `無法讀取 ${activeMonth} 排程異常紀錄，請稍後再試或點右上角開啟 GitHub 原始目錄。`;
      }
      tableContainer.innerHTML = '';
      return;
    }
    if (state.incidents.status === 'empty' || !state.incidents.rows.length) {
      if (statusEl) statusEl.hidden = true;
      tableContainer.innerHTML = `<p class="p-4 text-center text-slate-400">${escapeHtmlAttr(activeMonth)} 目前尚無排程異常紀錄。</p>`;
      return;
    }

    if (statusEl) statusEl.hidden = true;
    const headers = state.incidents.headers.length
      ? state.incidents.headers
      : ['交易日或執行日', '工作', '狀態', '證據時間', '詳情'];
    const thead = headers
      .map(h => `<th class="whitespace-nowrap border-b border-slate-800 px-3 py-2 text-left font-semibold text-slate-300">${escapeHtmlAttr(h)}</th>`)
      .join('');
    const tbody = state.incidents.rows
      .map(row => {
        const tds = headers.map((_, idx) => {
          const val = row[idx] ?? '';
          if (idx === 2) {
            const badge = val.includes('已齊') || val.includes('已查到工作')
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
              : val.includes('延遲') || val === '待命取消'
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                : 'bg-rose-500/15 text-rose-300 border-rose-500/30';
            return `<td class="whitespace-nowrap border-b border-slate-800/70 px-3 py-2"><span class="rounded border px-1.5 py-0.5 text-[11px] font-medium ${badge}">${escapeHtmlAttr(val)}</span></td>`;
          }
          const mono = idx === 0 || idx === 3 ? ' font-mono text-slate-300 whitespace-nowrap' : ' text-slate-200';
          return `<td class="border-b border-slate-800/70 px-3 py-2${mono}">${formatIncidentCellHtml(val)}</td>`;
        }).join('');
        return `<tr class="hover:bg-slate-900/60">${tds}</tr>`;
      })
      .join('');

    tableContainer.innerHTML = `
    <table class="w-full border-collapse text-xs">
      <thead class="bg-slate-900/80"><tr>${thead}</tr></thead>
      <tbody>${tbody}</tbody>
    </table>
  `;
  }

  return {
    getIncidentMonths,
    loadIncidentsReport,
    openIncidentsModal,
    closeIncidentsModal,
    renderIncidentsModal
  };
}

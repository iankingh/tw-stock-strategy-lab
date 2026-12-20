/**
 * 盤前與外部多空風向輔助解析模組（MIT 潔淨室獨立實作）。
 * 嚴格與正式預測模型 `workstation-ma20-v2`（shared/forecast-model.js）隔離，僅供介面輔助參考。
 */

export { EXTERNAL_SIGNAL_DISCLAIMER, EXTERNAL_SIGNAL_LINKS } from './signals/sources.js';
export { parseTrumpCodeReport } from './signals/trump-code.js';
export { parseTxNightSummary } from './signals/tx-night.js';

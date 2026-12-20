/** @typedef {import('./types.js').DailyCandle} DailyCandle */
/** @typedef {'B1'|'B2'|'B3'|'B4'|'S1'|'S2'|'S3'|'S4'} GranvilleRuleId */
/** @typedef {'historical'|'scenario'|'reference'} GranvillePointStatus */

/**
 * @typedef {DailyCandle & {
 *   index?:number, source?:string, rule?:string|null, paPattern?:string|null, divergence?:string|null,
 *   dateWithDay?:string, change?:number, changePct?:number,
 *   ma20?:number|null, ma60?:number|null, selectedMA?:number|null, selectedBiasPct?:number|null,
 *   bbUpper?:number|null, bbLower?:number|null, bbBandwidth?:number|null, isSqueeze?:boolean|null,
 *   dif?:number, dea?:number, macdHist?:number, bias20?:number|null, autoPA?:{name:string,bias:string}|null,
 *   isCurrent?:boolean, isForecast?:boolean, isPresetScenario?:boolean, isManuallyAdjusted?:boolean
 * }} ChartCandle
 */

/**
 * @typedef {object} GranvilleSummaryPoint
 * @property {GranvilleRuleId} rule
 * @property {GranvilleRuleId} id
 * @property {'BUY'|'SELL'} type
 * @property {string} shortLabel
 * @property {string} name
 * @property {string} conditionHint
 * @property {GranvillePointStatus} status
 * @property {'歷史觸發'|'情境推算'|'基準參考價'} statusLabel
 * @property {number|null} price
 * @property {string} date
 * @property {string} dateWithDay
 * @property {number|null} barIndex
 * @property {number|null} change
 * @property {number|null} changePct
 */

export { computePriceDelta, formatPriceDelta } from './indicators/price-delta.js';
export { GRANVILLE_RULE_ORDER, GRANVILLE_RULE_META, scoreGranvilleRule } from './indicators/granville.js';
export { computeTechnicalIndicators, applyBaselineRule } from './indicators/technical.js';
export { summarizeGranvillePoints } from './indicators/summary.js';

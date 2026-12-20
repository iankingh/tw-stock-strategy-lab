/** @import { DailyCandle } from '../indicators.js' */

/** @param {DailyCandle} curr @param {DailyCandle|null} prev */
export function detectCandlestickPattern(curr, prev) {
  if (!curr) return null;
  const body = Math.abs(curr.close - curr.open);
  const totalRange = Math.max(0.01, curr.high - curr.low);
  const lowerShadow = Math.min(curr.open, curr.close) - curr.low;
  const upperShadow = curr.high - Math.max(curr.open, curr.close);
  const isBull = curr.close >= curr.open;

  if (lowerShadow >= body * 1.75 && lowerShadow >= totalRange * 0.48) {
    return { name: '長下影線錘頭線 (Hammer)', bias: 'BULL' };
  }
  if (upperShadow >= body * 1.75 && upperShadow >= totalRange * 0.48) {
    return { name: '長上影線流星線 (Shooting Star)', bias: 'BEAR' };
  }
  if (prev && curr.close > curr.open && prev.close < prev.open && curr.close >= prev.open && curr.open <= prev.close) {
    return { name: '看漲吞噬紅K (Bullish Engulfing)', bias: 'BULL' };
  }
  if (prev && curr.close < curr.open && prev.close > prev.open && curr.open >= prev.close && curr.close <= prev.open) {
    return { name: '看跌吞噬黑K (Bearish Engulfing)', bias: 'BEAR' };
  }
  if (body <= totalRange * 0.14) {
    return { name: '十字變盤線 (Doji)', bias: 'NEUTRAL' };
  }
  if (isBull && body >= totalRange * 0.72) {
    return { name: '實體長紅K棒 (Marubozu)', bias: 'BULL' };
  }
  return null;
}

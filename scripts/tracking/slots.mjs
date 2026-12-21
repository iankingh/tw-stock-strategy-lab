import { isWeekday, shiftDate } from '../../shared/trading-calendar.js';

// 現行排程限週間。舊月報仍需辨認每日執行的 cron。
export const slots = [
  ['07:00', 'forecast', '盤前預測'],
  ['07:20', 'forecast', '盤前補跑'],
  ['09:15', 'audit', '盤前稽核'],
  ['17:00', 'close', '收盤'],
  ['17:45', 'retry', '收盤補抓']
].map(([time, mode, label]) => {
  const [hour, minute] = time.split(':').map(Number);
  const prefix = `${minute} ${hour} * *`;
  return { time, mode, label, cron: prefix + ' 1-5', legacy: prefix + ' *' };
});

export function scheduledMode(schedule) {
  const slot = slots.find(s => s.cron === schedule || s.legacy === schedule);
  if (!slot) throw new Error('未知的排程時段 ' + schedule);
  return slot.mode;
}

// 只回推到最近一次應觸發的時段。國定假日仍由交易日曆決定是否跳過。
export function closeScheduleDate(now, schedule) {
  const slot = slots.find(s => s.cron === schedule || s.legacy === schedule);
  if (!slot) return now.date;
  let day = now.timestamp.slice(11, 16) < slot.time ? shiftDate(now.date, -1) : now.date;
  if (schedule === slot.cron) {
    while (!isWeekday(day)) day = shiftDate(day, -1);
  }
  return day;
}

export const FORECAST_SESSIONS = 44;
export const CALENDAR_UNAVAILABLE = '證交所日曆涵蓋的交易日不足，暫停產生模擬。';
export const STORAGE_KEYS = {
  watchlist: 'tw_strategy_watchlist_v1',
  customNames: 'tw_strategy_custom_names_v1',
  stockDict: 'tw_strategy_finmind_dict_v1'
};
export const STOCK_DICT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const GRANVILLE_RULES_INFO = {
  B1: {
    id: 'B1',
    type: 'BUY',
    name: '買點 1 (B1)：突破走平/翻揚均線',
    shortLabel: 'B1 突破買點',
    granvilleDesc: '均線從下降逐漸走平並開始翻揚，股價從均線下方帶量突破均線之上，為長線多頭趨勢起點。',
    paTrigger: '等待收盤出現「帶量長紅突破K線」或「看漲吞噬」再進場。'
  },
  B2: {
    id: 'B2',
    type: 'BUY',
    name: '買點 2 (B2)：回測上揚均線不破',
    shortLabel: 'B2 回測買點',
    granvilleDesc: '股價位於上揚均線之上，拉回時在均線附近獲得支撐，隨後再度上漲。',
    paTrigger: '切勿直接掛單接刀！等待均線處收出「長下影線錘頭線 (Hammer)」再扣板機。'
  },
  B3: {
    id: 'B3',
    type: 'BUY',
    name: '買點 3 (B3)：假跌破上揚均線 (洗盤)',
    shortLabel: 'B3 假跌破買點',
    granvilleDesc: '股價急跌短暫跌破依然維持上揚趨勢的均線，但隨即強勢站回均線之上，屬於主力誘空洗盤。',
    paTrigger: '跌破後 1~3 日內出現「破底翻長紅K」或「晨星」強勢站回均線。'
  },
  B4: {
    id: 'B4',
    type: 'BUY',
    name: '買點 4 (B4)：負乖離過大 (搶反彈)',
    shortLabel: 'B4 負乖離搶反彈',
    granvilleDesc: '股價暴跌遠離下彎均線，負乖離率過大且跌出布林通道下軌，隨時會產生向均線靠攏的技術性反彈。',
    paTrigger: '布林下軌外出現「長下影線錘頭線」，屬於逆勢短線單，反彈至均線即獲利。'
  },
  S1: {
    id: 'S1',
    type: 'SELL',
    name: '賣點 1 (S1)：跌破走平/下彎均線',
    shortLabel: 'S1 跌破賣點',
    granvilleDesc: '均線在高檔從上升逐漸走平並開始下彎，股價從均線上方帶量跌破均線，代表多頭結束、空頭趨勢確立。',
    paTrigger: '長黑K棒實體貫穿均線（斷頭鍘刀）或高檔「看跌吞噬」，果斷離場。'
  },
  S2: {
    id: 'S2',
    type: 'SELL',
    name: '賣點 2 (S2)：反彈受阻下彎均線',
    shortLabel: 'S2 反彈受阻賣點',
    granvilleDesc: '股價位於下彎均線之下，跌深反彈至均線附近無法突破再度回落，為空頭市場典型的「逃命波」。',
    paTrigger: '觸碰下彎均線時收出「流星線 (長上影線)」或「墓碑線」。'
  },
  S3: {
    id: 'S3',
    type: 'SELL',
    name: '賣點 3 (S3)：假突破下彎均線 (誘多)',
    shortLabel: 'S3 假突破賣點',
    granvilleDesc: '股價短暫突破仍在下彎的均線，但因均線助跌力道強勁，隨即又跌回均線之下，屬於空頭誘多陷阱。',
    paTrigger: '突破隔日立刻出現「烏雲罩頂」或「長黑吞噬」跌回均線之下。'
  },
  S4: {
    id: 'S4',
    type: 'SELL',
    name: '賣點 4 (S4)：正乖離過大 (短線過熱)',
    shortLabel: 'S4 正乖離過大',
    granvilleDesc: '股價連續急漲遠離上揚的均線，正乖離率過大且衝出布林上軌，隨時面臨獲利回吐拉回修正。',
    paTrigger: '高檔出現「流星線」或「十字變盤線」，持有者分批獲利了結，空手者嚴禁追高。'
  }
};

export const chartPadLeft = 16;
export const chartPadRight = 68;
export const indexChartPadRight = 76;

// 台股慣例為紅漲綠跌。
export const colors = {
  up: '#ef4444',
  upBg: 'rgba(239, 68, 68, 0.16)',
  upBorder: '#f87171',
  down: '#10b981',
  downBg: 'rgba(16, 185, 129, 0.16)',
  downBorder: '#34d399',
  ma20: '#f59e0b',
  ma60: '#38bdf8',
  bbBand: '#60a5fa'
};

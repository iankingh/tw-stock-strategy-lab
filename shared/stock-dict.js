/**
 * 台股代碼對應中文名稱字典、FinMind TaiwanStockInfo 去重解析與關鍵字搜尋模組。
 * 純 ES Module，供瀏覽器工作站與 Node 排程腳本共用。
 */

/**
 * @typedef {object} FinMindStockInfoRow
 * @property {string} [code]
 * @property {string} [stock_id]
 * @property {string} [stock_name]
 * @property {string} [industry_category]
 * @property {string} [type]
 * @property {string} [date]
 * @property {string} [name]
 * @property {string} [sector]
 * @property {string} [market]
 */

/**
 * @typedef {object} DynamicStockInfo
 * @property {string} name
 * @property {string} sector
 * @property {string} market
 */

/**
 * @typedef {object} StockMetaLike
 * @property {string} [code]
 * @property {string} [name]
 * @property {string} [enName]
 * @property {string} [sector]
 */

/**
 * @typedef {object} ResolvedStockMeta
 * @property {string} code
 * @property {string} name
 * @property {string} enName
 * @property {string} sector
 * @property {boolean} isKnown
 */

/**
 * @typedef {object} StockSuggestion
 * @property {string} code
 * @property {string} name
 * @property {string} sector
 */

/**
 * @typedef {object} StockLookupOptions
 * @property {Record<string, string | StockMetaLike> | null} [customNames]
 * @property {Record<string, string | StockMetaLike> | ReadonlyArray<StockMetaLike> | null} [presets]
 * @property {Record<string, string | DynamicStockInfo | StockMetaLike> | null} [dynamicDict]
 * @property {number} [limit]
 * @property {boolean} [includeTaiex]
 */

/**
 * 內建常見台股上市櫃權值股（台灣 50、中型 100 代表成分、主流產業龍頭）與熱門 ETF 中文名稱字典。
 * @type {Readonly<Record<string, string>>}
 */
export const BUILTIN_STOCK_NAMES = Object.freeze({
  // 熱門台股與債券／槓反 ETF
  '0050': '元大台灣50',
  '0051': '元大中型100',
  '0052': '富邦科技',
  '0056': '元大高股息',
  '006208': '富邦台50',
  '00631L': '元大台灣50正2',
  '00632R': '元大台灣50反1',
  '00679B': '元大美債20年',
  '00687B': '國泰20年美債',
  '00692': '富邦公司治理',
  '00713': '元大台灣高息低波',
  '00757': '統一FANG+',
  '00830': '國泰費城半導體',
  '00878': '國泰永續高股息',
  '00881': '國泰台灣5G+',
  '00915': '凱基優選高股息30',
  '00918': '大華優利高填息30',
  '00919': '群益台灣精選高息',
  '00929': '復華台灣科技優息',
  '00937B': '群益ESG投等債20+',
  '00939': '統一台灣高息動能',
  '00940': '元大台灣價值高息',

  // 半導體（晶圓代工／IC 設計／IP／封測／記憶體／矽晶圓）
  '2330': '台積電',
  '2303': '聯電',
  '2454': '聯發科',
  '3711': '日月光投控',
  '2379': '瑞昱',
  '3034': '聯詠',
  '3035': '智原',
  '3443': '創意',
  '3661': '世芯-KY',
  '2408': '南亞科',
  '2344': '華邦電',
  '2337': '旺宏',
  '2449': '京元電子',
  '6239': '力成',
  '5347': '世界',
  '6488': '環球晶',
  '5483': '中美晶',
  '3529': '力旺',
  '5274': '信驊',
  '5269': '祥碩',
  '6415': '矽力*-KY',
  '6770': '力積電',

  // AI 伺服器／電腦週邊／電子代工／零組件／網通／光電面板
  '2317': '鴻海',
  '2382': '廣達',
  '3231': '緯創',
  '6669': '緯穎',
  '2312': '金寶',
  '2356': '英業達',
  '2324': '仁寶',
  '2301': '光寶科',
  '2308': '台達電',
  '2357': '華碩',
  '2353': '宏碁',
  '2376': '技嘉',
  '2377': '微星',
  '2395': '研華',
  '4938': '和碩',
  '3017': '奇鋐',
  '3324': '雙鴻',
  '2383': '台光電',
  '3037': '欣興',
  '8046': '南電',
  '3189': '景碩',
  '2368': '金像電',
  '2327': '國巨',
  '2345': '智邦',
  '3008': '大立光',
  '3406': '玉晶光',
  '3481': '群創',
  '2409': '友達',
  '6116': '彩晶',
  '2474': '可成',
  '2354': '鴻準',
  '2360': '致茂',
  '3702': '大聯大',
  '3036': '文曄',

  // 電信服務
  '2412': '中華電',
  '3045': '台灣大',
  '4904': '遠傳',

  // 金融保險
  '2881': '富邦金',
  '2882': '國泰金',
  '2891': '中信金',
  '2886': '兆豐金',
  '2884': '玉山金',
  '2892': '第一金',
  '5880': '合庫金',
  '2880': '華南金',
  '2885': '元大金',
  '2890': '永豐金',
  '2887': '台新金',
  '2883': '凱基金',
  '2801': '彰銀',
  '5871': '中租-KY',
  '5876': '上海商銀',

  // 航運（貨櫃／散裝／航空）
  '2603': '長榮',
  '2609': '陽明',
  '2615': '萬海',
  '2618': '長榮航',
  '2610': '華航',
  '2606': '裕民',
  '2637': '慧洋-KY',

  // 傳產龍頭（重電／塑化／鋼鐵／水泥／食品零售／汽車／紡織／生技）
  '1519': '華城',
  '1513': '中興電',
  '1503': '士電',
  '1504': '東元',
  '1605': '華新',
  '1301': '台塑',
  '1303': '南亞',
  '1326': '台化',
  '6505': '台塑化',
  '2002': '中鋼',
  '1101': '台泥',
  '1102': '亞泥',
  '1216': '統一',
  '2912': '統一超',
  '2207': '和泰車',
  '9910': '豐泰',
  '1476': '儒鴻',
  '1477': '聚陽',
  '6446': '藥華藥'
});

/** @type {Readonly<Record<string, string>>} */
export const BUILTIN_STOCK_SECTORS = Object.freeze({
  '0050': '市值型 ETF',
  '0051': '市值型 ETF',
  '0052': '科技型 ETF',
  '0056': '高股息 ETF',
  '006208': '市值型 ETF',
  '00631L': '槓桿型 ETF',
  '00632R': '反向型 ETF',
  '00679B': '美債 ETF',
  '00687B': '美債 ETF',
  '00692': '市值型 ETF',
  '00713': '高股息低波 ETF',
  '00757': '海外科技 ETF',
  '00830': '海外半導體 ETF',
  '00878': '高股息 ETF',
  '00881': '科技型 ETF',
  '00915': '高股息 ETF',
  '00918': '高股息 ETF',
  '00919': '高股息 ETF',
  '00929': '科技高息 ETF',
  '00937B': '投等債 ETF',
  '00939': '高股息 ETF',
  '00940': '高股息 ETF',
  '2330': '晶圓代工龍頭 / 權值核心',
  '2303': '半導體業 / 晶圓代工',
  '2454': '半導體業 / IC 設計龍頭',
  '3711': '半導體業 / 封測龍頭',
  '2379': '半導體業 / IC 設計',
  '3034': '半導體業 / 驅動 IC',
  '3035': '半導體業 / ASIC 設計服務',
  '3443': '半導體業 / 矽智財與 ASIC',
  '3661': '半導體業 / AI ASIC',
  '2408': '半導體業 / DRAM 記憶體',
  '2344': '半導體業 / 記憶體',
  '2337': '半導體業 / 記憶體',
  '2449': '半導體業 / 測試封裝',
  '6239': '半導體業 / 記憶體封測',
  '5347': '半導體業 / 晶圓代工',
  '6488': '半導體業 / 矽晶圓',
  '5483': '半導體業 / 再生能源與矽晶圓',
  '3529': '半導體業 / 矽智財 IP',
  '5274': '半導體業 / 伺服器管理晶片',
  '5269': '半導體業 / 高速傳輸 IC',
  '6415': '半導體業 / 電源管理 IC',
  '6770': '半導體業 / 晶圓代工',
  '2317': 'AI 伺服器機櫃 / 電子代工龍頭',
  '2382': 'AI 伺服器 / 電腦及週邊設備業',
  '3231': 'AI 伺服器核心指標股',
  '6669': '雲端 AI 伺服器龍頭',
  '2312': '電子代工 / AI 伺服器電源題材',
  '2356': '電腦及週邊設備業 / 伺服器代工',
  '2324': '電腦及週邊設備業 / 筆電代工',
  '2301': '光電與電源管理',
  '2308': '電子零組件業 / 電源與散熱龍頭',
  '2357': '電腦及週邊設備業 / 品牌電腦',
  '2353': '電腦及週邊設備業 / 品牌電腦',
  '2376': 'AI 伺服器 / 主機板與顯卡',
  '2377': '電腦及週邊設備業 / 電競與 AI PC',
  '2395': '工業電腦龍頭',
  '4938': '電腦及週邊設備業 / 電子代工',
  '3017': 'AI 伺服器散熱模組',
  '3324': 'AI 水冷與散熱模組',
  '2383': '電子零組件業 / 銅箔基板 CCL',
  '3037': '電子零組件業 / ABF 載板',
  '8046': '電子零組件業 / ABF 載板',
  '3189': '電子零組件業 / IC 載板',
  '2368': '電子零組件業 / 伺服器 PCB',
  '2327': '電子零組件業 / 被動元件龍頭',
  '2345': '通信網路業 / AI 交換器龍頭',
  '3008': '光電業 / 光學鏡頭龍頭',
  '3406': '光電業 / 光學鏡頭',
  '3481': '光電面板景氣循環股',
  '2409': '光電面板景氣循環股',
  '6116': '光電面板業',
  '2474': '電子零組件業 / 機殼',
  '2354': '其他電子業 / 機殼與散熱',
  '2360': '其他電子業 / 量測設備',
  '3702': '電子通路業',
  '3036': '電子通路業',
  '2412': '通信網路業 / 電信龍頭',
  '3045': '通信網路業 / 電信服務',
  '4904': '通信網路業 / 電信服務',
  '2881': '金融保險業 / 金控龍頭',
  '2882': '金融保險業 / 金控龍頭',
  '2891': '金融保險業 / 民營金控',
  '2886': '金融保險業 / 公股金控',
  '2884': '金融保險業 / 民營金控',
  '2892': '金融保險業 / 公股金控',
  '5880': '金融保險業 / 公股金控',
  '2880': '金融保險業 / 公股金控',
  '2885': '金融保險業 / 證券型金控',
  '2890': '金融保險業 / 民營金控',
  '2887': '金融保險業 / 民營金控',
  '2883': '金融保險業 / 民營金控',
  '2801': '金融保險業 / 商業銀行',
  '5871': '其他業 / 租賃金融',
  '5876': '金融保險業 / 商業銀行',
  '2603': '航運高股息景氣股',
  '2609': '航運業 / 貨櫃航運',
  '2615': '航運業 / 貨櫃航運',
  '2618': '航運業 / 航空客貨運',
  '2610': '航運業 / 航空客貨運',
  '2606': '航運業 / 散裝航運',
  '2637': '航運業 / 散裝航運',
  '1519': '電機機械 / 重電變壓器',
  '1513': '電機機械 / 重電設備',
  '1503': '電機機械 / 重電設備',
  '1504': '電機機械 / 馬達與家電',
  '1605': '電器電纜',
  '1301': '塑膠工業',
  '1303': '塑膠工業',
  '1326': '化學工業',
  '6505': '油電燃氣業',
  '2002': '鋼鐵工業龍頭',
  '1101': '水泥工業',
  '1102': '水泥工業',
  '1216': '食品工業龍頭',
  '2912': '貿易百貨 / 超商通路',
  '2207': '汽車工業龍頭',
  '9910': '運動休閒製鞋',
  '1476': '紡織纖維 / 成衣代工',
  '1477': '紡織纖維 / 成衣代工',
  '6446': '生技醫療業 / 新藥研發'
});

/**
 * 將股票代號正規化（移除空白與 `.TW` / `.TWO` 後綴並轉大寫）。
 * @param {unknown} rawCode
 * @returns {string}
 */
function cleanCode(rawCode) {
  return String(rawCode ?? '').trim().replace(/\.(TW|TWO)$/i, '').toUpperCase();
}

/**
 * 計算市場別同日優先序：上市櫃（`twse` / `tpex`）優先於興櫃（`emerging`）。
 * @param {string} market
 * @returns {number}
 */
function marketPriority(market) {
  if (market === 'twse') return 4;
  if (market === 'tpex') return 3;
  if (market === 'emerging') return 2;
  return market ? 1 : 0;
}

/**
 * 解析 FinMind `TaiwanStockInfo` 回傳資料列，依最新 `date`（同日優先 `twse`/`tpex`，次之 `emerging`）去重。
 * @param {ReadonlyArray<FinMindStockInfoRow> | null | undefined} rows
 * @returns {Record<string, DynamicStockInfo>}
 */
export function parseFinMindStockInfo(rows) {
  /** @type {Record<string, DynamicStockInfo>} */
  const dict = {};
  if (!Array.isArray(rows)) return dict;

  /** @type {Map<string, { date: string, rank: number, info: DynamicStockInfo }>} */
  const bestByCode = new Map();

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const code = cleanCode(row.stock_id ?? row.code);
    const name = String(row.stock_name ?? row.name ?? '').trim();
    if (!code || !name) continue;

    const sector = String(row.industry_category ?? row.sector ?? '').trim();
    const market = String(row.type ?? row.market ?? '').trim().toLowerCase();
    const date = String(row.date ?? '').trim();
    const rank = marketPriority(market);

    const existing = bestByCode.get(code);
    const shouldReplace = !existing ||
      date > existing.date ||
      (date === existing.date && rank > existing.rank) ||
      (date === existing.date && rank === existing.rank && !existing.info.sector && Boolean(sector));

    if (shouldReplace) {
      bestByCode.set(code, {
        date,
        rank,
        info: { name, sector, market }
      });
    }
  }

  for (const [code, entry] of bestByCode.entries()) {
    dict[code] = entry.info;
  }
  return dict;
}

/**
 * 從字串或物件結構抽取 `{ name, enName, sector }`。
 * @param {string | StockMetaLike | DynamicStockInfo | undefined | null} entry
 * @returns {{ name: string, enName: string, sector: string }}
 */
function unpackMeta(entry) {
  if (!entry) return { name: '', enName: '', sector: '' };
  if (typeof entry === 'string') return { name: entry.trim(), enName: '', sector: '' };
  return {
    name: String(entry.name ?? '').trim(),
    enName: 'enName' in entry ? String(entry.enName ?? '').trim() : '',
    sector: String(entry.sector ?? '').trim()
  };
}

/**
 * 自物件字典或陣列中依股票代號查詢對應欄位。
 * @param {Record<string, string | StockMetaLike | DynamicStockInfo> | ReadonlyArray<StockMetaLike> | null | undefined} source
 * @param {string} code
 * @returns {{ name: string, enName: string, sector: string }}
 */
function lookupFromSource(source, code) {
  if (!source) return { name: '', enName: '', sector: '' };
  if (Array.isArray(source)) {
    const found = source.find(item => item && cleanCode(item.code) === code);
    return unpackMeta(found);
  }
  const mapRecord = /** @type {Record<string, string | StockMetaLike | DynamicStockInfo>} */ (source);
  if (Object.hasOwn(mapRecord, code)) {
    return unpackMeta(mapRecord[code]);
  }
  return { name: '', enName: '', sector: '' };
}

/**
 * 合併自訂名稱、預設清單、動態 FinMind 字典與內建字典，解析完整股票顯示資訊。
 * @param {string} code
 * @param {StockLookupOptions} [options]
 * @returns {ResolvedStockMeta}
 */
export function resolveStockMeta(code, options = {}) {
  const normalized = cleanCode(code);
  if (normalized === 'TAIEX') {
    return {
      code: 'TAIEX',
      name: '台灣加權指數',
      enName: 'TAIEX',
      sector: '大盤加權指數',
      isKnown: true
    };
  }

  const custom = lookupFromSource(options.customNames, normalized);
  const preset = lookupFromSource(options.presets, normalized);
  const dynamic = lookupFromSource(options.dynamicDict, normalized);
  const builtinName = Object.hasOwn(BUILTIN_STOCK_NAMES, normalized) ? (BUILTIN_STOCK_NAMES[normalized] ?? '') : '';
  const builtinSector = Object.hasOwn(BUILTIN_STOCK_SECTORS, normalized) ? (BUILTIN_STOCK_SECTORS[normalized] ?? '') : '';

  const foundName = custom.name || preset.name || dynamic.name || builtinName;
  const enName = custom.enName || preset.enName || dynamic.enName || '';
  const sector = custom.sector || preset.sector || dynamic.sector || builtinSector || '台股觀測標的';

  return {
    code: normalized,
    name: foundName || normalized,
    enName,
    sector,
    isKnown: Boolean(foundName)
  };
}

/**
 * 將來源集合中的所有股票代號匯入候選池。
 * @param {Set<string>} pool
 * @param {Record<string, unknown> | ReadonlyArray<StockMetaLike> | null | undefined} source
 */
function collectCodes(pool, source) {
  if (!source) return;
  if (Array.isArray(source)) {
    for (const item of source) {
      const c = cleanCode(item?.code);
      if (c && c !== 'TAIEX') pool.add(c);
    }
    return;
  }
  for (const key of Object.keys(source)) {
    const c = cleanCode(key);
    if (c && c !== 'TAIEX') pool.add(c);
  }
}

/**
 * 依部分股票代號或中文名稱關鍵字（如 `台積`、`友達`、`0050`、`2409 友達`）反查建議清單。
 * @param {string} query
 * @param {StockLookupOptions} [options]
 * @returns {StockSuggestion[]}
 */
export function searchStockSuggestions(query, options = {}) {
  const rawQuery = String(query ?? '').trim();
  if (!rawQuery) return [];

  const maxResults = typeof options.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0
    ? Math.floor(options.limit)
    : 10;

  // 支援「2409 友達」或「2330.TW」等複合輸入格式
  const cleanedFull = rawQuery.replace(/\.(TW|TWO)$/i, '').trim();
  const tokens = cleanedFull.split(/\s+/).filter(Boolean);
  const qUpper = cleanedFull.toUpperCase();
  const qLower = cleanedFull.toLowerCase();
  const firstTokenUpper = (tokens[0] ?? '').replace(/\.(TW|TWO)$/i, '').toUpperCase();
  const secondToken = tokens.slice(1).join(' ');

  /** @type {Set<string>} */
  const codes = new Set(Object.keys(BUILTIN_STOCK_NAMES));
  collectCodes(codes, options.presets);
  collectCodes(codes, options.customNames);
  collectCodes(codes, options.dynamicDict);
  if (options.includeTaiex) codes.add('TAIEX');

  /** @type {Set<string>} */
  const priorityCodes = new Set();
  collectCodes(priorityCodes, options.presets);
  collectCodes(priorityCodes, options.customNames);

  /** @type {Array<{ score: number, priority: number, item: StockSuggestion }>} */
  const matches = [];

  for (const code of codes) {
    const meta = resolveStockMeta(code, options);
    if (!meta.isKnown) continue;

    const name = meta.name;
    const nameLower = name.toLowerCase();
    const enLower = meta.enName.toLowerCase();

    let score = 0;
    if (code === qUpper || (tokens.length > 1 && code === firstTokenUpper && (!secondToken || name.includes(secondToken)))) {
      score = 100;
    } else if (name === cleanedFull || nameLower === qLower) {
      score = 95;
    } else if (code.startsWith(qUpper)) {
      score = 80;
    } else if (name.startsWith(cleanedFull) || nameLower.startsWith(qLower)) {
      score = 72;
    } else if (name.includes(cleanedFull) || nameLower.includes(qLower)) {
      score = 62;
    } else if (enLower && (enLower === qLower || enLower.startsWith(qLower))) {
      score = 52;
    } else if (code.includes(qUpper)) {
      score = 45;
    } else if (enLower && enLower.includes(qLower)) {
      score = 35;
    }

    if (score > 0) {
      const priority = priorityCodes.has(code) ? 2 : (Object.hasOwn(BUILTIN_STOCK_NAMES, code) ? 1 : 0);
      matches.push({
        score,
        priority,
        item: { code: meta.code, name: meta.name, sector: meta.sector }
      });
    }
  }

  matches.sort((a, b) =>
    b.score - a.score ||
    b.priority - a.priority ||
    a.item.code.length - b.item.code.length ||
    a.item.code.localeCompare(b.item.code)
  );

  return matches.slice(0, maxResults).map(entry => entry.item);
}

/**
 * 台股代碼對應中文名稱字典、證交所 OpenAPI／FinMind 解析與關鍵字搜尋模組。
 * 純標準 ES Module（不依賴檔案系統模組），供瀏覽器工作站與 Node 排程腳本共用。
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
 * @typedef {object} TwseStockDayAllRow
 * @property {string} [Date]
 * @property {string} [Code]
 * @property {string} [Name]
 * @property {string} [TradeVolume]
 * @property {string} [TradeValue]
 * @property {string} [OpeningPrice]
 * @property {string} [HighestPrice]
 * @property {string} [LowestPrice]
 * @property {string} [ClosingPrice]
 * @property {string} [Change]
 * @property {string} [Transaction]
 */

/**
 * @typedef {object} TwseCompanyInfoRow
 * @property {string} [公司代號]
 * @property {string} [公司簡稱]
 * @property {string} [公司名稱]
 * @property {string} [產業別]
 * @property {string} [Code]
 * @property {string} [Name]
 * @property {string} [Sector]
 * @property {string} [SecuritiesCompanyCode]
 * @property {string} [CompanyAbbreviation]
 * @property {string} [CompanyName]
 * @property {string} [SecuritiesIndustryCode]
 */

/**
 * @typedef {object} DynamicStockInfo
 * @property {string} name
 * @property {string} sector
 * @property {string} market
 */

/**
 * @typedef {object} TwseQuoteSnapshot
 * @property {string} code
 * @property {string} name
 * @property {string | null} date
 * @property {number | null} open
 * @property {number | null} high
 * @property {number | null} low
 * @property {number | null} close
 * @property {number | null} change
 * @property {number | null} volume
 */

/**
 * @typedef {object} StockMetaLike
 * @property {string} [code]
 * @property {string} [name]
 * @property {string} [enName]
 * @property {string} [sector]
 * @property {string} [market]
 */

/**
 * @typedef {object} ResolvedStockMeta
 * @property {string} code
 * @property {string} name
 * @property {string} enName
 * @property {string} sector
 * @property {string} market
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
 * 證交所官方免金鑰 OpenAPI 端點常數。
 * @type {Readonly<{ stockDayAll: string, companyInfo: string, miIndex: string, fmtqik: string }>}
 */
export const TWSE_OPENAPI_ENDPOINTS = Object.freeze({
  stockDayAll: 'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL',
  companyInfo: 'https://openapi.twse.com.tw/v1/opendata/t187ap03_L',
  miIndex: 'https://openapi.twse.com.tw/v1/exchangeReport/MI_INDEX',
  fmtqik: 'https://openapi.twse.com.tw/v1/exchangeReport/FMTQIK'
});

/**
 * 證交所／櫃買中心標準產業別代碼對照表。
 * @type {Readonly<Record<string, string>>}
 */
export const TWSE_INDUSTRY_CODE_MAP = Object.freeze({
  '01': '水泥工業',
  '02': '食品工業',
  '03': '塑膠工業',
  '04': '紡織纖維',
  '05': '電機機械',
  '06': '電器電纜',
  '07': '化學生技醫療',
  '08': '玻璃陶瓷',
  '09': '造紙工業',
  '10': '鋼鐵工業',
  '11': '橡膠工業',
  '12': '汽車工業',
  '13': '電子工業',
  '14': '建材營造業',
  '15': '航運業',
  '16': '觀光餐旅',
  '17': '金融保險業',
  '18': '貿易百貨業',
  '19': '綜合',
  '20': '其他業',
  '21': '化學工業',
  '22': '生技醫療業',
  '23': '油電燃氣業',
  '24': '半導體業',
  '25': '電腦及週邊設備業',
  '26': '光電業',
  '27': '通信網路業',
  '28': '電子零組件業',
  '29': '電子通路業',
  '30': '資訊服務業',
  '31': '其他電子業',
  '32': '文化創意業',
  '33': '農業科技業',
  '34': '電子商務',
  '35': '綠能環保',
  '36': '數位雲端',
  '37': '運動休閒',
  '38': '居家生活',
  '80': '管理股票',
  '91': '存託憑證'
});

/**
 * 內建常見台股上市櫃權值股（台灣 50、中型 100、AI／重電／散熱／網通／航運／金融／傳產）與熱門 ETF 中文名稱字典。
 * @type {Readonly<Record<string, string>>}
 */
export const BUILTIN_STOCK_NAMES = Object.freeze({
  // 熱門市值／高股息／科技／債券／槓反 ETF
  '0050': '元大台灣50',
  '0051': '元大中型100',
  '0052': '富邦科技',
  '0053': '元大科技市值',
  '0055': '元大MSCI金融',
  '0056': '元大高股息',
  '006208': '富邦台50',
  '00631L': '元大台灣50正2',
  '00632R': '元大台灣50反1',
  '00635U': '期元大S&P黃金',
  '00637L': '元大滬深300正2',
  '00642U': '期元大S&P石油',
  '00646': '元大S&P500',
  '00662': '富邦NASDAQ',
  '00670L': '富邦NASDAQ正2',
  '00675L': '富邦臺灣加權正2',
  '00676R': '富邦臺灣加權反1',
  '00679B': '元大美債20年',
  '00680L': '元大美債20正2',
  '00687B': '國泰20年美債',
  '00692': '富邦公司治理',
  '00701': '國泰股利精選30',
  '00713': '元大台灣高息低波',
  '00720B': '元大投資級公司債',
  '00725B': '國泰投資級公司債',
  '00751B': '元大AAA至A公司債',
  '00757': '統一FANG+',
  '00772B': '中信高評級公司債',
  '00830': '國泰費城半導體',
  '00850': '元大臺灣ESG永續',
  '00878': '國泰永續高股息',
  '00881': '國泰台灣科技龍頭',
  '00891': '中信關鍵半導體',
  '00892': '富邦台灣半導體',
  '00900': '富邦特選高股息30',
  '00915': '凱基優選高股息30',
  '00918': '大華優利高填息30',
  '00919': '群益台灣精選高息',
  '00922': '國泰台灣領袖50',
  '00923': '群益台ESG低碳50',
  '00929': '復華台灣科技優息',
  '00934': '中信成長高股息',
  '00935': '野村臺灣新科技50',
  '00936': '台新永續高息中小',
  '00937B': '群益ESG投等債20+',
  '00939': '統一台灣高息動能',
  '00940': '元大台灣價值高息',
  '00946': '群益科技高息成長',
  '00950B': '凱基A級公司債',

  // 半導體（晶圓代工／IC 設計／IP／封測／記憶體／矽晶圓／設備）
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
  '2388': '威盛',
  '2401': '凌陽',
  '2436': '偉詮電',
  '2458': '義隆',
  '2481': '強茂',
  '3006': '晶豪科',
  '3014': '聯陽',
  '3041': '揚智',
  '3105': '穩懋',
  '3260': '威剛',
  '3264': '欣銓',
  '3532': '台勝科',
  '3583': '辛耘',
  '3680': '家登',
  '4919': '新唐',
  '4961': '天鈺',
  '4966': '譜瑞-KY',
  '4968': '立積',
  '5425': '台半',
  '6138': '茂達',
  '6147': '頎邦',
  '6182': '合晶',
  '6223': '旺矽',
  '6271': '同欣電',
  '6515': '穎崴',
  '6531': '愛普*',
  '6533': '晶心科',
  '6643': 'M31',
  '8016': '矽創',
  '8086': '宏捷科',
  '8150': '南茂',
  '8299': '群聯',

  // AI 伺服器／電腦週邊／電子代工／工業電腦
  '2317': '鴻海',
  '2382': '廣達',
  '3231': '緯創',
  '6669': '緯穎',
  '2312': '金寶',
  '2356': '英業達',
  '2324': '仁寶',
  '2301': '光寶科',
  '2357': '華碩',
  '2353': '宏碁',
  '2376': '技嘉',
  '2377': '微星',
  '2395': '研華',
  '4938': '和碩',
  '2352': '佳世達',
  '2362': '藍天',
  '2365': '昆盈',
  '2387': '精元',
  '2421': '建準',
  '3005': '神基',
  '3013': '晟銘電',
  '3706': '神達',
  '6117': '迎廣',
  '6206': '飛捷',
  '6414': '樺漢',
  '8210': '勤誠',

  // 散熱／電源／PCB／載板／被動元件／零組件／連接器
  '2308': '台達電',
  '3017': '奇鋐',
  '3324': '雙鴻',
  '2486': '一詮',
  '3653': '健策',
  '8996': '高力',
  '2383': '台光電',
  '3037': '欣興',
  '8046': '南電',
  '3189': '景碩',
  '2368': '金像電',
  '2313': '華通',
  '2367': '燿華',
  '3044': '健鼎',
  '4958': '臻鼎-KY',
  '5469': '瀚宇博',
  '6191': '精成科',
  '6213': '聯茂',
  '6269': '台郡',
  '6274': '台燿',
  '2327': '國巨*',
  '2492': '華新科',
  '2456': '奇力新',
  '3023': '信邦',
  '3533': '嘉澤',
  '6285': '啟碁',
  '2474': '可成',
  '2354': '鴻準',
  '2360': '致茂',
  '2385': '群光',
  '6412': '群電',

  // 網通／光通訊／電信／電子通路／資訊服務
  '2345': '智邦',
  '2332': '友訊',
  '2419': '仲琦',
  '3380': '明泰',
  '3596': '智易',
  '3704': '合勤控',
  '4906': '正文',
  '4979': '華星光',
  '5388': '中磊',
  '6442': '光聖',
  '2412': '中華電',
  '3045': '台灣大',
  '4904': '遠傳',
  '3702': '大聯大',
  '3036': '文曄',
  '2347': '聯強',
  '2453': '凌群',
  '3029': '零壹',
  '6112': '邁達特',
  '6214': '精誠',

  // 光電／鏡頭／面板／機器人視覺
  '3008': '大立光',
  '3406': '玉晶光',
  '3019': '亞光',
  '2393': '億光',
  '2406': '國碩',
  '3481': '群創',
  '2409': '友達',
  '6116': '彩晶',
  '8069': '元太',
  '6176': '瑞儀',
  '4934': '太極',
  '6443': '元晶',

  // 金融保險（金控／銀行／證券／租賃）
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
  '2887': '台新新光金',
  '2883': '凱基金',
  '2889': '國票金',
  '2801': '彰銀',
  '2812': '台中銀',
  '2834': '臺企銀',
  '2838': '聯邦銀',
  '2845': '遠東銀',
  '2855': '統一證',
  '6005': '群益證',
  '5871': '中租-KY',
  '5876': '上海商銀',
  '9941': '裕融',

  // 航運（貨櫃／散裝／航空／物流）
  '2603': '長榮',
  '2609': '陽明',
  '2615': '萬海',
  '2618': '長榮航',
  '2610': '華航',
  '2605': '新興',
  '2606': '裕民',
  '2612': '中航',
  '2634': '漢翔',
  '2637': '慧洋-KY',
  '5608': '四維航',
  '6757': '台灣虎航',

  // 重電／電線電纜／機械／工具機／機器人
  '1519': '華城',
  '1513': '中興電',
  '1503': '士電',
  '1504': '東元',
  '1514': '亞力',
  '1590': '亞德客-KY',
  '2049': '上銀',
  '4583': '台灣精銳',
  '1605': '華新',
  '1608': '華榮',
  '1609': '大亞',
  '1612': '宏泰',
  '1618': '合機',

  // 塑化／鋼鐵／水泥／營建／食品／百貨／汽車／紡織／生技
  '1301': '台塑',
  '1303': '南亞',
  '1326': '台化',
  '6505': '台塑化',
  '1304': '台聚',
  '1312': '國喬',
  '1314': '中石化',
  '2002': '中鋼',
  '2014': '中鴻',
  '2027': '大成鋼',
  '1101': '台泥',
  '1102': '亞泥',
  '1216': '統一',
  '1210': '大成',
  '2912': '統一超',
  '2915': '潤泰全',
  '5904': '寶雅*',
  '2201': '裕隆',
  '2207': '和泰車',
  '2206': '三陽工業',
  '1402': '遠東新',
  '1476': '儒鴻',
  '1477': '聚陽',
  '9910': '豐泰',
  '9904': '寶成',
  '9921': '巨大',
  '9914': '美利達',
  '2542': '興富發',
  '5522': '遠雄',
  '1795': '美時',
  '4743': '合一',
  '6446': '藥華藥',
  '6472': '保瑞'
});

/** @type {Readonly<Record<string, string>>} */
export const BUILTIN_STOCK_SECTORS = Object.freeze({
  '0050': '市值型 ETF',
  '0051': '市值型 ETF',
  '0052': '科技型 ETF',
  '0053': '電子型 ETF',
  '0055': '金融型 ETF',
  '0056': '高股息 ETF',
  '006208': '市值型 ETF',
  '00631L': '槓桿型 ETF',
  '00632R': '反向型 ETF',
  '00635U': '商品期貨 ETF',
  '00637L': '槓桿型 ETF',
  '00642U': '商品期貨 ETF',
  '00646': '海外市值 ETF',
  '00662': '海外科技 ETF',
  '00670L': '槓桿型 ETF',
  '00675L': '槓桿型 ETF',
  '00676R': '反向型 ETF',
  '00679B': '美債 ETF',
  '00680L': '美債槓桿 ETF',
  '00687B': '美債 ETF',
  '00692': '市值型 ETF',
  '00701': '高股息 ETF',
  '00713': '高股息低波 ETF',
  '00720B': '公司債 ETF',
  '00725B': '公司債 ETF',
  '00751B': '公司債 ETF',
  '00757': '海外科技 ETF',
  '00772B': '公司債 ETF',
  '00830': '海外半導體 ETF',
  '00850': 'ESG 市值 ETF',
  '00878': '高股息 ETF',
  '00881': '科技型 ETF',
  '00891': '半導體 ETF',
  '00892': '半導體 ETF',
  '00900': '高股息 ETF',
  '00915': '高股息 ETF',
  '00918': '高股息 ETF',
  '00919': '高股息 ETF',
  '00922': '市值型 ETF',
  '00923': '低碳市值 ETF',
  '00929': '科技高息 ETF',
  '00934': '高股息 ETF',
  '00935': '科技型 ETF',
  '00936': '高股息 ETF',
  '00937B': '投等債 ETF',
  '00939': '高股息 ETF',
  '00940': '高股息 ETF',
  '00946': '科技高息 ETF',
  '00950B': '公司債 ETF',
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
  '8299': '半導體業 / NAND 控制晶片',
  '3105': '半導體業 / 砷化鎵晶圓代工',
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
  '3706': '電腦及週邊設備業 / AI 伺服器',
  '8210': '電腦及週邊設備業 / 伺服器機殼',
  '3017': 'AI 伺服器散熱模組',
  '3324': 'AI 水冷與散熱模組',
  '3653': '電子零組件業 / 均熱片與散熱',
  '8996': '電機機械 / 液冷散熱設備',
  '2383': '電子零組件業 / 銅箔基板 CCL',
  '3037': '電子零組件業 / ABF 載板',
  '8046': '電子零組件業 / ABF 載板',
  '3189': '電子零組件業 / IC 載板',
  '2368': '電子零組件業 / 伺服器 PCB',
  '2313': '電子零組件業 / HDI 與衛星 PCB',
  '3044': '電子零組件業 / PCB',
  '4958': '電子零組件業 / 軟板與 PCB 龍頭',
  '6274': '電子零組件業 / 銅箔基板 CCL',
  '2327': '電子零組件業 / 被動元件龍頭',
  '2492': '電子零組件業 / 被動元件',
  '3533': '電子零組件業 / CPU 插槽與連接器',
  '2345': '通信網路業 / AI 交換器龍頭',
  '6285': '通信網路業 / 車用與網通',
  '5388': '通信網路業 / 寬頻網通',
  '4979': '通信網路業 / 光通訊',
  '6442': '通信網路業 / 光通訊元件',
  '3008': '光電業 / 光學鏡頭龍頭',
  '3406': '光電業 / 光學鏡頭',
  '3019': '光電業 / 光學鏡頭',
  '3481': '光電面板景氣循環股',
  '2409': '光電面板景氣循環股',
  '6116': '光電面板業',
  '8069': '光電業 / 電子紙龍頭',
  '2474': '電子零組件業 / 機殼',
  '2354': '其他電子業 / 機殼與散熱',
  '2360': '其他電子業 / 量測設備',
  '3702': '電子通路業',
  '3036': '電子通路業',
  '2347': '電子通路業',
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
  '2634': '航運業 / 航太軍工',
  '2637': '航運業 / 散裝航運',
  '1519': '電機機械 / 重電變壓器',
  '1513': '電機機械 / 重電設備',
  '1503': '電機機械 / 重電設備',
  '1504': '電機機械 / 馬達與家電',
  '1514': '電機機械 / 重電配電',
  '1590': '電機機械 / 氣動元件',
  '2049': '電機機械 / 傳動與機器人',
  '1605': '電器電纜',
  '1609': '電器電纜 / 綠能線纜',
  '1301': '塑膠工業',
  '1303': '塑膠工業',
  '1326': '化學工業',
  '6505': '油電燃氣業',
  '2002': '鋼鐵工業龍頭',
  '2027': '鋼鐵工業',
  '1101': '水泥工業',
  '1102': '水泥工業',
  '1216': '食品工業龍頭',
  '2912': '貿易百貨業 / 超商通路',
  '5904': '貿易百貨業 / 美妝生活通路',
  '2207': '汽車工業龍頭',
  '9910': '運動休閒 / 製鞋',
  '9921': '運動休閒 / 自行車',
  '1476': '紡織纖維 / 成衣代工',
  '1477': '紡織纖維 / 成衣代工',
  '1795': '生技醫療業 / 製藥',
  '6446': '生技醫療業 / 新藥研發',
  '6472': '生技醫療業 / CDMO 製藥'
});

/**
 * 內建上櫃（TPEx）代表標的集合（其餘內建普通股／上市 ETF 預設為 `twse`）。
 * @type {ReadonlySet<string>}
 */
const BUILTIN_TPEX_CODES = new Set([
  '00679B', '00687B', '00720B', '00725B', '00751B', '00772B', '00937B',
  '3105', '3260', '3264', '3324', '3529', '3680', '4966', '4979',
  '5274', '5347', '5425', '5483', '5608', '5904', '6147', '6182',
  '6223', '6274', '6488', '6515', '6643', '8069', '8086', '8299'
]);

/**
 * 將股票代號正規化（移除空白與 `.TW` / `.TWO` 後綴並轉大寫）。
 * @param {unknown} rawCode
 * @returns {string}
 */
function cleanCode(rawCode) {
  return String(rawCode ?? '').trim().replace(/\.(TW|TWO)$/i, '').toUpperCase();
}

/**
 * 解析產業別代碼或文字（支援證交所二碼產業代碼如 `'24'` -> `'半導體業'`）。
 * @param {unknown} rawSector
 * @param {string} [code]
 * @returns {string}
 */
export function resolveTwseIndustryName(rawSector, code = '') {
  const text = String(rawSector ?? '').trim();
  if (text && Object.hasOwn(TWSE_INDUSTRY_CODE_MAP, text)) {
    return TWSE_INDUSTRY_CODE_MAP[text] ?? text;
  }
  if (text && /^\d+$/.test(text)) {
    const padded = text.padStart(2, '0');
    if (Object.hasOwn(TWSE_INDUSTRY_CODE_MAP, padded)) {
      return TWSE_INDUSTRY_CODE_MAP[padded] ?? text;
    }
  }
  if (text && text !== '-' && text !== '－') return text;
  if (code && Object.hasOwn(BUILTIN_STOCK_SECTORS, code)) {
    return BUILTIN_STOCK_SECTORS[code] ?? '';
  }
  if (code.startsWith('00')) return 'ETF';
  return '';
}

/**
 * 將證交所民國日期（如 `1151201`、`115/12/01`）或西元日期（`20261201`、`2026-12-01`）轉為 ISO `YYYY-MM-DD`。
 * @param {unknown} rawDate
 * @returns {string | null}
 */
export function parseTwseDate(rawDate) {
  const text = String(rawDate ?? '').trim();
  if (!text) return null;
  const isoMatch = /^(\d{4})[-/]?(\d{2})[-/]?(\d{2})$/.exec(text);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }
  const rocMatch = /^(\d{2,3})[-/]?(\d{2})[-/]?(\d{2})$/.exec(text);
  if (rocMatch) {
    const year = Number(rocMatch[1]) + 1911;
    return `${year}-${rocMatch[2]}-${rocMatch[3]}`;
  }
  return null;
}

/**
 * 解析價格或成交量數值字串（容忍千分位逗號、`--`、空字串）。
 * @param {unknown} rawVal
 * @param {boolean} [allowZero]
 * @returns {number | null}
 */
function parseNumericField(rawVal, allowZero = false) {
  if (rawVal === undefined || rawVal === null) return null;
  const cleaned = String(rawVal).replaceAll(',', '').trim();
  if (!cleaned || cleaned === '--' || cleaned === '-' || cleaned === '---') return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  if (allowZero ? num < 0 : num <= 0) return null;
  return num;
}

/**
 * 解析證交所漲跌價差字串（如 `"+15.0000"`、`"-3.2000"`、`" 0.0000"`、`"X0.00"` 除權息不比較）。
 * @param {unknown} rawChange
 * @returns {number | null}
 */
function parseTwseChange(rawChange) {
  if (rawChange === undefined || rawChange === null) return null;
  const cleaned = String(rawChange).replaceAll(',', '').trim();
  if (!cleaned || cleaned === '--' || cleaned === '-' || /^[Xx]/.test(cleaned)) {
    return null;
  }
  const normalized = cleaned.replace(/^▲/, '+').replace(/^▼/, '-').replace(/\s+/g, '');
  const num = Number(normalized);
  if (!Number.isFinite(num)) return null;
  return Number(num.toFixed(4));
}

/**
 * 解析證交所 `STOCK_DAY_ALL` 回傳陣列，同時產出中文名稱字典與最新收盤快照。
 * @param {ReadonlyArray<TwseStockDayAllRow | Record<string, unknown>> | null | undefined} rows
 * @returns {{ dict: Record<string, DynamicStockInfo>, quotes: Record<string, TwseQuoteSnapshot> }}
 */
export function parseTwseStockDayAll(rows) {
  /** @type {Record<string, DynamicStockInfo>} */
  const dict = {};
  /** @type {Record<string, TwseQuoteSnapshot>} */
  const quotes = {};
  if (!Array.isArray(rows)) return { dict, quotes };

  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const row = /** @type {Record<string, unknown>} */ (raw);
    const code = cleanCode(row.Code ?? row.code ?? row.SecuritiesCompanyCode);
    const name = String(row.Name ?? row.name ?? row.CompanyName ?? '').trim();
    if (!code || !name) continue;

    const market = row.SecuritiesCompanyCode ? 'tpex' : 'twse';
    const sector = resolveTwseIndustryName(row.Sector ?? row.sector ?? '', code);
    dict[code] = { name, sector, market };

    const date = parseTwseDate(row.Date ?? row.date);
    const open = parseNumericField(row.OpeningPrice ?? row.Open ?? row.open);
    const high = parseNumericField(row.HighestPrice ?? row.High ?? row.high);
    const low = parseNumericField(row.LowestPrice ?? row.Low ?? row.low);
    const close = parseNumericField(row.ClosingPrice ?? row.Close ?? row.close);
    const change = parseTwseChange(row.Change ?? row.change);
    const volume = parseNumericField(row.TradeVolume ?? row.TradingShares ?? row.volume, true);

    quotes[code] = {
      code,
      name,
      date,
      open,
      high,
      low,
      close,
      change,
      volume
    };
  }

  return { dict, quotes };
}

/**
 * 解析證交所 `opendata/t187ap03_L`（或櫃買公司基本資料）回傳陣列，擷取公司簡稱與中文產業別。
 * @param {ReadonlyArray<TwseCompanyInfoRow | Record<string, unknown>> | null | undefined} rows
 * @param {string} [defaultMarket='twse']
 * @returns {Record<string, DynamicStockInfo>}
 */
export function parseTwseCompanyInfo(rows, defaultMarket = 'twse') {
  /** @type {Record<string, DynamicStockInfo>} */
  const dict = {};
  if (!Array.isArray(rows)) return dict;

  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const row = /** @type {Record<string, unknown>} */ (raw);
    const code = cleanCode(row['公司代號'] ?? row.Code ?? row.SecuritiesCompanyCode ?? row.code);
    const name = String(
      row['公司簡稱'] ?? row.CompanyAbbreviation ?? row.Name ?? row.name ?? row['公司名稱'] ?? row.CompanyName ?? ''
    ).trim();
    if (!code || !name) continue;

    const rawIndustry = row['產業別'] ?? row.Sector ?? row.SecuritiesIndustryCode ?? row.sector ?? '';
    const sector = resolveTwseIndustryName(rawIndustry, code);
    const market = String(row.market ?? (row.SecuritiesCompanyCode ? 'tpex' : defaultMarket)).trim().toLowerCase() || defaultMarket;
    dict[code] = { name, sector, market };
  }

  return dict;
}

/**
 * 相容解析 `data/tw-stock-names.json` 靜態檔內容（支援字串或物件、`{ stocks: {...} }` 或扁平映射）。
 * @param {unknown} payload
 * @returns {Record<string, DynamicStockInfo>}
 */
export function parseStockNamesPayload(payload) {
  /** @type {Record<string, DynamicStockInfo>} */
  const dict = {};
  if (!payload) return dict;

  /** @type {unknown} */
  let root = payload;
  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    if (!trimmed) return dict;
    try {
      root = JSON.parse(trimmed);
    } catch {
      return dict;
    }
  }
  if (!root || typeof root !== 'object' || Array.isArray(root)) return dict;

  const container = /** @type {Record<string, unknown>} */ (root);
  const stocksObj = (container.stocks && typeof container.stocks === 'object' && !Array.isArray(container.stocks))
    ? /** @type {Record<string, unknown>} */ (container.stocks)
    : (container.dict && typeof container.dict === 'object' && !Array.isArray(container.dict))
      ? /** @type {Record<string, unknown>} */ (container.dict)
      : container;

  for (const [rawKey, rawVal] of Object.entries(stocksObj)) {
    if (rawKey === 'updatedAt' || rawKey === 'source' || rawKey === 'version') continue;
    const code = cleanCode(rawKey);
    if (!code) continue;

    if (typeof rawVal === 'string') {
      const name = rawVal.trim();
      if (!name) continue;
      dict[code] = {
        name,
        sector: resolveTwseIndustryName('', code),
        market: BUILTIN_TPEX_CODES.has(code) ? 'tpex' : 'twse'
      };
      continue;
    }

    if (rawVal && typeof rawVal === 'object') {
      const item = /** @type {Record<string, unknown>} */ (rawVal);
      const name = String(item.name ?? item.stock_name ?? '').trim();
      if (!name) continue;
      const sector = resolveTwseIndustryName(item.sector ?? item.industry_category ?? '', code);
      const market = String(item.market ?? item.type ?? (BUILTIN_TPEX_CODES.has(code) ? 'tpex' : 'twse')).trim().toLowerCase();
      dict[code] = { name, sector, market };
    }
  }

  return dict;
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
 * 從字串或物件結構抽取 `{ name, enName, sector, market }`。
 * @param {string | StockMetaLike | DynamicStockInfo | undefined | null} entry
 * @returns {{ name: string, enName: string, sector: string, market: string }}
 */
function unpackMeta(entry) {
  if (!entry) return { name: '', enName: '', sector: '', market: '' };
  if (typeof entry === 'string') return { name: entry.trim(), enName: '', sector: '', market: '' };
  return {
    name: String(entry.name ?? '').trim(),
    enName: 'enName' in entry ? String(entry.enName ?? '').trim() : '',
    sector: String(entry.sector ?? '').trim(),
    market: 'market' in entry ? String(entry.market ?? '').trim().toLowerCase() : ''
  };
}

/**
 * 自物件字典或陣列中依股票代號查詢對應欄位。
 * @param {Record<string, string | StockMetaLike | DynamicStockInfo> | ReadonlyArray<StockMetaLike> | null | undefined} source
 * @param {string} code
 * @returns {{ name: string, enName: string, sector: string, market: string }}
 */
function lookupFromSource(source, code) {
  if (!source) return { name: '', enName: '', sector: '', market: '' };
  if (Array.isArray(source)) {
    const found = source.find(item => item && cleanCode(item.code) === code);
    return unpackMeta(found);
  }
  const mapRecord = /** @type {Record<string, string | StockMetaLike | DynamicStockInfo>} */ (source);
  if (Object.hasOwn(mapRecord, code)) {
    return unpackMeta(mapRecord[code]);
  }
  return { name: '', enName: '', sector: '', market: '' };
}

/**
 * 合併自訂名稱、預設清單、動態證交所／FinMind 字典與內建字典，解析完整股票顯示資訊。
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
      market: 'twse',
      isKnown: true
    };
  }

  const custom = lookupFromSource(options.customNames, normalized);
  const preset = lookupFromSource(options.presets, normalized);
  const dynamic = lookupFromSource(options.dynamicDict, normalized);
  const hasBuiltin = Object.hasOwn(BUILTIN_STOCK_NAMES, normalized);
  const builtinName = hasBuiltin ? (BUILTIN_STOCK_NAMES[normalized] ?? '') : '';
  const builtinSector = Object.hasOwn(BUILTIN_STOCK_SECTORS, normalized) ? (BUILTIN_STOCK_SECTORS[normalized] ?? '') : '';
  const builtinMarket = hasBuiltin ? (BUILTIN_TPEX_CODES.has(normalized) ? 'tpex' : 'twse') : '';

  const foundName = [custom.name, preset.name, dynamic.name, builtinName].find(name => name && name !== normalized);
  const enName = custom.enName || preset.enName || dynamic.enName || '';
  const sector = custom.sector || preset.sector || dynamic.sector || builtinSector || '台股觀測標的';
  const market = custom.market || preset.market || dynamic.market || builtinMarket || '';

  return {
    code: normalized,
    name: foundName || normalized,
    enName,
    sector,
    market,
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

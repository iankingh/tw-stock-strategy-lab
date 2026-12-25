# 台股策略實驗室

[![每日行情排程](https://github.com/iankingh/tw-stock-strategy-lab/actions/workflows/daily-price-tracking.yml/badge.svg?branch=main&event=schedule)](https://github.com/iankingh/tw-stock-strategy-lab/actions/workflows/daily-price-tracking.yml?query=branch%3Amain+event%3Aschedule)
[![行情異常稽核](https://github.com/iankingh/tw-stock-strategy-lab/actions/workflows/tracking-incidents.yml/badge.svg?branch=main&event=schedule)](https://github.com/iankingh/tw-stock-strategy-lab/actions/workflows/tracking-incidents.yml?query=branch%3Amain+event%3Aschedule)

追蹤台灣加權指數（`TAIEX`）與追蹤清單內個股的盤前收盤預估、漲跌方向與實際收盤，並提供互動式日 K、44 日葛蘭碧情境走勢、布林通道、MACD 與關鍵 K 線分析。[開啟線上工作站](https://iankingh.github.io/tw-stock-strategy-lab/)

> **本工具僅供技術分析教學與研究參考。模擬結果不代表實際未來走勢，也不構成投資建議。**

[工作站操作指南](docs/guides/workstation.md) · [文件索引](docs/README.md) · [專案協作指引](AGENTS.md)

![工作站顯示加權指數日 K、均線、MACD 與右側情境分析](docs/images/workstation.png)

畫面使用儲存庫內截至 2026-12-24 的歷史資料。選擇「大盤」或觀察清單內的個股，再點選 K 棒查看該交易日的指標。

[工作站架構與發布流程圖](docs/architecture/flow.md) · [版本紀錄](docs/decisions.md) · [正式發布](https://github.com/iankingh/tw-stock-strategy-lab/releases/tag/v1.0.0)

## 快速啟動與部署

### 本機執行

純前端原生 JavaScript 與 SVG，已內附預編譯的 `assets/css/workstation.css` 和自訂樣式 `assets/css/custom.css`。在專案根目錄啟動本機靜態伺服器即可開啟：

```sh
git clone https://github.com/iankingh/tw-stock-strategy-lab.git
cd tw-stock-strategy-lab
python3 -m http.server 8000
```

接著開啟 [http://localhost:8000/](http://localhost:8000/)（亦可用 GitHub **Code → Download ZIP** 下載後啟動）。

修改 Tailwind 類別後，請依[開發與檢查指令](docs/operations.md#開發與檢查指令)重新編譯並提交 CSS。

### 部署到 GitHub Pages

1. 將專案推送至 `main`，保留根目錄的 `index.html` 與 `assets/`、`shared/`、`data/` 相對路徑。
2. 於儲存庫 **Settings → Pages** 將 **Source** 設為 **Deploy from a branch**，選擇 **`main`** 與 **`/(root)`** 並儲存。

## 預測與資料追蹤

- **正式追蹤清單**　網頁與排程共用 [tracked-stocks.json](data/tracked-stocks.json)。非空的 `data/tracked-stocks.csv` 優先。增減標的時請一併設定[追蹤期間](docs/operations.md#自訂觀察清單與排程追蹤標的)。
- **每日發布**　交易日台灣時間 06:00 起、09:00 前完成盤前預測，17:00 與 17:45 排程補收盤。可查看[每月行情 CSV](data/daily-price-tracking/)、[五日路徑](data/daily-price-tracking/paths/)與[異常月報](data/tracking-incidents/)。
- **模型與研究**　[預測模型與發布格式](docs/forecast.md)說明盤前與圖表的共用推算規則。[研究指南](docs/research/README.md)提供個股、大盤和五日回測報告與重現指令。

## 專案目錄結構

```text
tw-stock-strategy-lab/
├── index.html                  # 工作站首頁（GitHub Pages 入口）
├── assets/
│   ├── css/                    # Tailwind 編譯檔與自訂樣式
│   ├── js/                     # 工作站入口與前端功能模組
│   └── licenses/               # 第三方授權
├── shared/                     # 網頁與排程共用模組（模型、日曆、CSV 等）
│   ├── stocks/                 # 股名字典、搜尋、追蹤設定與生效期間
│   ├── indicators/             # 漲跌、K 線型態、技術指標與葛蘭碧法則
│   ├── screenshot/             # SVG、策略圖卡與 PNG 匯出
│   └── signals/                # 外部訊號與夜盤解析
├── scripts/                    # GitHub Actions 執行的排程、補抓、稽核與績效腳本
│   └── tracking/               # 盤前與收盤作業、待命和補跑判斷
├── data/                       # 每月盤前／收盤 CSV、五日路徑 JSON、大盤日 K 與異常月報
├── docs/                       # 文件索引、協作分工、模型、維運與決策
│   ├── architecture/           # 頁面 API 與外部服務
│   ├── guides/                 # 工作站操作指南
│   ├── research/               # 研究指南與歷史試算紀錄
│   └── verification/           # 工作站驗收清單
├── research/                   # 回測腳本、輸入資料與輸出結果
│   ├── inputs/                 # 封存行情與固定六檔研究清單
│   ├── parameters/             # 歷史研究參數
│   └── reports/                # 個股、大盤與五日回測報告
├── test/                       # 依功能分組的 Node.js 測試與共用測試資料
└── .github/workflows/          # 程式碼驗證、每日行情、備援與異常稽核
```

## 授權

本專案程式碼採用 [MIT License](LICENSE)。證交所與 FinMind 行情依各資料來源條款使用（[證交所交易資訊使用規範](https://www.twse.com.tw/zh/products/information/use.html) · [FinMind 文件](https://finmind.github.io/tutor/TaiwanMarket/Technical/)）；預編譯樣式使用 Tailwind CSS，詳見 [第三方授權聲明](assets/licenses/tailwind-LICENSE)。

---
name: verify-stock-workstation
description: 驗收台股工作站、預測模型和每日行情排程的變更，核對手機與桌面操作、發布格式及補跑行為。
---

# 驗收台股工作站

1. 讀取根目錄的 [AGENTS.md](../../AGENTS.md) 與[驗收清單](../../docs/verification/workstation.md)，依差異判斷檢查範圍。
2. 執行 Node.js 測試與共用模組型別檢查。介面、模型或排程有變動時，完成驗收清單中相應的人工或批次檢查。
3. 記錄指令、結果與欠缺的證據。驗證使用現有測試、唯讀指令或暫存資料。正式補跑依任務授權與[維運手冊](../../docs/operations.md)執行。

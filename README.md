# WorldBox 地圖工坊

在瀏覽器中生成世界、比較陸路與航道，再將選定的地圖匯出為 WorldBox 存檔。這是非官方工具，檔案只在瀏覽器內處理。

**工坊 v0.6.12** · 地形演算法 v0.6.11 · 匯出格式 `saveVersion = 17`

![歐洲型「遠島 134」的遊戲地格，16 × 9 區塊](./docs/coast.png)

## 離線使用

1. 下載並解壓整份專案，保留 [WorldBox-Map-Lab](./WorldBox-Map-Lab/) 的內部結構。
2. 使用新版 Chrome 或 Edge 雙擊開啟 `WorldBox-Map-Lab/index.html`。無須安裝套件或啟動伺服器。
3. 選擇風格、尺寸、種子和環境，按「套用並生成」，在「遊戲地格」檢查地圖。也可按「載入設定」重現[上圖](./docs/coast.json)或[東亞型範例](./docs/east-asia.json)。
4. 比較「原始地形」、「保留陸橋」與「開通海峽」。按「儲存設定」保留種子、演算法版本與選定方案。
5. 按「匯出 ZIP」，輸入世界名稱和空槽號碼，使用內建空白範本下載。[查看匯出畫面](./docs/export.png)

例如槽號填 `52`，解壓後會有一個 `save52/` 資料夾，裡面含五個存檔檔案。請先備份，確認槽位未使用再複製。網頁無法查詢空槽，也不會自動寫入遊戲目錄。若要自行安排資料夾，可選「五個檔案平放」。

**已知限制**　v0.6.12 的內建空白範本已通過瀏覽器往返檢查，尚未進行 WorldBox 載入與回存測試。地形評分無法保證遊戲中的實際戰爭、建城或船隻行為。

## 專案導覽

| 位置 | 內容 |
| --- | --- |
| [PLAN.md](./PLAN.md) | 開發進度、待辦、決策和版本索引 |
| [TECHNICAL.md](./TECHNICAL.md) | 存檔結構、地形演算法、測試紀錄和限制 |
| [AGENTS.md](./AGENTS.md) | 協作方式、修改範圍與驗證原則 |
| [WorldBox-Map-Lab/](./WorldBox-Map-Lab/) | 可獨立離線使用的網頁 |
| [tests/](./tests/) 和 [fixtures/](./fixtures/) | 自動化檢查與跨版本測試資料 |
| [docs/](./docs/) | 遊戲地格、範例設定及 v0.6.12 驗證紀錄 |

第一階段移交包含目前版本和可獨立執行的測試。原始存檔、遊戲測試槽、完整歷史圖庫與歷版 ZIP 留在原工作區。舊版文件中的本機測試指令供追溯，這份副本的執行方式如下。本次網站含內建空白統計庫，範本來源見[技術筆記](./TECHNICAL.md#v0612)。

## 開發環境

以下指令只供開發與測試。可放在雲端開發環境的初始設定，於儲存庫根目錄執行。使用 Node.js 22 以上和 npm，已在 Node.js 24 驗證。第一次取得套件與瀏覽器需要網路。

```sh
npm ci
npx playwright install --with-deps chromium
```

已有 Chromium 系統依賴的環境可用 `npx playwright install chromium`。瀏覽器測試預設使用 Playwright 的 Chromium。若使用環境已安裝的 Chrome 或 Edge，可將環境變數 `MAPLAB_BROWSER` 設為 `chrome` 或 `msedge`。

| 指令 | 檢查內容 |
| --- | --- |
| `npm test` | 程式語法、前端資源、文件連結、歷史設定和 G35 島嶼與氣候 |
| `npm run test:browser` | G39 離線匯出、個人資料隔離、錯誤輸入、記憶體封裝與模擬網站子路徑 |
| `npm run test:replay` | G40 的 26 組 v0.6.11 和 44 組較早期設定，在瀏覽器中逐份匯出並核對 |
| `npm run test:coast` | G37 的 90 組海岸與大島面積回歸 |
| `npm run test:terrain` | 較長的地形、排水、內海、島嶼比例和稀有巨型島測試 |
| `npm run preview:coast` | 以遊戲地格重建六組海岸滑桿圖，輸出至 `驗證輸出/v0.6.11-驗證/遊戲地格對照.html` |
| `npm run release:zip` | 驗證後在根目錄建立新版離線網站 ZIP，同名檔存在時停止 |

一般修改先跑 `npm test`，依受影響功能加跑相關檢查。測試資料的來源和像素核對方式見[技術筆記](./TECHNICAL.md#github-import)。

## GitHub Pages

[開啟線上工坊](https://reymnbvv-crypto.github.io/WorldBoxMapLab/) · [查看部署紀錄](https://github.com/reymnbvv-crypto/WorldBoxMapLab/actions/workflows/pages.yml)

當 `main` 的 `WorldBox-Map-Lab/` 或 [Pages 工作流程](./.github/workflows/pages.yml) 有變更時，GitHub Actions 會執行 `npm test` 和 `npm run test:browser`。兩項都通過後，只發布前端目錄的內容。可在 Actions 選擇「Run workflow」並指定 `main` 重新部署。網站在瀏覽器內處理地圖與存檔，離線版仍可直接開啟。

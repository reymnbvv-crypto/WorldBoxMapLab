// 只發布一份 Studio 資源。兩個舊書籤在靜態子路徑中回到同一首頁，保留查詢參數與錨點。
import {mkdirSync,writeFileSync} from 'node:fs'

const dist = new URL('../dist/', import.meta.url)
const bookmark = `<!doctype html>
<html lang="zh-Hant-TW">
<head>
  <meta charset="utf-8">
  <title>前往 WorldBox 地圖工坊</title>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="canonical" href="../">
  <script>location.replace('../' + location.search + location.hash)</script>
  <noscript><meta http-equiv="refresh" content="0;url=../"></noscript>
</head>
<body><a href="../">開啟 WorldBox 地圖工坊</a></body>
</html>
`
for (const name of ['studio/','classic/']) {
  const dir=new URL(name,dist)
  mkdirSync(dir)
  writeFileSync(new URL('index.html',dir),bookmark,{flag:'wx'})
}

import type { Decoded } from '../sources/recognition'

// 快速與進階匯入共用一張已確認的壓縮原圖。無檔名、不持有解碼影像、不寫入設定。
type Original = Pick<Decoded, 'blob' | 'source'>
export const original: {current?: Original} = {}

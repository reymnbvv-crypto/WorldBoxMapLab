import type { Variant } from '../engine'
import type { Sheet, Tiles } from '../editor/model'
import type { Settings } from '../settings/types'

// 一次只交給檢視、分析、組合工具所需的候選。空白編輯層也有完整的座標與格距。
export type Surface={id:string,name:string,sheet:Sheet,oldLocks?:Tiles,base:Variant,settings:Settings}

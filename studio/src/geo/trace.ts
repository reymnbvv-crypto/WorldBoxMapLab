import { visible, type Sheet, type Tiles } from '../editor/model'
import { isSea, mountainGrade } from '../editor/catalog'

export type EditKind='ridge'|'river'|'shore'|'terrain'|'plants'

// 只讀有修改的分頁，累積到下一次連動。歷史步驟繼續共用其他分頁。
export function traced(prev:Sheet|null,s:Sheet,label:string):Sheet {
  if(prev?.layers===s.layers||prev&&(prev.w!==s.w||prev.h!==s.h)||!s.layers.length)return s
  if(label.startsWith('地理連動')||label.startsWith('自然延伸'))return s
  let ridge=0,river=0,shore=0,ground=0,plants=0
  const pages:Tiles={},trace={...s.trace}
  const old=new Map(prev?.layers.map(l=>[l.id,l]))
  for(const l of s.layers){
    const was=old.get(l.id)
    if(l.kind!=='layer'||!visible(s,l)||l.tiles===was?.tiles&&l.detail===was.detail)continue
    const keys=new Set([...Object.keys(l.tiles),...Object.keys(was?.tiles??{})])
    for(const key of keys){
      const k=+key,a=l.tiles[k],b=was?.tiles[k],d=l.detail?.[k],e=was?.detail?.[k]
      if(a===b&&d===e)continue
      for(let j=0;j<4096;j++){
        const x=a?.[j]??0,y=b?.[j]??0
        if(x===y&&(d?.[j]??0)===(e?.[j]??0))continue
        if(!pages[k])trace[k]=pages[k]=trace[k]?.slice()??new Uint8Array(4096)
        pages[k][j]=255
        if(((d?.[j]??0)&12)>=8||((e?.[j]??0)&12)>=8)river++
        else if(mountainGrade(x)||mountainGrade(y))ridge++
        else if(isSea(x)||isSea(y)||x===4)shore++
        else if(x>9)plants++
        else ground++
      }
    }
  }
  const n=Math.max(river,ridge,shore,ground,plants)
  if(!n)return s
  const lastKind:EditKind=label.includes('河流')||n===river?'river':label.includes('山脈')||n===ridge?'ridge':
    n===shore?'shore':n===plants?'plants':'terrain'
  return {...s,trace,lastKind}
}

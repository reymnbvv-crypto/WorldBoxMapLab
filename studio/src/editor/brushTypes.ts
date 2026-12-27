// 工程與預設共用。僅含純資料，編號對應固定的筆色表，避免把目前地圖的索引存入預設。
export const precisionModes={
  tile:'地格',height:'高程',depth:'水域',biome:'群系',vegetation:'植被',frost:'冰雪',mix:'混合',
} as const
export interface Precision {
  mode:keyof typeof precisionModes
  strength:number
  hardness:number
  density:number
  spacing:number
  angle:number
  aspect:number
  edge:'hard'|'soft'|'rough'
  pressure:'off'|'size'|'strength'
  feather:boolean
  seed:string
  heightAction:'set'|'raise'|'lower'|'flatten'|'smooth'|'ramp'|'sample'
  height:number
  increment:number
  coast:boolean
  waterAction:'set'|'deeper'|'shallower'|'gradient'|'river'|'lake'
  depth:number
  biome:number
  soil:'same'|'low'|'high'
  plant:'add'|'remove'
  gap:number
  ice:'freeze'|'thaw'
  surface:'all'|'land'|'sea'|'water'|'soil'|'peak'
  minZ:number
  maxZ:number
  allowed:number[]
  mix:{ink:number,weight:number}[]
}
export const topZ=16640
export const defaultPrecision:Precision={
  mode:'tile',strength:100,hardness:100,density:100,spacing:1,angle:0,aspect:55,
  edge:'hard',pressure:'off',feather:false,seed:'731',
  heightAction:'set',height:3600,increment:1400,coast:false,waterAction:'set',depth:1,
  biome:0,soil:'same',plant:'add',gap:0,ice:'freeze',surface:'all',minZ:0,maxZ:topZ,allowed:[],
  mix:[{ink:14,weight:55},{ink:10,weight:25},{ink:4,weight:15},{ink:7,weight:5}],
}

// 取自地形引擎的高程級距。無海岸距離的手繪格以 400 為沙岸上限。
// 只有手動操作需要數值時才為缺乏原始高程的格子推估基準。
export function heightInk(z:number) {
  return z>10300?9:z>7100?8:z>4650?7:z>2440?6:z>400?5:4
}
export const estimatedZ=[0,0,0,0,240,1200,3600,5800,8600,12500]

export function parsePrecision(raw:unknown):Precision {
  function valid(ok:unknown):asserts ok {
    if(!ok)throw Error('筆刷參數或混合比例無效，請檢查檔案。')
  }
  const p=raw as Precision
  const int=(n:number,min:number,max:number)=>Number.isInteger(n)&&n>=min&&n<=max
  const ink=(n:number)=>int(n,1,94)
  valid(p&&Object.hasOwn(precisionModes,p.mode)&&typeof p.mode==='string'&&
    int(p.strength,1,100)&&int(p.hardness,0,100)&&int(p.density,1,100)&&int(p.spacing,1,257)&&
    int(p.angle,-180,180)&&int(p.aspect,1,100)&&['hard','soft','rough'].includes(p.edge)&&
    ['off','size','strength'].includes(p.pressure)&&typeof p.feather==='boolean'&&
    typeof p.seed==='string'&&p.seed.length<=48&&!/[\u0000-\u001f\u007f]/.test(p.seed)&&
    ['set','raise','lower','flatten','smooth','ramp','sample'].includes(p.heightAction)&&
    int(p.height,0,topZ)&&int(p.increment,1,topZ)&&typeof p.coast==='boolean'&&
    ['set','deeper','shallower','gradient','river','lake'].includes(p.waterAction)&&int(p.depth,1,3)&&
    int(p.biome,0,22)&&['same','low','high'].includes(p.soil)&&['add','remove'].includes(p.plant)&&
    int(p.gap,0,16)&&['freeze','thaw'].includes(p.ice)&&
    ['all','land','sea','water','soil','peak'].includes(p.surface)&&int(p.minZ,0,topZ)&&int(p.maxZ,0,topZ)&&
    p.minZ<=p.maxZ&&Array.isArray(p.allowed)&&p.allowed.length<=94&&p.allowed.every(ink)&&
    Array.isArray(p.mix)&&p.mix.length>=1&&p.mix.length<=94&&p.mix.every(a=>a&&ink(a.ink)&&int(a.weight,1,100)))
  const clean=Object.fromEntries(Object.keys(defaultPrecision).map(k=>[k,p[k as keyof Precision]])) as unknown as Precision
  clean.mix=p.mix.map(({ink,weight})=>({ink,weight}))
  return clean
}

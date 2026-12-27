import { engine, format, selectedOf, type Result, type Variant, type World } from '../engine'
import type { Settings } from '../settings/types'
import type { Point } from '../viewport/camera'

export type Layer = 'ridge' | 'rain' | 'river' | 'climate' | 'plant'
export type Quick = Exclude<Layer, 'rain'> | 'coast' | 'shelf'
export type Guard = Point & { r: number }
export type Island = Guard & { seed: number }
type Roll = { at: number } & Partial<Record<Layer, number>>
type Coast = { at: number; strength: number; shelf: number; seed: number; shelfSeed: number; keepIslands: boolean }
export type Reshape = {
  at: number; coast: number; interior: number; coastSeed: number; landSeed: number; keepIslands: boolean
  style: 'inherit' | 'A' | 'B' | 'C' | 'D' | 'E'; water: 'inherit' | 'on' | 'off'; limits: boolean
}
export type Group = Island & {
  type: string; terrain: string; shape: string; locked: boolean; count: number; companions: number
  companionSeed: number; angle: number; gap: number; area: number; bend: number; density: number
  scatter: number; rough: number; variation: number
}
export type Form = { group: number; index: number; main: boolean; locked: boolean; body: number[] }
type Work = {
  version: number; linked: boolean; origin?: Settings; groups: Group[]; rolls: Roll[]; coasts: Coast[]
  reshapes?: Reshape[]; guards?: Guard[]; sea?: unknown; chain?: boolean
}
type Salts = Record<Exclude<Layer, 'rain'>, number>
type Records = { salts: Salts; local: ({key: number} & Salts)[] }
type Source = Settings & {
  terrain?: { layers: {locked?: unknown; minZ?: unknown; z?: unknown} }
  contour?: Records & {water: boolean; lakes: number; release: boolean}
  heightPlan?: Records & {limits: {strength: number} | null}
  hydrology?: {water: boolean}
}
type Plan = {
  labels: Int32Array; sizes: number[]; total: number; order?: number[]; room?: ArrayLike<number>
  get?: (k: number) => {key: number}; overrides?: () => unknown[]; sourceKey?: (k: number) => number
}
type Output = {
  forms?: Form[]; divisions?: Plan; sourcePlan?: Plan
}
type Active = Variant & {
  sourceLand?: Uint8Array; remodelLand?: Uint8Array; protect: Uint8Array
  terrain?: {alt?: {movable?: Uint8Array}}
  coastStats?: {added: number; removed: number; islets: number}
  remodelStats?: {added: number; removed: number; raised: number; lowered: number; changedWater: number}
}

// 沿用 v0.16 的驗證、輪廓演算、種子與地圖編碼。預覽和正式套用都傳遞同一份設定。
type Grid = Result['b']
interface Runtime {
  core: {
    groups: (land: Uint8Array, w: number, h: number) => Plan
    coastDistance: (land: Uint8Array, w: number, h: number) => ArrayLike<number>
  }
  workshop: {
    defaults: () => Work; compact: (c: Settings) => Settings; initial: (c: Settings, origin: Settings) => Source
    preview: (r: Result, groups: Group[]) => Form[]
    layers: Layer[]
  }
  islands: {
    defaults: (type: string, seed: number) => Omit<Group, 'x' | 'y' | 'r'>
    title: (g: Group) => string; limit: number; maxRadius: (b: Grid) => number
    patterns: Record<string, [string, ...number[]]>; shapes: Record<string, string>; terrains: Record<string, string>
    validate: (groups: Group[], w: number, h: number) => Group[]
    build: (b: Grid, groups: Group[]) => Form[]
  }
  remodel: { defaults: (at: number) => Reshape }
  contour: { emptyRolls: () => Records }
  heightPlan: {
    apply: (c: Settings, limits: unknown, rolls: Records) => Source
    roll: (c: Settings, part: Layer, key?: number) => Source
  }
  adjust: {
    reroll: (r: Result, part: Quick, seed: number) => Settings
    add: (r: Result, point: Island) => Settings
    limit: number; maxRadius: (b: Grid) => number
    shape: (b: Grid, p: Island) => {body: number[]}
    check: (b: Grid, body: number[], land: ArrayLike<number>, protect?: Uint8Array) => void
  }
}
export const api = engine as unknown as Runtime
export const dice = () => crypto.getRandomValues(new Uint32Array(1))[0]
export const active = (v: Variant) => v as Active
export const message = (e: unknown) => e instanceof Error ? e.message : String(e)

export function model(world: World, original?: Settings) {
  const r = world.result
  const v = active(selectedOf(world))
  const c = r.c as Source
  const {forms = [], divisions, sourcePlan} = r as Output
  const work = c.workshop as Work | undefined ?? api.workshop.defaults()
  const origin = work.origin ?? original ?? api.workshop.compact(c)
  function combine(changes: Partial<Work>, input: Settings = c) {
    const base = {...input}
    delete base.workshop
    if (input.terrain && !input.contour && !input.elevation) {
      const rules = (sourcePlan ?? divisions)?.overrides?.()
      if (rules && (rules.length || input.divisions)) base.divisions = rules
    }
    const {reshapes = [], guards = [], sea = null, chain = false, ...edited} = {...work, origin, ...changes}
    if (reshapes.length || guards.length || sea) {
      base.workshop = {...edited, version: 2, chain, reshapes, guards, sea}
    } else if (edited.groups.length || edited.rolls.length || edited.coasts.length) {
      base.workshop = {...edited, version: 1}
    }
    return base
  }
  function withGroups(groups: Group[], linked: boolean) {
    // 刪除或移動島嶼時，移除不再對應任何主島或伴島的局部重算。
    const old = new Set(forms.map(f => f.body[0]))
    const kept = new Set(api.islands.build(r.b, groups).map(f => f.body[0]))
    const rolls = work.rolls.filter(a => !old.has(a.at) || kept.has(a.at))
    return combine({groups, rolls, linked})
  }
  return {r, v, c, forms, divisions, work, origin, combine, withGroups}
}
export type Model = ReturnType<typeof model>

export function landPlan({c, r, v, forms, divisions, work}: Model) {
  const {w,h} = r.b
  const {land,sourceLand} = v
  const plan = divisions ?? api.core.groups(land, w, h)
  const {sizes,labels} = plan
  const order = plan.order ?? sizes.map((_,i) => i).slice(1).sort((a,b) => sizes[b] - sizes[a])
  const room = plan.room ?? api.core.coastDistance(land, w, h)
  const anchors = new Int32Array(sizes.length).fill(-1)
  const manual = new Map<number,Form>()
  // 優先使用底圖上的陸格。岬角重算時可能消失，錨點須繼續指向原陸塊。
  for (let i = 0; i < land.length; i++) if (land[i]) {
    const k = labels[i], p = anchors[k]
    if (p < 0 || (sourceLand && sourceLand[i] !== sourceLand[p] ? sourceLand[i] : room[i] > room[p])) anchors[k] = i
  }
  for (const f of forms) {
    const k = labels[f.body[0]]
    anchors[k] = f.body[0]
    manual.set(k, f)
  }
  for (const {at} of [...work.coasts, ...work.rolls, ...work.reshapes ?? []]) if (at >= 0 && land[at]) anchors[labels[at]] = at

  function options(key: string) {
    const list: Record<string,string> = {all: '整張地圖'}
    work.groups.forEach((g,j) => {
      list['g' + j] = '第 ' + (j+1) + ' 組 · ' + api.islands.title(g) + (g.locked ? '（已鎖定）' : '')
    })
    const listed = new Set([...order.slice(0, 200), ...manual.keys()])
    if (key.startsWith('m') && labels[+key.slice(1)]) listed.add(labels[+key.slice(1)])
    for (const k of listed) {
      const i = anchors[k], f = manual.get(k)
      const name = f ? '第 ' + (f.group+1) + ' 組 · 島 ' + (f.index+1) : sizes[k] >= plan.total * .1 ? '大陸' : '島嶼'
      list['m' + i] = name + ' · ' + format(sizes[k]) + ' 格 (' + i%w + ', ' + Math.floor(i/w) + ')'
    }
    return list
  }
  function scope(key: string) {
    const all = key === 'all'
    const group = key.startsWith('g') ? +key.slice(1) : undefined
    const at = all || group != null ? -1 : +key.slice(1)
    const k = labels[at]
    const form = manual.get(k)
    const locked = !!form?.locked || (group != null && work.groups[group].locked)
    const synthetic = !!form || group != null
    const reshapes = work.reshapes ?? []
    const local = synthetic ? undefined : reshapes.find(a => a.at === at) ?? reshapes.find(a => a.at === -1)
    const loose = (a?: Reshape) => !!a?.interior && !a.limits
    const ridge = !!(loose(local) || all && reshapes.some(loose) || synthetic || !c.terrain || c.contour ||
      c.heightPlan?.limits?.strength && v.terrain?.alt?.movable?.some((n,i) => n && (all || labels[i] === k)))
    const baseWater = (c.contour ?? c.hydrology)?.water ?? !c.terrain?.layers.locked
    const water = (a?: Reshape) => a?.water === 'on' || (a?.water !== 'off' && baseWater)
    const allow: Record<Layer | 'all', boolean> = {
      ridge, rain: true, river: water(local) || all && reshapes.some(water), climate: true, plant: !!c.environment.vegetation, all: true,
    }
    return {all, group, at, k, locked, synthetic, allow}
  }
  return {plan, manual, options, scope, keyAt: (i: number) => labels[i] ? 'm' + anchors[labels[i]] : undefined}
}
export type Land = ReturnType<typeof landPlan>
export type Target = ReturnType<Land['scope']>

export function roll(m: Model, {plan, manual}: Land, target: Target, layer: Layer | 'all', linked: boolean) {
  const {group, at, all, allow, synthetic} = target
  const affected = group != null ? m.forms.filter(f => f.group === group).map(f => f.body[0]) :
    all ? [-1, ...m.forms.filter(f => !f.locked).map(f => f.body[0])] : [at]
  const rolls = m.work.rolls.map(a => ({...a}))
  let input = m.c
  for (const key of layer === 'all' ? api.workshop.layers : [layer]) {
    if (!allow[key]) continue
    if (key === 'ridge' && input.elevation && !synthetic && input.heightPlan?.limits?.strength) {
      const source = all ? undefined : plan.sourceKey ? plan.sourceKey(target.k) : plan.get?.(target.k).key
      if (source !== -1) input = api.heightPlan.roll(input, key, source)
    }
    if (all) for (const row of rolls) if (row.at !== -1 && !manual.has(plan.labels[row.at])) delete row[key]
    const salt = dice() || 1
    for (const pos of affected) {
      let row = rolls.find(a => a.at === pos)
      if (!row) { row = {at: pos}; rolls.push(row) }
      row[key] = salt
    }
  }
  return m.combine({linked, rolls: rolls.filter(row => Object.keys(row).length > 1)}, input)
}

function restoreRidges(record: Records, base?: Records): Records {
  const local = record.local.map(a => ({...a, ridge: 0})).filter(a => a.river || a.climate || a.plant)
  for (const old of base?.local ?? []) if (old.ridge) {
    const row = local.find(a => a.key === old.key)
    if (row) row.ridge = old.ridge
    else local.push({key: old.key, ...api.contour.emptyRolls().salts, ridge: old.ridge})
  }
  return {salts: {...record.salts, ridge: base?.salts.ridge ?? 0}, local}
}

export function restoreHeight({c: current, origin, work, combine}: Model) {
  const c = {...current}, base = api.workshop.initial(c, origin)
  if (c.elevation) {
    c.elevation = base.elevation
    const records = restoreRidges(c.heightPlan ?? api.contour.emptyRolls(), base.heightPlan)
    const next = api.heightPlan.apply(c, base.heightPlan?.limits ?? null, records)
    if (next.heightPlan) c.heightPlan = next.heightPlan
    else delete c.heightPlan
  } else if (c.terrain) {
    if (base.contour) {
      const record = c.contour ?? base.contour
      c.contour = {...base.contour, water: record.water, lakes: record.lakes, release: record.release,
        ...restoreRidges(record, base.contour)}
      c.divisions = base.divisions
    } else delete c.contour
    c.seed = base.seed
  } else {
    c.ridgeSeed = base.ridgeSeed
    c.relief = base.relief
    c.passes = base.passes
  }
  const rolls = work.rolls.map(({ridge: _, ...row}) => row).filter(row => Object.keys(row).length > 1)
  const reshapes = work.reshapes?.map(a => ({...a, interior: 0})).filter(a => a.coast || a.water !== 'inherit')
  return combine({rolls, reshapes}, c)
}

export function restoreCoast({c: current, origin, work, combine}: Model) {
  const c = {...current}
  if (!c.terrain) {
    const keys = ['coastSeed','detail','shape','arms','count','land','distribution','focus','depth','bay',
      'boundary','edges','islands','islandCount','islandScale','islandRange','islandPlain','seaLayout','bridge','channel','lock','style'] as const
    for (const key of keys) if (key in origin) Object.assign(c, {[key]: origin[key]})
    if (c.adjust) c.adjust = {...c.adjust, shelfSeed: origin.adjust?.shelfSeed ?? 0, bridgeLine: origin.adjust?.bridgeLine ?? 0}
  }
  const reshapes = work.reshapes?.map(a => ({...a, coast: 0})).filter(a => a.interior || a.water !== 'inherit')
  return combine({coasts: [], reshapes}, c)
}

// 方法留在各自的執行緒。只傳送分區演算法已算好的緊密陣列、字典和種子，
// 主執行緒重新綁定查詢與編輯方法，避免在顯示大型圖片時再次抽骨架。
export function transferable(name, source, replace) {
  const patch = (from, to) => { source = replace(source, from, to) }
  if (name === 'landmasses') {
    patch('function small(label){', `return hydrate(data,terrain,coreMask,natural);
    }
    function hydrate(data,terrain,coreMask,natural){
      const {w,h,sizes,total,rank,start,cells,edge,room,axes}=data,m=sizes.length-1;
      function small(label){`)
    patch('return {...data,coreMask,natural,describe};',
      'return {...data,coreMask,natural,describe,savePhysical:()=>({data,terrain,coreMask,natural})};')
    patch('return {analyse,flood};', 'return {analyse,flood,hydrate};')
  } else if (name === 'divisions') {
    patch('return {...data,get,set,overrides,', `return {...data,get,set,overrides,
      savePlan:()=>({physical:physical.savePhysical(),seed,rules:overrides(),prior:{zones,amounts,centers,totalZones,custom}}),`)
    patch('return {version,build};', `return {version,build,resume:({physical:p,seed,rules,prior})=>
      allocate(MapLab.landmasses.hydrate(p.data,p.terrain,p.coreMask,p.natural),seed,rules,prior)};`)
  } else if (name === 'workshop') {
    patch('return {defaults,layers,validate,preview,build,compact,initial};',
      'return {defaults,layers,validate,preview,build,compact,initial,remap};')
  }
  return source
}

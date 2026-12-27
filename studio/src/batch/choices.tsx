export function choices(values:Record<string,string>){
  return Object.entries(values).map(([key,name])=><option key={key} value={key}>{name}</option>)
}

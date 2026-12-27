import type { Request, Trial } from './rebuild/plan'
import type { Task, Display } from './generation.worker'
import { engine, type World, type Candidate } from './engine'

function resume({snapshot,result,plan,source,survey}:Display):World {
  if (plan) {
    const divisions = result.divisions = engine.divisions.resume(plan)
    if (source) {
      result.sourcePlan = engine.divisions.resume(source)
      engine.workshop.remap(result.sourcePlan,divisions)
    }
    const {w,h} = result.b
    if (survey) result.pick.survey = engine.contourSurvey.build({w,h,contour:{plan:divisions}},result.pick)
  }
  return {snapshot,result}
}

export function run(task:Request, signal:AbortSignal): Promise<Trial>
export function run(task: {kind:'candidate',settings:World['result']['c']}, signal:AbortSignal): Promise<Candidate>
export function run(task: Task, signal:AbortSignal): Promise<World>
export function run(task: Task, signal:AbortSignal): Promise<World|Candidate|Trial> {
  return new Promise((resolve,reject) => {
    signal.throwIfAborted()
    const worker = new Worker(new URL('./generation.worker.ts', import.meta.url),{type:'module'})
    const stop = () => {
      signal.removeEventListener('abort', cancel)
      worker.terminate()
    }
    const cancel = () => { stop(); reject(signal.reason) }
    signal.addEventListener('abort', cancel, {once:true})
    worker.onmessage = ({data}) => {
      stop()
      if (data.error) reject(new Error(data.error))
      else try {
        resolve(task.kind==='candidate' ? data.output : task.kind==='rebuild' ?
          {...data.output.review,world:resume(data.output)} : resume(data.output))
      } catch (error) { reject(error) }
    }
    worker.onerror = e => {
      e.preventDefault()
      stop()
      reject(new Error(e.message || '無法啟動背景生成器，請重新整理頁面。'))
    }
    worker.postMessage(task)
  })
}

import type { Task } from './generation.worker'
import type { World, Candidate } from './engine'

export function run(task: {kind:'candidate',settings:World['result']['c']}, signal:AbortSignal): Promise<Candidate>
export function run(task: Task, signal:AbortSignal): Promise<World>
export function run(task: Task, signal:AbortSignal): Promise<World|Candidate> {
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
      else resolve(data.output)
    }
    worker.onerror = e => {
      e.preventDefault()
      stop()
      reject(new Error(e.message || '無法啟動背景生成器，請重新整理頁面。'))
    }
    worker.postMessage(task)
  })
}

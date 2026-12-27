import './generated/browser.js'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { engine } from './engine'
import { useStudio } from './store'
import './base.css'

createRoot(document.getElementById('root')!).render(<App/>)
void useStudio.getState().generate(engine.generate.defaults,true)

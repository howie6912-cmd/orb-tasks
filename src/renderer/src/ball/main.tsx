import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BallApp } from './BallApp'
import './ball.css'

const container = document.getElementById('root')
if (container) {
  createRoot(container).render(
    <StrictMode>
      <BallApp />
    </StrictMode>
  )
}

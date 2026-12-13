import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import './index.css'
import App from './App'
import { AuthProvider } from './lib/auth'
import { BrandingProvider } from './lib/theme'
import { ApiError } from './lib/api'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,              // show cached data instantly, refresh quietly in the background
      gcTime: 10 * 60_000,
      refetchOnWindowFocus: true,
      retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
    },
  },
})

// Card spotlight: one delegated, rAF-throttled listener feeds the pointer position to the card under the cursor (CSS does the rest).
if (window.matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) {
  let frame = 0
  document.addEventListener('pointermove', (e) => {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      const card = (e.target as Element | null)?.closest?.('.card') as HTMLElement | null
      if (!card) return
      const r = card.getBoundingClientRect()
      card.style.setProperty('--mx', `${e.clientX - r.left}px`)
      card.style.setProperty('--my', `${e.clientY - r.top}px`)
    })
  }, { passive: true })
}
document.body.classList.add('grain')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrandingProvider>
          <App />
        </BrandingProvider>
        <Toaster position="top-right" richColors closeButton toastOptions={{ className: 'font-sans' }} />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
)

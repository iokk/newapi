/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

declare global {
  interface Window {
    turnstile?: {
      render: (
        element: HTMLElement,
        options: Record<string, unknown>
      ) => string | undefined
      remove?: (widgetId: string) => void
    }
  }
}

interface TurnstileProps {
  siteKey: string
  onVerify: (token: string) => void
  onExpire?: () => void
  className?: string
}

export function Turnstile({
  siteKey,
  onVerify,
  onExpire,
  className,
}: TurnstileProps) {
  const { t } = useTranslation()
  const ref = useRef<HTMLDivElement | null>(null)
  const onVerifyRef = useRef(onVerify)
  const onExpireRef = useRef(onExpire)
  onVerifyRef.current = onVerify
  onExpireRef.current = onExpire
  // CUSTOM(brand): recover cleanly when Turnstile script fails to load or stalls (CSP / network / ad-block)
  const [loadFailed, setLoadFailed] = useState(false)
  const [initializing, setInitializing] = useState(true)
  const [retryNonce, setRetryNonce] = useState(0)
  const verifiedRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    let widgetId: string | undefined
    verifiedRef.current = false
    setLoadFailed(false)
    setInitializing(true)

    const failWidget = (removeScript = false) => {
      if (cancelled || verifiedRef.current) return
      if (removeScript) {
        document.querySelector('#cf-turnstile')?.remove()
      }
      setInitializing(false)
      setLoadFailed(true)
      onExpireRef.current?.()
    }

    const readinessTimer = window.setTimeout(() => {
      failWidget(true)
    }, 9000)

    const clearReadinessTimer = () => {
      window.clearTimeout(readinessTimer)
    }

    const render = () => {
      if (cancelled || !ref.current || !window.turnstile || widgetId) return
      try {
        widgetId = window.turnstile.render(ref.current, {
          sitekey: siteKey,
          callback: (token: string) => {
            verifiedRef.current = true
            clearReadinessTimer()
            setInitializing(false)
            onVerifyRef.current(token)
          },
          'error-callback': () => {
            clearReadinessTimer()
            failWidget(false)
          },
          'expired-callback': () => {
            verifiedRef.current = false
            onExpireRef.current?.()
          },
        })
        if (widgetId) {
          clearReadinessTimer()
          setInitializing(false)
        }
      } catch {
        clearReadinessTimer()
        failWidget(false)
      }
    }

    const cleanup = () => {
      cancelled = true
      clearReadinessTimer()
      if (widgetId && window.turnstile?.remove) {
        try {
          window.turnstile.remove(widgetId)
        } catch {
          /* empty */
        }
      }
      widgetId = undefined
    }

    if (window.turnstile) {
      render()
      return cleanup
    }

    const scriptId = 'cf-turnstile'
    const existing = document.querySelector<HTMLScriptElement>(`#${scriptId}`)
    if (existing) {
      const handleLoad = () => render()
      const handleError = () => {
        clearReadinessTimer()
        failWidget(true)
      }
      existing.addEventListener('load', handleLoad)
      existing.addEventListener('error', handleError)
      return () => {
        existing.removeEventListener('load', handleLoad)
        existing.removeEventListener('error', handleError)
        cleanup()
      }
    }

    const s = document.createElement('script')
    s.id = scriptId
    s.src =
      'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    s.async = true
    s.defer = true
    const handleLoad = () => render()
    const handleError = () => {
      clearReadinessTimer()
      failWidget(true)
    }
    s.addEventListener('load', handleLoad)
    s.addEventListener('error', handleError)
    document.head.appendChild(s)
    return () => {
      s.removeEventListener('load', handleLoad)
      s.removeEventListener('error', handleError)
      cleanup()
    }
  }, [siteKey, retryNonce])

  if (loadFailed) {
    return (
      <div
        role='alert'
        className='border-border/80 bg-muted/40 text-muted-foreground flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs'
      >
        <span>{t('Verification widget failed to load. Please retry.')}</span>
        <button
          type='button'
          onClick={() => setRetryNonce((n) => n + 1)}
          className='text-primary shrink-0 font-medium underline underline-offset-4 hover:opacity-80'
        >
          {t('Retry')}
        </button>
      </div>
    )
  }

  return (
    <div className={className}>
      {initializing && (
        <p className='text-muted-foreground mb-1.5 text-xs' role='status'>
          {t('Initializing human verification...')}
        </p>
      )}
      <div ref={ref} />
    </div>
  )
}

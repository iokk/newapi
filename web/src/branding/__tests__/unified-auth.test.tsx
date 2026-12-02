import { act, render, renderHook, screen, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Turnstile } from '@/components/turnstile'
import { useOAuthLogin } from '@/features/auth/hooks/use-oauth-login'
import {
  clearAffiliateCode,
  getAffiliateCode,
  sanitizeAffiliateCode,
  saveAffiliateCode,
} from '@/features/auth/lib/storage'
import { api } from '@/lib/api'
import { buildOAuthAuthorizationUrl, buildOIDCOAuthUrl } from '@/lib/oauth'
import { AuthOperationError } from '@/lib/secure-verification'
import { useAuthStore } from '@/stores/auth-store'

import { UnifiedAuthPrimaryCard } from '../unified-auth'
import {
  BRAND_FALLBACK_LOGO,
  buildUnifiedAccountUrl,
  buildUnifiedForgotUrl,
  buildUnifiedLogoutUrl,
  clearBrandAuthClientState,
  deriveCasdoorSignupEndpoint,
  getOidcBannerDismissKey,
  isOAuthEmailConflictError,
  isPasskeyCancelledError,
  OIDC_AUTO_RETRY_KEY,
  OIDC_PENDING_REDIRECT_KEY,
} from '../unified-auth-helpers'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string>) => {
      if (!params) return key
      return Object.entries(params).reduce(
        (acc, [k, v]) => acc.replace(`{{${k}}}`, String(v)),
        key
      )
    },
  }),
}))

describe('unified-auth helpers', () => {
  it('derives Casdoor signup authorize endpoint and rejects non-HTTP protocols', () => {
    expect(
      deriveCasdoorSignupEndpoint(
        'https://auth.bozzii.com/login/oauth/authorize'
      )
    ).toBe('https://auth.bozzii.com/signup/oauth/authorize')
    expect(
      deriveCasdoorSignupEndpoint('https://idp.example.com/oauth2/authorize')
    ).toBe('https://idp.example.com/oauth2/authorize')
    expect(deriveCasdoorSignupEndpoint('javascript:alert(1)')).toBe('')
    expect(() =>
      buildOIDCOAuthUrl('javascript:alert(1)', 'cid', 'st')
    ).toThrow()
  })

  it('requires prompt=login when building OIDC binding URL', () => {
    const url = buildOAuthAuthorizationUrl('oidc', 'bind-state', {
      oidc_enabled: true,
      oidc_client_id: '15cddc259a67891b0d1c871b904e1bc1',
      oidc_authorization_endpoint:
        'https://auth.bozzii.com/login/oauth/authorize',
    })
    const parsed = new URL(url)
    expect(parsed.searchParams.get('prompt')).toBe('login')
    expect(parsed.searchParams.get('client_id')).toBe(
      '15cddc259a67891b0d1c871b904e1bc1'
    )
  })

  it('validates affiliate codes and purges poisoned localStorage entries', () => {
    expect(sanitizeAffiliateCode('  bozzii_2026-ok  ')).toBe('bozzii_2026-ok')
    expect(sanitizeAffiliateCode('a'.repeat(33))).toBe('')
    expect(sanitizeAffiliateCode('bad code!')).toBe('')

    window.localStorage.setItem('aff', 'x'.repeat(40))
    expect(getAffiliateCode()).toBe('')
    expect(window.localStorage.getItem('aff')).toBeNull()

    saveAffiliateCode('valid_ref_123')
    expect(getAffiliateCode()).toBe('valid_ref_123')
    clearAffiliateCode()
    expect(getAffiliateCode()).toBe('')
  })

  it('scopes banner dismiss keys per user and clears brand auth client state', () => {
    expect(getOidcBannerDismissKey(42)).toBe(
      'bozzii_hide_oidc_migration_banner:42'
    )
    window.sessionStorage.setItem(getOidcBannerDismissKey(42), '1')
    window.sessionStorage.setItem(OIDC_AUTO_RETRY_KEY, '1')
    window.sessionStorage.setItem(OIDC_PENDING_REDIRECT_KEY, '/wallet')
    window.sessionStorage.setItem('oauth_login_redirect:abc', '/pricing')
    window.localStorage.setItem('bozzii_dismissed_announcement_id', 'ann-1')
    window.localStorage.setItem('bozzii_overview_setup_guide_override', 'hide')

    clearBrandAuthClientState()

    expect(window.sessionStorage.getItem(getOidcBannerDismissKey(42))).toBeNull()
    expect(window.sessionStorage.getItem(OIDC_AUTO_RETRY_KEY)).toBeNull()
    expect(window.sessionStorage.getItem(OIDC_PENDING_REDIRECT_KEY)).toBeNull()
    expect(window.sessionStorage.getItem('oauth_login_redirect:abc')).toBeNull()
    expect(
      window.localStorage.getItem('bozzii_dismissed_announcement_id')
    ).toBeNull()
    expect(
      window.localStorage.getItem('bozzii_overview_setup_guide_override')
    ).toBeNull()
  })

  it('builds unified logout, account, and forgot-password URLs', () => {
    const authEndpoint = 'https://auth.bozzii.com/login/oauth/authorize'
    expect(
      buildUnifiedLogoutUrl(
        authEndpoint,
        'https://ai.bozzii.com/',
        '15cddc259a67891b0d1c871b904e1bc1'
      )
    ).toBe(
      'https://auth.bozzii.com/api/logout?client_id=15cddc259a67891b0d1c871b904e1bc1&post_logout_redirect_uri=https%3A%2F%2Fai.bozzii.com%2F'
    )
    expect(
      buildUnifiedLogoutUrl(authEndpoint, 'https://ai.bozzii.com/', '  ')
    ).toBe(
      'https://auth.bozzii.com/api/logout?post_logout_redirect_uri=https%3A%2F%2Fai.bozzii.com%2F'
    )
    expect(buildUnifiedAccountUrl(authEndpoint)).toBe(
      'https://auth.bozzii.com/account'
    )
    expect(buildUnifiedForgotUrl(authEndpoint)).toBe(
      'https://auth.bozzii.com/forget/app-bozzii-api'
    )
    expect(buildUnifiedLogoutUrl('', 'https://ai.bozzii.com/')).toBeNull()
  })

  it('detects OAuth email conflict errors from message_key or message', () => {
    expect(
      isOAuthEmailConflictError({
        success: false,
        message_key: 'Email address is already in use',
      })
    ).toBe(true)
    expect(
      isOAuthEmailConflictError({
        success: false,
        message: '邮箱地址已被使用',
      })
    ).toBe(true)
    expect(
      isOAuthEmailConflictError({
        success: false,
        message: 'Invalid state',
      })
    ).toBe(false)
  })
})

describe('UnifiedAuthPrimaryCard', () => {
  it('renders signup CTA and triggers primary click', () => {
    const onPrimary = vi.fn()
    render(
      <UnifiedAuthPrimaryCard
        mode='signup'
        displayName='铂子统一账号'
        onPrimaryClick={onPrimary}
      />
    )
    const btn = screen.getByRole('button', { name: /Sign up with 铂子统一账号/ })
    fireEvent.click(btn)
    expect(onPrimary).toHaveBeenCalledTimes(1)
  })

  it('renders login CTA, direct signup trigger, and switch-account trigger', () => {
    const onPrimary = vi.fn()
    const onSwitch = vi.fn()
    const onSignup = vi.fn()
    render(
      <UnifiedAuthPrimaryCard
        mode='login'
        displayName='铂子统一账号'
        onPrimaryClick={onPrimary}
        onSwitchAccountClick={onSwitch}
        onSignupClick={onSignup}
      />
    )
    fireEvent.click(
      screen.getByRole('button', { name: /Sign in with 铂子统一账号/ })
    )
    fireEvent.click(
      screen.getByRole('button', { name: /Create unified account/ })
    )
    fireEvent.click(
      screen.getByRole('button', { name: /Switch unified account/ })
    )
    expect(onPrimary).toHaveBeenCalledTimes(1)
    expect(onSignup).toHaveBeenCalledTimes(1)
    expect(onSwitch).toHaveBeenCalledTimes(1)
  })
})

describe('auth resilience helpers', () => {
  beforeEach(() => {
    document.querySelector('#cf-turnstile')?.remove()
    delete window.turnstile
  })

  it('detects both native DOMException and wrapped AuthOperationError Passkey cancellations', () => {
    expect(BRAND_FALLBACK_LOGO).toBe('/brand/logo.svg')
    expect(
      isPasskeyCancelledError(new DOMException('cancelled', 'NotAllowedError'))
    ).toBe(true)
    expect(
      isPasskeyCancelledError(
        new AuthOperationError('Passkey verification was cancelled or timed out')
      )
    ).toBe(true)
    expect(
      isPasskeyCancelledError(new AuthOperationError('Network error'))
    ).toBe(false)
  })

  it('recovers Turnstile when script fails to load and allows retry', async () => {
    const onExpire = vi.fn()
    render(
      <Turnstile
        siteKey='test-site-key'
        onVerify={vi.fn()}
        onExpire={onExpire}
      />
    )

    const firstScript = document.querySelector('#cf-turnstile')
    expect(firstScript).not.toBeNull()
    if (!firstScript) throw new Error('expected Turnstile script')
    fireEvent.error(firstScript)

    await waitFor(() => {
      expect(
        screen.getByText('Verification widget failed to load. Please retry.')
      ).toBeTruthy()
    })
    expect(document.querySelector('#cf-turnstile')).toBeNull()
    expect(onExpire).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => {
      expect(document.querySelector('#cf-turnstile')).not.toBeNull()
    })
  })

  it('handles Turnstile error-callback and 9s readiness stall timeout cleanly', () => {
    vi.useFakeTimers()
    try {
      const onExpire = vi.fn()
      const { unmount } = render(
        <Turnstile
          siteKey='test-site-key'
          onVerify={vi.fn()}
          onExpire={onExpire}
        />
      )
      expect(
        screen.getByText('Initializing human verification...')
      ).toBeInTheDocument()
      expect(document.querySelector('#cf-turnstile')).not.toBeNull()

      act(() => {
        vi.advanceTimersByTime(9000)
      })
      expect(
        screen.getByText('Verification widget failed to load. Please retry.')
      ).toBeInTheDocument()
      expect(document.querySelector('#cf-turnstile')).toBeNull()
      expect(onExpire).toHaveBeenCalledTimes(1)

      // Retry after stalled timeout re-mounts #cf-turnstile and clears failure banner
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
      expect(document.querySelector('#cf-turnstile')).not.toBeNull()
      expect(
        screen.queryByText('Verification widget failed to load. Please retry.')
      ).toBeNull()
      unmount()

      // error-callback from Cloudflare widget triggers loadFailed + onExpire
      let capturedErrorCb: (() => void) | undefined
      let capturedVerifyCb: ((token: string) => void) | undefined
      window.turnstile = {
        render: (_el, opts) => {
          capturedErrorCb = opts['error-callback'] as () => void
          capturedVerifyCb = opts.callback as (token: string) => void
          return 'wid-1'
        },
      }
      const onExpire2 = vi.fn()
      const onVerify2 = vi.fn()
      render(
        <Turnstile
          siteKey='test-site-key'
          onVerify={onVerify2}
          onExpire={onExpire2}
        />
      )
      act(() => {
        capturedErrorCb?.()
      })
      expect(
        screen.getByText('Verification widget failed to load. Please retry.')
      ).toBeInTheDocument()
      expect(onExpire2).toHaveBeenCalledTimes(1)

      // Retry + callback clears initializing cue without triggering timeout
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
      act(() => {
        capturedVerifyCb?.('tok-ok')
        vi.advanceTimersByTime(10_000)
      })
      expect(onVerify2).toHaveBeenCalledWith('tok-ok')
      expect(
        screen.queryByText('Verification widget failed to load. Please retry.')
      ).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps an already-rendered Turnstile widget alive past 9s when awaiting user interaction', () => {
    vi.useFakeTimers()
    try {
      const existingScript = document.createElement('script')
      existingScript.id = 'cf-turnstile'
      document.head.appendChild(existingScript)

      let capturedVerifyCb: ((token: string) => void) | undefined
      window.turnstile = {
        render: (_el, opts) => {
          capturedVerifyCb = opts.callback as (token: string) => void
          return 'wid-1'
        },
      }
      const onVerify = vi.fn()
      const onExpire = vi.fn()
      const { unmount } = render(
        <Turnstile
          siteKey='test-site-key'
          onVerify={onVerify}
          onExpire={onExpire}
        />
      )

      expect(screen.queryByText('Initializing human verification...')).toBeNull()
      act(() => {
        vi.advanceTimersByTime(15_000)
      })
      expect(document.querySelector('#cf-turnstile')).not.toBeNull()
      expect(
        screen.queryByText('Verification widget failed to load. Please retry.')
      ).toBeNull()
      expect(onExpire).not.toHaveBeenCalled()

      act(() => {
        capturedVerifyCb?.('tok-interactive')
      })
      expect(onVerify).toHaveBeenCalledWith('tok-interactive')
      unmount()

      // Empty/falsy widgetId still triggers the 9s readiness stall timeout
      window.turnstile = {
        render: () => '',
      }
      render(
        <Turnstile
          siteKey='test-site-key'
          onVerify={vi.fn()}
          onExpire={onExpire}
        />
      )
      act(() => {
        vi.advanceTimersByTime(9_000)
      })
      expect(
        screen.getByText('Verification widget failed to load. Please retry.')
      ).toBeInTheDocument()
      expect(document.querySelector('#cf-turnstile')).toBeNull()
      expect(onExpire).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('useOAuthLogin OIDC resilience', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    document.cookie = 'new_api_has_session=; Max-Age=0; path=/'
    useAuthStore.getState().auth.reset()
  })

  const oidcStatus = {
    oidc_enabled: true,
    oidc_client_id: '15cddc259a67891b0d1c871b904e1bc1',
    oidc_authorization_endpoint:
      'https://auth.bozzii.com/login/oauth/authorize',
  }

  it('skips redundant /api/user/auth/logout for anonymous OIDC clicks', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({
      data: { success: true, data: { flow_token: 'oidc-state-1' } },
    })
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const { result } = renderHook(() => useOAuthLogin(oidcStatus, '/dashboard'))

    await act(() => result.current.handleOIDCLogin({ mode: 'login' }))

    expect(post.mock.calls.map(([url]) => url)).toEqual(['/api/oauth/state'])
    expect(open).toHaveBeenCalledWith(
      expect.stringContaining('https://auth.bozzii.com/login/oauth/authorize?'),
      '_self'
    )
  })

  it('does not block OIDC signup if best-effort logout fails on stale session hint', async () => {
    document.cookie = 'new_api_has_session=1; path=/'
    const post = vi.spyOn(api, 'post').mockImplementation(async (url) => {
      if (url === '/api/user/auth/logout') {
        throw new Error('HTTP 502 Bad Gateway')
      }
      return { data: { success: true, data: { flow_token: 'oidc-state-2' } } }
    })
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const { result } = renderHook(() => useOAuthLogin(oidcStatus))

    await act(() => result.current.handleOIDCLogin({ mode: 'signup' }))

    expect(post.mock.calls.map(([url]) => url)).toEqual([
      '/api/user/auth/logout',
      '/api/oauth/state',
    ])
    expect(open).toHaveBeenCalledWith(
      expect.stringContaining(
        'https://auth.bozzii.com/signup/oauth/authorize?'
      ),
      '_self'
    )
  })
})

/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/
import { getServerErrorMessageKey } from '@/lib/server-error-message'

export const OIDC_BANNER_DISMISS_KEY = 'bozzii_hide_oidc_migration_banner'
export const OIDC_AUTO_RETRY_KEY = 'bozzii_oidc_callback_retried'
export const OIDC_PENDING_REDIRECT_KEY = 'bozzii_oidc_pending_redirect'
export const BRAND_FALLBACK_LOGO = '/brand/logo.svg'

export function isPasskeyCancelledError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'NotAllowedError') {
    return true
  }
  if (error instanceof Error) {
    const msg = error.message.toLowerCase()
    return (
      msg.includes('passkey verification was cancelled') ||
      msg.includes('passkey login was cancelled')
    )
  }
  return false
}

export function getOidcBannerDismissKey(userId?: number): string {
  return userId ? `${OIDC_BANNER_DISMISS_KEY}:${userId}` : OIDC_BANNER_DISMISS_KEY
}

export function clearBrandAuthClientState(): void {
  if (typeof window === 'undefined') return
  try {
    const ss = window.sessionStorage
    for (let i = ss.length - 1; i >= 0; i -= 1) {
      const key = ss.key(i)
      if (
        key &&
        (key === OIDC_BANNER_DISMISS_KEY ||
          key.startsWith(`${OIDC_BANNER_DISMISS_KEY}:`) ||
          key === OIDC_AUTO_RETRY_KEY ||
          key === OIDC_PENDING_REDIRECT_KEY ||
          key.startsWith('oauth_login_redirect:'))
      ) {
        ss.removeItem(key)
      }
    }
  } catch {
    // ignore storage failure
  }
  try {
    window.localStorage.removeItem('bozzii_dismissed_announcement_id')
    window.localStorage.removeItem('bozzii_overview_setup_guide_override')
  } catch {
    // ignore storage failure
  }
}

export function deriveCasdoorSignupEndpoint(authEndpoint: string): string {
  try {
    const parsed = new URL(authEndpoint)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return ''
    }
    if (parsed.pathname.endsWith('/login/oauth/authorize')) {
      parsed.pathname = parsed.pathname.replace(
        /\/login\/oauth\/authorize$/,
        '/signup/oauth/authorize'
      )
      return parsed.toString()
    }
    return parsed.toString()
  } catch {
    return ''
  }
}

export function deriveUnifiedAuthOrigin(
  authEndpoint?: string | null
): string | null {
  if (!authEndpoint) return null
  try {
    const parsed = new URL(authEndpoint)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    return parsed.origin
  } catch {
    return null
  }
}

export function buildUnifiedLogoutUrl(
  authEndpoint: string | undefined | null,
  postLogoutRedirectUri: string,
  clientId?: string | null
): string | null {
  const origin = deriveUnifiedAuthOrigin(authEndpoint)
  if (!origin) return null
  const url = new URL('/api/logout', origin)
  const trimmedClientId = clientId?.trim()
  if (trimmedClientId) {
    url.searchParams.set('client_id', trimmedClientId)
  }
  url.searchParams.set('post_logout_redirect_uri', postLogoutRedirectUri)
  return url.toString()
}

export function buildUnifiedAccountUrl(
  authEndpoint?: string | null
): string | null {
  const origin = deriveUnifiedAuthOrigin(authEndpoint)
  return origin ? `${origin}/account` : null
}

export function buildUnifiedForgotUrl(
  authEndpoint?: string | null
): string | null {
  const origin = deriveUnifiedAuthOrigin(authEndpoint)
  return origin ? `${origin}/forget/app-bozzii-api` : null
}

export function isOAuthEmailConflictError(payload: unknown): boolean {
  if (!payload || typeof payload !== 'object') return false
  const record = payload as Record<string, unknown>
  if (record.message_key === 'Email address is already in use') return true
  const messageKey = getServerErrorMessageKey(record)
  if (messageKey === 'Email address is already in use') return true
  if (record.code === 'OAUTH_EMAIL_ALREADY_TAKEN') return true
  const msg = typeof record.message === 'string' ? record.message.trim() : ''
  return (
    msg === 'Email address is already in use' ||
    msg === '邮箱地址已被使用' ||
    msg.includes('Email address is already in use')
  )
}

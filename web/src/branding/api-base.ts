/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/
import type { SystemStatus } from '@/features/auth/types'
import { readCachedStatus, type StatusData } from '@/lib/status-query'

import { normalizeOverviewBaseUrl } from './overview-helpers'

type StatusLike = SystemStatus | StatusData | null | undefined

function readNestedData(src: StatusLike): Record<string, unknown> | undefined {
  if (!src || typeof src !== 'object') return undefined
  const data = (src as Record<string, unknown>).data
  return data && typeof data === 'object'
    ? (data as Record<string, unknown>)
    : undefined
}

function readServerAddressCandidate(src: StatusLike): string | undefined {
  if (!src || typeof src !== 'object') return undefined
  const top = src as Record<string, unknown>
  const nested = readNestedData(src)
  const candidate =
    top.server_address ??
    top.serverAddress ??
    nested?.server_address ??
    nested?.serverAddress
  return typeof candidate === 'string' && candidate.trim() !== ''
    ? candidate.trim()
    : undefined
}

/**
 * Resolve the console/OIDC web origin (e.g. `https://ai.bozzii.com`) for
 * homepage links and web-hosted guides, falling back to `window.location.origin`.
 */
export function resolveBrandConsoleOrigin(status?: StatusLike): string {
  const src = status ?? readCachedStatus()
  const serverAddress = readServerAddressCandidate(src)
  if (serverAddress) {
    return normalizeOverviewBaseUrl(serverAddress)
  }
  return normalizeOverviewBaseUrl()
}

function isValidHttpUrl(candidate: string): boolean {
  try {
    const parsed = new URL(candidate)
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.hostname !== ''
    )
  } catch {
    return false
  }
}

/**
 * Resolve the public API gateway base URL (`api_info[0].url` when
 * `api_info_enabled !== false`, stripped of trailing `/` and `/v1`), falling back
 * to `server_address` and then `window.location.origin`.
 */
export function resolveBrandApiBaseUrl(status?: StatusLike): string {
  const src = status ?? readCachedStatus()
  if (src && typeof src === 'object') {
    const top = src as Record<string, unknown>
    const nested = readNestedData(src)
    const apiInfoEnabled = top.api_info_enabled ?? nested?.api_info_enabled
    const rawItems = top.api_info ?? nested?.api_info
    if (apiInfoEnabled !== false && Array.isArray(rawItems)) {
      for (const item of rawItems) {
        if (item && typeof item === 'object') {
          const url = (item as Record<string, unknown>).url
          if (typeof url === 'string' && url.trim() !== '') {
            const normalized = normalizeOverviewBaseUrl(url)
            if (isValidHttpUrl(normalized)) {
              return normalized
            }
          }
        }
      }
    }
  }
  return resolveBrandConsoleOrigin(src)
}

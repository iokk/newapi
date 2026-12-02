/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { cleanup, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  resolveBrandApiBaseUrl,
  resolveBrandConsoleOrigin,
} from '@/branding/api-base'
import { BrandManualConfigCard } from '@/branding/client-config'
import {
  getBrandDownloadMeta,
  pickDefaultCCSwitchModels,
} from '@/branding/client-config-helpers'
import { ContactSupportPage } from '@/branding/contact-page'
import {
  buildSanitizedDiagnosticReport,
  diagnoseLogError,
} from '@/branding/log-diagnostics'
import { BrandSubscriptionTierList } from '@/branding/subscription-tier-list'
import { getBrandPresetMeta } from '@/branding/wallet'
import { useChatPresets } from '@/features/chat/hooks/use-chat-presets'
import { CCSwitchDialog } from '@/features/keys/components/dialogs/cc-switch-dialog'
import en from '@/i18n/locales/en.json'
import zh from '@/i18n/locales/zh.json'
import { api } from '@/lib/api'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('brand API base resolution, client config UX, and EN i18n', () => {
  it('separates API gateway base URL from console origin across status shapes', () => {
    const status = {
      api_info_enabled: true,
      api_info: [{ url: 'https://api.bozzii.com/v1/' }],
      server_address: 'https://ai.bozzii.com/',
    }
    expect(resolveBrandApiBaseUrl(status)).toBe('https://api.bozzii.com')
    expect(resolveBrandConsoleOrigin(status)).toBe('https://ai.bozzii.com')

    expect(
      resolveBrandApiBaseUrl({
        api_info_enabled: false,
        api_info: [{ url: 'https://api.bozzii.com' }],
        server_address: 'https://ai.bozzii.com',
      })
    ).toBe('https://ai.bozzii.com')

    expect(
      resolveBrandApiBaseUrl({
        data: {
          api_info_enabled: true,
          api_info: [{ url: 'https://api.bozzii.com/v1' }],
          server_address: 'https://ai.bozzii.com',
        },
      })
    ).toBe('https://api.bozzii.com')
  })

  it('aligns useChatPresets serverAddress with api.bozzii.com instead of ai.bozzii.com', () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    client.setQueryData(['status'], {
      api_info_enabled: true,
      api_info: [{ url: 'https://api.bozzii.com' }],
      server_address: 'https://ai.bozzii.com',
      chats: [{ ChatGPT: 'https://chat.example.com/#/?settings={"url":"{address}"}' }],
    })

    const { result } = renderHook(() => useChatPresets(), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    })

    expect(result.current.serverAddress).toBe('https://api.bozzii.com')
    expect(result.current.chatPresets).toHaveLength(1)
  })

  it('picks flagship default models for CC Switch and emits api.bozzii.com endpoint with ai.bozzii.com homepage', async () => {
    expect(
      pickDefaultCCSwitchModels('claude', [
        'gpt-6.2-sol',
        'claude-haiku-5-5',
        'claude-sonnet-5-5',
        'claude-opus-5-5',
      ])
    ).toEqual({
      model: 'claude-opus-5-5',
      opusModel: 'claude-opus-5-5',
      sonnetModel: 'claude-sonnet-5-5',
      haikuModel: 'claude-haiku-5-5',
    })
    expect(
      pickDefaultCCSwitchModels('codex', ['gpt-image-1', 'gpt-6.2-sol'])
    ).toEqual({ model: 'gpt-6.2-sol' })

    localStorage.setItem(
      'status',
      JSON.stringify({
        api_info_enabled: true,
        api_info: [{ url: 'https://api.bozzii.com' }],
        server_address: 'https://ai.bozzii.com',
      })
    )
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    client.setQueryData(['user-models-ccswitch'], {
      success: true,
      data: ['claude-opus-5-5', 'claude-sonnet-5-5', 'gpt-6.2-sol'],
    })

    render(
      <QueryClientProvider client={client}>
        <CCSwitchDialog
          open
          onOpenChange={vi.fn()}
          tokenKey='sk-test-token'
          initialApp='codex'
        />
      </QueryClientProvider>
    )

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Open CC Switch' }))
    expect(openSpy).toHaveBeenCalledTimes(1)
    const launched = new URL(String(openSpy.mock.calls[0][0]))
    expect(launched.searchParams.get('endpoint')).toBe(
      'https://api.bozzii.com/v1'
    )
    expect(launched.searchParams.get('homepage')).toBe('https://ai.bozzii.com')
    expect(launched.searchParams.get('model')).toBe('gpt-6.2-sol')
  })

  it('clarifies drop-in vs reference downloads and renders collapsible manual config snippets', async () => {
    const idT = ((k: string) => k) as never
    expect(getBrandDownloadMeta('workbuddy', idT).description).toContain(
      '~/.workbuddy/models.json'
    )
    expect(getBrandDownloadMeta('claude', idT).description).toContain(
      'not a direct drop-in'
    )
    expect(getBrandDownloadMeta('codex', idT).description).toContain(
      'not a direct drop-in'
    )
    expect(getBrandDownloadMeta('dsh', idT).description).toContain(
      'not a direct drop-in'
    )

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    client.setQueryData(['status'], {
      api_info_enabled: true,
      api_info: [{ url: 'https://api.bozzii.com' }],
      server_address: 'https://ai.bozzii.com',
    })
    vi.spyOn(api, 'get').mockResolvedValue({
      data: new Blob([JSON.stringify({ api_key: 'sk-manual-key' })]),
    })

    render(
      <QueryClientProvider client={client}>
        <BrandManualConfigCard target='codex' tokenId={0} />
      </QueryClientProvider>
    )

    expect(screen.queryByText(/\[model_providers\.bozzii\]/)).toBeNull()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'View snippet' }))
    expect(screen.getByText(/model_provider = "bozzii"/)).toBeInTheDocument()
    expect(
      screen.getByText(/base_url = "https:\/\/api\.bozzii\.com\/v1"/)
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Fill my API key' }))
    expect(await screen.findByText(/sk-manual-key/)).toBeInTheDocument()
  })

  it('renders branding components and diagnostic helpers cleanly in EN with zero CJK', async () => {
    const i18n = createInstance()
    await i18n.use(initReactI18next).init({
      lng: 'en',
      fallbackLng: false,
      nsSeparator: false,
      resources: { en, zh },
      interpolation: { escapeValue: false },
    })

    expect(getBrandPresetMeta(100, i18n.t)).toEqual({
      label: 'Popular',
      highlight: true,
    })
    expect(
      diagnoseLogError(
        {
          type: 5,
          content: 'HTTP 401 unauthorized',
          model_name: 'gpt-6.2-sol',
          is_stream: false,
        },
        null,
        i18n.t
      ).title
    ).toBe('Authentication failed (401)')
    expect(
      buildSanitizedDiagnosticReport(
        {
          id: 1,
          request_id: 'req-1',
          created_at: 1795280000,
          model_name: 'gpt-6.2-sol',
          is_stream: false,
          use_time: 1,
          quota: 0,
          type: 5,
          content: '401',
        },
        null,
        i18n.t
      )
    ).toContain('[Bozzii AI Diagnostic Report]')

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    client.setQueryData(['status'], { faq_enabled: false, announcements_enabled: false })

    function TestRoot() {
      return (
        <QueryClientProvider client={client}>
          <I18nextProvider i18n={i18n}>
            <ContactSupportPage />
            <BrandSubscriptionTierList
              plans={[
                {
                  plan: {
                    id: 1,
                    title: 'Pro',
                    subtitle: 'Developers',
                    price_amount: 40.958904,
                    total_amount: 26712329,
                    max_purchase_per_user: 1,
                    duration_unit: 'day',
                    duration_length: 30,
                  },
                } as never,
              ]}
              planPurchaseCountMap={new Map()}
              onSelectPlan={vi.fn()}
            />
          </I18nextProvider>
        </QueryClientProvider>
      )
    }

    const router = createRouter({
      routeTree: createRootRoute({ component: TestRoot }),
      history: createMemoryHistory({ initialEntries: ['/contact'] }),
    })
    await router.load()
    const { container } = render(<RouterProvider router={router} />)

    expect(screen.getByText('Support Team')).toBeInTheDocument()
    expect(screen.getByText('Granted Quota')).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/[\u4e00-\u9fff]/)
  })
})

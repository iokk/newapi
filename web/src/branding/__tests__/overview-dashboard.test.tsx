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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { createInstance } from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import en from '@/i18n/locales/en.json'
import zh from '@/i18n/locales/zh.json'
import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'
import {
  DEFAULT_CURRENCY_CONFIG,
  useSystemConfigStore,
} from '@/stores/system-config-store'

import { BrandOverviewDashboard } from '../overview-dashboard'

const getApiKeysMock = vi.fn()
const getUserModelsMock = vi.fn()
const getSelfSubscriptionFullMock = vi.fn()
const getUserQuotaDatesMock = vi.fn()
const copyToClipboardMock = vi.fn()

vi.mock('@/hooks/use-copy-to-clipboard', () => ({
  useCopyToClipboard: () => ({
    copied: false,
    copyToClipboard: (...args: unknown[]) => copyToClipboardMock(...args),
  }),
}))

vi.mock('@/features/keys/api', () => ({
  getApiKeys: (...args: unknown[]) => getApiKeysMock(...args),
  fetchTokenKey: vi.fn(),
}))

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...actual,
    getUserModels: (...args: unknown[]) => getUserModelsMock(...args),
  }
})

vi.mock('@/features/subscriptions/api', () => ({
  getSelfSubscriptionFull: (...args: unknown[]) =>
    getSelfSubscriptionFullMock(...args),
}))

vi.mock('@/features/dashboard/api', () => ({
  getUserQuotaDates: (...args: unknown[]) => getUserQuotaDatesMock(...args),
}))

async function renderOverview(lng: 'en' | 'zhCN') {
  const i18n = createInstance()
  await i18n.use(initReactI18next).init({
    lng,
    fallbackLng: 'en',
    nsSeparator: false,
    resources: { en, zhCN: zh },
    interpolation: { escapeValue: false },
  })

  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  client.setQueryData(['status'], {
    SidebarModulesAdmin: '',
    announcements_enabled: false,
    uptime_kuma_enabled: false,
    api_info: [{ url: 'https://api.bozzii.com/v1', description: 'Primary' }],
  })

  function OverviewHarness() {
    return (
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>
          <BrandOverviewDashboard />
        </I18nextProvider>
      </QueryClientProvider>
    )
  }

  const router = createRouter({
    routeTree: createRootRoute({ component: OverviewHarness }),
    history: createMemoryHistory({ initialEntries: ['/dashboard/overview'] }),
  })
  await router.load()
  return render(<RouterProvider router={router} />)
}

describe('BrandOverviewDashboard & i18n keys', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 480,
      height: 160,
      top: 0,
      left: 0,
      right: 480,
      bottom: 160,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect)
    copyToClipboardMock.mockResolvedValue(true)
    useSystemConfigStore.setState((state) => ({
      config: {
        ...state.config,
        currency: {
          ...DEFAULT_CURRENCY_CONFIG,
          quotaDisplayType: 'CNY',
          usdExchangeRate: 7,
        },
      },
    }))
    useAuthStore.getState().auth.setUser({
      id: 7,
      username: 'overview-user',
      role: ROLE.USER,
      quota: 500_000,
      used_quota: 100_000,
      request_count: 15,
    })

    getApiKeysMock.mockResolvedValue({
      success: true,
      data: { items: [{ id: 1, status: 1, name: 'default' }] },
    })
    getUserModelsMock.mockResolvedValue({
      success: true,
      data: [
        'zeta-niche-model',
        'claude-sonnet-4-5',
        'gpt-5.4',
        'deepseek-v4.1-flash',
        'gemini-2.5-pro',
      ],
    })
    getSelfSubscriptionFullMock.mockResolvedValue({
      success: true,
      data: { subscriptions: [] },
    })
  })

  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
    useAuthStore.getState().auth.reset()
    useSystemConfigStore.setState(useSystemConfigStore.getInitialState(), true)
  })

  it('renders 8+4 full-width workbench, dual-protocol Base URLs, and flagship model click-to-copy', async () => {
    getUserQuotaDatesMock.mockResolvedValue({
      success: true,
      data: [],
    })

    await renderOverview('en')

    const workbenchGrid = await screen.findByTestId('overview-workbench-grid')
    expect(workbenchGrid.className).toContain('xl:grid-cols-12')
    expect(screen.queryByText('Make your first request')).not.toBeInTheDocument()
    expect(screen.queryByText('Setup guide')).not.toBeInTheDocument()

    // Dual-protocol Base URLs (/v1 for OpenAI, root for Anthropic)
    expect(screen.getByTestId('overview-openai-base-url')).toHaveTextContent(
      'https://api.bozzii.com/v1'
    )
    expect(screen.getByTestId('overview-anthropic-base-url')).toHaveTextContent(
      'https://api.bozzii.com'
    )

    fireEvent.click(screen.getByRole('button', { name: 'Copy OpenAI Base URL' }))
    await waitFor(() => {
      expect(copyToClipboardMock).toHaveBeenCalledWith(
        'https://api.bozzii.com/v1'
      )
    })

    // Flagship models grid prioritizes claude/gpt/deepseek/gemini and copies exact model ID
    const modelsGrid = await screen.findByTestId('overview-flagship-models')
    const modelButtons = [...modelsGrid.querySelectorAll('button')]
    expect(modelButtons[0]).toHaveTextContent('claude-sonnet-4-5')
    expect(modelButtons[1]).toHaveTextContent('gpt-5.4')
    expect(modelButtons[2]).toHaveTextContent('deepseek-v4.1-flash')
    expect(modelButtons[3]).toHaveTextContent('gemini-2.5-pro')

    fireEvent.click(modelButtons[0])
    await waitFor(() => {
      expect(copyToClipboardMock).toHaveBeenCalledWith('claude-sonnet-4-5')
    })
  })

  it('renders 充值 for Top Up in zhCN and renders Recharts SVG for non-zero 7-day data', async () => {
    const nowSec = Math.floor(Date.now() / 1000)
    getUserQuotaDatesMock.mockResolvedValue({
      success: true,
      data: [
        { created_at: nowSec - 3600, quota: 250_000, count: 8 },
        { created_at: nowSec - 86400, quota: 125_000, count: 4 },
      ],
    })

    await renderOverview('zhCN')

    await waitFor(() => {
      expect(screen.getByTestId('overview-7d-chart')).toBeInTheDocument()
    })

    const chartBox = screen.getByTestId('overview-7d-chart')
    expect(chartBox.querySelector('svg.recharts-surface')).toBeInTheDocument()

    expect(screen.getByText(/充值/)).toBeInTheDocument()
    expect(screen.queryByText(/Top Up/)).not.toBeInTheDocument()
  })

  it('renders calm empty state when 7-day request count is zero', async () => {
    getUserQuotaDatesMock.mockResolvedValue({
      success: true,
      data: [],
    })

    await renderOverview('en')

    await waitFor(() => {
      expect(
        screen.getByText('No usage data in this time range')
      ).toBeInTheDocument()
    })
    expect(screen.queryByTestId('overview-7d-chart')).not.toBeInTheDocument()
  })

  it('updates 7-day trend chart values reactively when useSystemConfigStore switches from USD to CNY after mount', async () => {
    useSystemConfigStore.setState((state) => ({
      config: {
        ...state.config,
        currency: {
          ...DEFAULT_CURRENCY_CONFIG,
          quotaDisplayType: 'USD',
          usdExchangeRate: 1,
        },
      },
    }))

    const nowSec = Math.floor(Date.now() / 1000)
    getUserQuotaDatesMock.mockResolvedValue({
      success: true,
      data: [{ created_at: nowSec - 3600, quota: 500_000, count: 5 }],
    })

    await renderOverview('en')

    await waitFor(() => {
      expect(screen.getByTestId('overview-7d-chart')).toBeInTheDocument()
    })

    const chartBox = screen.getByTestId('overview-7d-chart')
    const getYAxisTexts = () =>
      [
        ...chartBox.querySelectorAll(
          '.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value'
        ),
      ].map((el) => el.textContent?.trim() ?? '')

    expect(
      screen.getByText(/7-Day Total \$1 \(5 requests\)/)
    ).toBeInTheDocument()
    expect(getYAxisTexts()).toContain('$1')

    act(() => {
      useSystemConfigStore.setState((state) => ({
        config: {
          ...state.config,
          currency: {
            ...DEFAULT_CURRENCY_CONFIG,
            quotaDisplayType: 'CNY',
            usdExchangeRate: 7,
          },
        },
      }))
    })

    await waitFor(() => {
      expect(
        screen.getByText(/7-Day Total ¥7 \(5 requests\)/)
      ).toBeInTheDocument()
    })

    const updatedYTicks = getYAxisTexts()
    expect(updatedYTicks).not.toContain('¥1')
    expect(updatedYTicks.some((text) => text === '¥7' || text === '¥8')).toBe(
      true
    )
    expect(updatedYTicks.every((text) => text.startsWith('¥'))).toBe(true)
  })

  it('keeps 100% key parity between zh.json and en.json and includes Top Up + models analytics keys', () => {
    const zhKeys = Object.keys(zh.translation)
    const enKeys = Object.keys(en.translation)
    expect(zhKeys.filter((k) => !(k in en.translation))).toEqual([])
    expect(enKeys.filter((k) => !(k in zh.translation))).toEqual([])

    expect(zh.translation['Top Up']).toBe('充值')
    expect(en.translation['Top Up']).toBe('Top Up')

    const requiredKeys = [
      'Total Spend',
      'Cache Hit Rate',
      'Avg RPM / TPM',
      'Model Usage Trend',
      'Line',
      'Stacked Bar',
      'Top Models by Spend',
      'Token & Cache Breakdown',
      'Input & Output',
      'Cache Read Share',
      'No model spend recorded yet',
      'Failed to load usage data',
      'Calls: {{count}}',
      'Top {{count}} models + Other',
    ] as const

    for (const key of requiredKeys) {
      expect(zh.translation[key]).toBeTruthy()
      expect(en.translation[key]).toBeTruthy()
    }
  })
})

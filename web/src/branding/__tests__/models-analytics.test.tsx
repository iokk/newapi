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
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import type { ReactNode } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Dashboard } from '@/features/dashboard'
import type { QuotaDataItem } from '@/features/dashboard/types'
import en from '@/i18n/locales/en.json'
import zh from '@/i18n/locales/zh.json'
import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'
import {
  DEFAULT_CURRENCY_CONFIG,
  useSystemConfigStore,
} from '@/stores/system-config-store'

import { BrandModelsAnalytics } from '../models-analytics'
import {
  BRAND_MODEL_PALETTE,
  BRAND_OTHER_MODEL_COLOR,
  buildModelAnalyticsSummary,
  buildModelSeriesData,
  buildTopModelsSpendRanking,
} from '../models-analytics-helpers'

const getUserQuotaDatesMock = vi.fn()
const getPerfMetricsSummaryMock = vi.fn()

vi.mock('@/features/dashboard/api', () => ({
  getUserQuotaDates: (...args: unknown[]) => getUserQuotaDatesMock(...args),
}))

vi.mock('@/features/performance-metrics/api', () => ({
  getPerfMetricsSummary: (...args: unknown[]) =>
    getPerfMetricsSummaryMock(...args),
}))

vi.mock('@visactor/react-vchart', () => ({
  VChart: () => <div data-testid='mock-vchart' />,
}))

vi.mock('@visactor/vchart', () => ({
  ThemeManager: {
    registerTheme: vi.fn(),
    setCurrentTheme: vi.fn(),
  },
  default: { registerTheme: vi.fn() },
}))

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    getRouteApi: () => ({
      useParams: () => ({ section: 'models' }),
    }),
    useNavigate: () => vi.fn(),
    useRouter: () => ({ navigate: vi.fn() }),
    Link: ({
      children,
      to,
    }: {
      children: ReactNode
      to?: string
    }) => <a href={to ?? '#'}>{children}</a>,
  }
})

const BASE_TS = 1_795_300_000

function makeSampleRows(): QuotaDataItem[] {
  return [
    {
      model_name: 'deepseek-v4.1-flash',
      created_at: BASE_TS + 3600,
      quota: 500_000,
      count: 20,
      token_used: 120_000,
      cache_read_tokens: 60_000,
      cache_creation_tokens: 15_000,
    },
    {
      model_name: 'gpt-5.4',
      created_at: BASE_TS,
      quota: 400_000,
      count: 10,
      token_used: 80_000,
      cache_read_tokens: 20_000,
      cache_creation_tokens: 5_000,
    },
    {
      model_name: 'Qwen/Qwen3-235B',
      created_at: BASE_TS + 3600,
      quota: 300_000,
      count: 8,
      token_used: 50_000,
      cache_read_tokens: 10_000,
      cache_creation_tokens: 0,
    },
    {
      model_name: 'claude-opus-5-5',
      created_at: BASE_TS,
      quota: 200_000,
      count: 5,
      token_used: 40_000,
      cache_read_tokens: 5_000,
      cache_creation_tokens: 0,
    },
    {
      model_name: 'glm-5.3',
      created_at: BASE_TS + 3600,
      quota: 100_000,
      count: 4,
      token_used: 20_000,
      cache_read_tokens: 0,
      cache_creation_tokens: 0,
    },
    {
      model_name: 'grok-4.6',
      created_at: BASE_TS,
      quota: 50_000,
      count: 2,
      token_used: 10_000,
      cache_read_tokens: 0,
      cache_creation_tokens: 0,
    },
    {
      model_name: 'kimi-k2.5',
      created_at: BASE_TS + 3600,
      quota: 25_000,
      count: 1,
      token_used: 5_000,
      cache_read_tokens: 0,
      cache_creation_tokens: 0,
    },
  ]
}

async function createTestI18n(lng: 'en' | 'zhCN') {
  const instance = createInstance()
  await instance.use(initReactI18next).init({
    lng,
    fallbackLng: 'en',
    nsSeparator: false,
    resources: { en, zhCN: zh },
    interpolation: { escapeValue: false },
  })
  return instance
}

function configureCnyCurrency() {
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
}

describe('models-analytics-helpers', () => {
  beforeEach(() => {
    configureCnyCurrency()
  })

  afterEach(() => {
    useSystemConfigStore.setState(useSystemConfigStore.getInitialState(), true)
  })

  it('builds summary KPIs and honest token breakdown without fabricating prompt/completion split', () => {
    const rows = makeSampleRows()
    const summary = buildModelAnalyticsSummary(rows, 100)

    expect(summary.totalQuota).toBe(1_575_000)
    expect(summary.totalCount).toBe(50)
    expect(summary.totalTokens).toBe(325_000)
    expect(summary.avgRpm).toBe(0.5)
    expect(summary.avgTpm).toBe(3250)
    // 95_000 / 325_000 * 100 = 29.2307... -> 29.2
    expect(summary.cacheHitRatePct).toBe(29.2)
    expect(summary.activeModelCount).toBe(7)
    expect(summary.tokenBreakdown).toEqual({
      ioTokens: 325_000,
      cacheReadTokens: 95_000,
      cacheCreationTokens: 20_000,
      maxBarValue: 325_000,
    })

    // Clamps cache hit rate to [0, 100] and handles zero data
    const emptySummary = buildModelAnalyticsSummary([], 0)
    expect(emptySummary.cacheHitRatePct).toBe(0)
    expect(emptySummary.avgRpm).toBe(0)

    const over100Summary = buildModelAnalyticsSummary(
      [
        {
          created_at: BASE_TS,
          model_name: 'm1',
          token_used: 100,
          cache_read_tokens: 200,
        },
      ],
      10
    )
    expect(over100Summary.cacheHitRatePct).toBe(100)
  })

  it('keeps Top 5 palette + Other when >5 models, omits Other when <=5, sorts chronologically, and uses safe series keys', () => {
    const rows = makeSampleRows()
    const seriesData = buildModelSeriesData(rows, 'hour', '其他')

    expect(seriesData.totalModelsCount).toBe(7)
    expect(seriesData.series).toHaveLength(6)
    expect(seriesData.series.slice(0, 5).map((s) => s.color)).toEqual([
      ...BRAND_MODEL_PALETTE,
    ])
    expect(seriesData.series[5]).toMatchObject({
      key: 'sOther',
      label: '其他',
      color: BRAND_OTHER_MODEL_COLOR,
      isOther: true,
      totalQuota: 75_000,
    })

    // Safe synthetic keys prevent dot-path issues for gpt-5.4 and Qwen/Qwen3-235B
    expect(seriesData.series[1].label).toBe('gpt-5.4')
    expect(seriesData.series[1].key).toBe('s1')
    expect(seriesData.series[2].label).toBe('Qwen/Qwen3-235B')
    expect(seriesData.series[2].key).toBe('s2')

    // Chronological order despite out-of-order input rows
    expect(seriesData.points).toHaveLength(2)
    expect(seriesData.points[0].timestamp).toBeLessThan(
      seriesData.points[1].timestamp
    )
    expect(seriesData.points[0].rawQuotas.s1).toBe(400_000)

    // <=5 models omits Other
    const smallSeries = buildModelSeriesData(rows.slice(0, 4), 'day', 'Other')
    expect(smallSeries.series).toHaveLength(4)
    expect(smallSeries.series.some((s) => s.isOther)).toBe(false)

    // Empty input
    expect(buildModelSeriesData([], 'hour', 'Other')).toEqual({
      series: [],
      points: [],
      totalModelsCount: 0,
    })
  })

  it('builds Top Models spend ranking sorted descending with accurate shares', () => {
    const ranking = buildTopModelsSpendRanking(makeSampleRows(), 6)
    expect(ranking.totalQuota).toBe(1_575_000)
    expect(ranking.items).toHaveLength(6)
    expect(ranking.items[0].model).toBe('deepseek-v4.1-flash')
    expect(ranking.items[0].barPct).toBe(100)
    expect(ranking.items[0].sharePct).toBe(31.7)

    const zeroRanking = buildTopModelsSpendRanking([
      { created_at: BASE_TS, model_name: 'free-model', quota: 0, count: 5 },
    ])
    expect(zeroRanking.items[0].sharePct).toBe(0)
    expect(zeroRanking.items[0].barPct).toBe(100)
  })

  it('keeps cross-year MM-DD dates as distinct chronological buckets in day, hour, and week granularities', () => {
    const dec2025 = Math.floor(Date.parse('2025-12-01T12:00:00Z') / 1000)
    const dec2026 = Math.floor(Date.parse('2026-12-01T12:00:00Z') / 1000)
    const crossYearRows: QuotaDataItem[] = [
      { created_at: dec2026, model_name: 'gpt-5.4', quota: 500_000, count: 1 },
      { created_at: dec2025, model_name: 'gpt-5.4', quota: 500_000, count: 1 },
    ]

    for (const granularity of ['day', 'hour', 'week'] as const) {
      const seriesData = buildModelSeriesData(crossYearRows, granularity, 'Other')
      expect(seriesData.points).toHaveLength(2)
      expect(seriesData.points[0].timestamp).toBe(dec2025)
      expect(seriesData.points[1].timestamp).toBe(dec2026)
      expect(seriesData.points[0].totalQuota).toBe(500_000)
      expect(seriesData.points[1].totalQuota).toBe(500_000)
      expect(seriesData.points[0].time).toBe(seriesData.points[1].time)
    }
  })
})

describe('BrandModelsAnalytics & Dashboard gating', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 640,
      height: 280,
      top: 0,
      left: 0,
      right: 640,
      bottom: 280,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect)
    configureCnyCurrency()
    getUserQuotaDatesMock.mockReset()
    getPerfMetricsSummaryMock.mockReset()
    useAuthStore.getState().auth.setUser({
      id: 42,
      username: 'member',
      role: ROLE.USER,
    })
  })

  afterEach(() => {
    cleanup()
    useAuthStore.getState().auth.reset()
    useSystemConfigStore.setState(useSystemConfigStore.getInitialState(), true)
  })

  it('renders 5 KPIs, Recharts SVG, Line/Stacked Bar toggle, Top Models, and honest breakdown in EN without CJK', async () => {
    getUserQuotaDatesMock.mockResolvedValue({
      success: true,
      data: makeSampleRows(),
    })

    const i18n = await createTestI18n('en')
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    const { container } = render(
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>
          <BrandModelsAnalytics />
        </I18nextProvider>
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(screen.getByTestId('models-analytics-chart')).toBeInTheDocument()
    })

    // 5 KPI labels
    expect(screen.getByText('Total Spend')).toBeInTheDocument()
    expect(screen.getByText('Total Requests')).toBeInTheDocument()
    expect(screen.getByText('Total Tokens')).toBeInTheDocument()
    expect(screen.getAllByText('Cache Hit Rate')).toHaveLength(2)
    expect(screen.getByText('Avg RPM / TPM')).toBeInTheDocument()

    // Recharts SVG rendered via initialDimension
    const chartBox = screen.getByTestId('models-analytics-chart')
    expect(chartBox.querySelector('svg.recharts-surface')).toBeInTheDocument()

    // Toggle Line <-> Stacked Bar
    const lineBtn = screen.getByRole('button', { name: 'Line' })
    const barBtn = screen.getByRole('button', { name: 'Stacked Bar' })
    expect(lineBtn).toHaveAttribute('aria-pressed', 'true')
    expect(barBtn).toHaveAttribute('aria-pressed', 'false')

    await userEvent.click(barBtn)
    expect(barBtn).toHaveAttribute('aria-pressed', 'true')
    expect(lineBtn).toHaveAttribute('aria-pressed', 'false')
    expect(chartBox.querySelector('svg.recharts-surface')).toBeInTheDocument()

    // Bottom 6+6 split: Top Models & honest Token & Cache Breakdown
    expect(screen.getByText('Top Models by Spend')).toBeInTheDocument()
    expect(screen.getByText('Token & Cache Breakdown')).toBeInTheDocument()
    expect(screen.getByText('Input & Output')).toBeInTheDocument()
    expect(screen.getByText('Cache Read')).toBeInTheDocument()
    expect(screen.getByText('Cache Write')).toBeInTheDocument()
    expect(screen.getAllByText('29.2%').length).toBeGreaterThanOrEqual(1)

    // Zero CJK in EN mode
    expect(container.textContent).not.toMatch(/[\u4e00-\u9fff]/)
  })

  it('renders localized ZH labels and calm empty state when data is empty', async () => {
    getUserQuotaDatesMock.mockResolvedValue({
      success: true,
      data: [],
    })

    const i18n = await createTestI18n('zhCN')
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    render(
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>
          <BrandModelsAnalytics />
        </I18nextProvider>
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(
        screen.getAllByText('此时间范围内暂无调用数据').length
      ).toBeGreaterThanOrEqual(1)
    })

    expect(screen.getByText('总消费')).toBeInTheDocument()
    expect(screen.getByText('缓存命中率')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '折线' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '堆叠柱' })).toBeInTheDocument()
    expect(screen.getByText('模型消费排行')).toBeInTheDocument()
    expect(screen.getByText('Token 与缓存明细')).toBeInTheDocument()
    expect(screen.getByText('暂无模型消费记录')).toBeInTheDocument()
  })

  it('updates both KPIs and Recharts Y-axis ticks immediately when useSystemConfigStore switches from USD to CNY after mount', async () => {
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

    getUserQuotaDatesMock.mockResolvedValue({
      success: true,
      data: [
        {
          model_name: 'deepseek-v4.1-flash',
          created_at: BASE_TS,
          quota: 500_000,
          count: 1,
          token_used: 1000,
        },
      ],
    })

    const i18n = await createTestI18n('en')
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    render(
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>
          <BrandModelsAnalytics />
        </I18nextProvider>
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(screen.getByTestId('models-analytics-chart')).toBeInTheDocument()
    })

    const chartBox = screen.getByTestId('models-analytics-chart')
    const getYAxisTexts = () =>
      [...chartBox.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')]
        .map((el) => el.textContent?.trim() ?? '')

    expect(screen.getAllByText('$1').length).toBeGreaterThanOrEqual(1)
    expect(getYAxisTexts()).toContain('$1')

    act(() => {
      configureCnyCurrency()
    })

    await waitFor(() => {
      expect(screen.getAllByText('¥7').length).toBeGreaterThanOrEqual(1)
    })

    const updatedYTicks = getYAxisTexts()
    expect(updatedYTicks).not.toContain('¥1')
    expect(updatedYTicks.some((text) => text === '¥7' || text === '¥8')).toBe(true)
    expect(updatedYTicks.every((text) => text.startsWith('¥'))).toBe(true)
  })

  it('gates Dashboard models section: non-admin mounts BrandModelsAnalytics without PerformanceOverview; admin preserves PerformanceOverview', async () => {
    getUserQuotaDatesMock.mockResolvedValue({
      success: true,
      data: makeSampleRows(),
    })
    getPerfMetricsSummaryMock.mockResolvedValue({
      success: true,
      data: {
        window_hours: 24,
        summary: {
          total_requests: 50,
          success_requests: 50,
          failed_requests: 0,
          success_rate: 100,
          avg_latency_ms: 420,
          avg_tps: 85,
        },
        models: [
          {
            model_name: 'deepseek-v4.1-flash',
            total_requests: 50,
            success_requests: 50,
            failed_requests: 0,
            success_rate: 100,
            avg_latency_ms: 420,
            avg_tps: 85,
          },
        ],
      },
    })

    const i18n = await createTestI18n('en')

    // 1. Non-admin user
    useAuthStore.getState().auth.setUser({
      id: 101,
      username: 'standard-user',
      role: ROLE.USER,
    })
    const userClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    userClient.setQueryData(['status'], { SidebarModulesAdmin: '' })

    const { unmount } = render(
      <QueryClientProvider client={userClient}>
        <I18nextProvider i18n={i18n}>
          <Dashboard />
        </I18nextProvider>
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(screen.getByText('Model Usage Trend')).toBeInTheDocument()
    })
    expect(screen.queryByText('Performance health')).not.toBeInTheDocument()
    unmount()

    // 2. Admin user preserves upstream PerformanceOverview & does not render BrandModelsAnalytics
    useAuthStore.getState().auth.setUser({
      id: 1,
      username: 'admin-user',
      role: ROLE.ADMIN,
    })
    const adminClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    adminClient.setQueryData(['status'], { SidebarModulesAdmin: '' })

    render(
      <QueryClientProvider client={adminClient}>
        <I18nextProvider i18n={i18n}>
          <Dashboard />
        </I18nextProvider>
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(screen.getByText('Performance health')).toBeInTheDocument()
    })
    expect(screen.queryByText('Model Usage Trend')).not.toBeInTheDocument()
  })
})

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
import { useQuery } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  type TooltipContentProps,
  XAxis,
  YAxis,
} from 'recharts'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { getUserQuotaDates } from '@/features/dashboard/api'
import {
  buildQueryParams,
  getDefaultDays,
  getSavedGranularity,
} from '@/features/dashboard/lib'
import type {
  ConsumptionDistributionChartType,
  DashboardFilters,
  QuotaDataItem,
} from '@/features/dashboard/types'
import { toIntlLocale } from '@/i18n/languages'
import { formatLocalCurrencyAmount, getCurrencyDisplay } from '@/lib/currency'
import {
  formatCompactNumber,
  formatNumber,
  formatQuota,
} from '@/lib/format'
import { requireServerSuccess } from '@/lib/server-error-message'
import { computeTimeRange } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'
import { useSystemConfigStore } from '@/stores/system-config-store'

import {
  BRAND_MODEL_PALETTE,
  BRAND_OTHER_MODEL_COLOR,
  buildModelAnalyticsSummary,
  buildModelSeriesData,
  buildTopModelsSpendRanking,
  type ModelSeriesPoint,
} from './models-analytics-helpers'

export interface BrandModelsAnalyticsProps {
  filters?: DashboardFilters
  defaultChartType?: ConsumptionDistributionChartType
}

const KPI_SKELETON_KEYS = [
  'spend',
  'requests',
  'tokens',
  'cache',
  'rates',
] as const

const LIST_SKELETON_KEYS = ['r1', 'r2', 'r3'] as const

const EMPTY_QUOTA_DATA: QuotaDataItem[] = []

interface ModelsChartTooltipProps
  extends Partial<TooltipContentProps<number, string>> {
  totalLabel: string
}

function ModelsChartTooltip({
  active,
  payload,
  label,
  totalLabel,
}: ModelsChartTooltipProps) {
  if (!active || !payload || payload.length === 0) {
    return null
  }

  const firstPayload = payload[0]?.payload as ModelSeriesPoint | undefined
  const rawQuotas = firstPayload?.rawQuotas ?? {}
  const bucketTotalQuota = firstPayload?.totalQuota ?? 0

  const visibleEntries = payload.filter((entry) => {
    const key = String(entry.dataKey ?? '')
    return (rawQuotas[key] ?? 0) > 0 || (Number(entry.value) || 0) > 0
  })

  const entriesToShow = visibleEntries.length > 0 ? visibleEntries : payload

  return (
    <div className='bg-popover/95 text-popover-foreground min-w-44 rounded-lg border px-3 py-2 text-xs shadow-sm backdrop-blur-xs'>
      <div className='text-muted-foreground mb-1.5 font-mono text-[11px]'>
        {String(label ?? '')}
      </div>
      <div className='space-y-1'>
        {entriesToShow.map((entry) => {
          const dataKey = String(entry.dataKey ?? '')
          const rawQuota = rawQuotas[dataKey] ?? 0
          return (
            <div
              key={dataKey}
              className='flex items-center justify-between gap-4'
            >
              <span className='flex min-w-0 items-center gap-1.5'>
                <span
                  className='size-2 shrink-0 rounded-full'
                  style={{ backgroundColor: entry.color || '#3b82f6' }}
                  aria-hidden='true'
                />
                <span className='truncate'>{String(entry.name ?? dataKey)}</span>
              </span>
              <span className='font-mono font-medium tabular-nums'>
                {formatQuota(rawQuota)}
              </span>
            </div>
          )
        })}
      </div>
      <div className='mt-1.5 flex items-center justify-between gap-4 border-t pt-1.5 font-medium'>
        <span className='text-muted-foreground'>{totalLabel}</span>
        <span className='font-mono tabular-nums'>
          {formatQuota(bucketTotalQuota)}
        </span>
      </div>
    </div>
  )
}

export function BrandModelsAnalytics({
  filters,
  defaultChartType,
}: BrandModelsAnalyticsProps) {
  const { t, i18n } = useTranslation()
  const user = useAuthStore((state) => state.auth.user)
  const currencyConfig = useSystemConfigStore((state) => state.config.currency)
  const intlLocale = toIntlLocale(i18n.resolvedLanguage || i18n.language)

  const [chartModeOverride, setChartModeOverride] =
    useState<ConsumptionDistributionChartType | null>(null)
  const chartMode = chartModeOverride ?? defaultChartType ?? 'area'

  const timeRange = useMemo(
    () =>
      computeTimeRange(
        getDefaultDays(filters?.time_granularity),
        filters?.start_timestamp,
        filters?.end_timestamp
      ),
    [filters?.start_timestamp, filters?.end_timestamp, filters?.time_granularity]
  )

  const timeRangeMinutes = Math.max(
    0,
    (timeRange.end_timestamp - timeRange.start_timestamp) / 60
  )

  const granularity = getSavedGranularity(filters?.time_granularity)
  const queryParams = useMemo(
    () => buildQueryParams(timeRange, filters),
    [filters, timeRange]
  )

  const quotaQuery = useQuery({
    queryKey: [
      'brand-models-analytics',
      user?.id ?? 0,
      queryParams.start_timestamp,
      queryParams.end_timestamp,
      queryParams.default_time,
      queryParams.username ?? '',
    ],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const res = requireServerSuccess(
        await getUserQuotaDates(queryParams, false)
      )
      return res.data ?? EMPTY_QUOTA_DATA
    },
    staleTime: 60_000,
  })

  const rawData = quotaQuery.data ?? EMPTY_QUOTA_DATA

  const summary = useMemo(
    () => buildModelAnalyticsSummary(rawData, timeRangeMinutes),
    [rawData, timeRangeMinutes]
  )

  const otherLabel = t('Other')
  const seriesData = useMemo(() => {
    void currencyConfig
    return buildModelSeriesData(
      rawData,
      granularity,
      otherLabel,
      BRAND_MODEL_PALETTE.length
    )
  }, [currencyConfig, granularity, otherLabel, rawData])

  const topModels = useMemo(
    () => buildTopModelsSpendRanking(rawData, 6),
    [rawData]
  )

  const formatYAxisTick = useCallback(
    (value: number) => {
      void currencyConfig
      const { meta } = getCurrencyDisplay()
      if (meta.kind === 'tokens') {
        return formatCompactNumber(value, intlLocale)
      }
      return formatLocalCurrencyAmount(value, {
        digitsLarge: 2,
        digitsSmall: 4,
        abbreviate: true,
      })
    },
    [currencyConfig, intlLocale]
  )

  const tokenRows = useMemo(() => {
    const { ioTokens, cacheReadTokens, cacheCreationTokens, maxBarValue } =
      summary.tokenBreakdown
    const calcPct = (val: number) =>
      maxBarValue > 0 ? Math.min(100, Math.round((val / maxBarValue) * 100)) : 0

    return [
      {
        key: 'io',
        label: t('Input & Output'),
        value: ioTokens,
        pct: calcPct(ioTokens),
        color: BRAND_MODEL_PALETTE[0],
      },
      {
        key: 'cache-read',
        label: t('Cache Read'),
        value: cacheReadTokens,
        pct: calcPct(cacheReadTokens),
        color: BRAND_MODEL_PALETTE[3],
      },
      {
        key: 'cache-write',
        label: t('Cache Write'),
        value: cacheCreationTokens,
        pct: calcPct(cacheCreationTokens),
        color: BRAND_MODEL_PALETTE[2],
      },
    ]
  }, [summary.tokenBreakdown, t])

  const kpiItems = [
    {
      key: 'spend',
      label: t('Total Spend'),
      value: formatQuota(summary.totalQuota),
      fullValue: formatQuota(summary.totalQuota),
      wideOnMobile: false,
    },
    {
      key: 'requests',
      label: t('Total Requests'),
      value: formatCompactNumber(summary.totalCount, intlLocale),
      fullValue: formatNumber(summary.totalCount, intlLocale),
      wideOnMobile: false,
    },
    {
      key: 'tokens',
      label: t('Total Tokens'),
      value: formatCompactNumber(summary.totalTokens, intlLocale),
      fullValue: formatNumber(summary.totalTokens, intlLocale),
      wideOnMobile: false,
    },
    {
      key: 'cache',
      label: t('Cache Hit Rate'),
      value: `${summary.cacheHitRatePct.toFixed(1)}%`,
      fullValue: `${summary.cacheHitRatePct.toFixed(1)}%`,
      wideOnMobile: false,
    },
    {
      key: 'rates',
      label: t('Avg RPM / TPM'),
      value: `${formatNumber(summary.avgRpm, intlLocale)} / ${formatCompactNumber(summary.avgTpm, intlLocale)}`,
      fullValue: `${formatNumber(summary.avgRpm, intlLocale)} / ${formatNumber(summary.avgTpm, intlLocale)}`,
      wideOnMobile: true,
    },
  ]

  if (quotaQuery.isError) {
    return (
      <div className='bg-card flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed px-6 py-12 text-center'>
        <p className='text-muted-foreground text-sm'>
          {t('Failed to load usage data')}
        </p>
        <Button
          type='button'
          variant='outline'
          size='sm'
          onClick={() => {
            void quotaQuery.refetch()
          }}
        >
          {t('Retry')}
        </Button>
      </div>
    )
  }

  return (
    <div className='space-y-4'>
      {/* Row 1: 5-Column Hairline KPI Strip */}
      <div className='bg-border/60 grid grid-cols-2 gap-px overflow-hidden rounded-xl border lg:grid-cols-5'>
        {quotaQuery.isLoading
          ? KPI_SKELETON_KEYS.map((key, index) => (
              <div
                key={key}
                className={cn(
                  'bg-card flex flex-col gap-2 px-4 py-3.5',
                  index === KPI_SKELETON_KEYS.length - 1 &&
                    'col-span-2 lg:col-span-1'
                )}
              >
                <Skeleton className='h-3.5 w-20' />
                <Skeleton className='h-7 w-24' />
              </div>
            ))
          : kpiItems.map((item) => (
              <div
                key={item.key}
                className={cn(
                  'bg-card flex flex-col justify-between gap-1.5 px-4 py-3.5',
                  item.wideOnMobile && 'col-span-2 lg:col-span-1'
                )}
              >
                <span className='text-muted-foreground text-xs'>
                  {item.label}
                </span>
                <span
                  title={item.fullValue}
                  className='text-foreground truncate font-mono text-xl font-semibold tracking-tight tabular-nums'
                >
                  {item.value}
                </span>
              </div>
            ))}
      </div>

      {/* Row 2: Main Recharts Trend Card */}
      <div className='bg-card rounded-xl border p-5'>
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <div>
            <h2 className='text-foreground text-sm font-semibold'>
              {t('Model Usage Trend')}
            </h2>
            <p className='text-muted-foreground mt-0.5 font-mono text-xs tabular-nums'>
              {formatQuota(summary.totalQuota)}
              {seriesData.totalModelsCount > BRAND_MODEL_PALETTE.length && (
                <>
                  {' · '}
                  {t('Top {{count}} models + Other', {
                    count: BRAND_MODEL_PALETTE.length,
                  })}
                </>
              )}
            </p>
          </div>

          <div
            role='group'
            aria-label={t('Model Usage Trend')}
            className='bg-muted/40 inline-flex items-center rounded-lg border p-0.5'
          >
            <button
              type='button'
              aria-pressed={chartMode === 'area'}
              onClick={() => setChartModeOverride('area')}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                chartMode === 'area'
                  ? 'bg-background text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t('Line')}
            </button>
            <button
              type='button'
              aria-pressed={chartMode === 'bar'}
              onClick={() => setChartModeOverride('bar')}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                chartMode === 'bar'
                  ? 'bg-background text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t('Stacked Bar')}
            </button>
          </div>
        </div>

        {!quotaQuery.isLoading && seriesData.series.length > 0 && (
          <div className='mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs'>
            {seriesData.series.map((s) => (
              <div key={s.key} className='flex items-center gap-1.5'>
                <span
                  className='size-2 shrink-0 rounded-full'
                  style={{ backgroundColor: s.color }}
                  aria-hidden='true'
                />
                <span className='text-foreground max-w-40 truncate font-mono text-[11px]'>
                  {s.label}
                </span>
                <span className='text-muted-foreground font-mono text-[11px] tabular-nums'>
                  {formatQuota(s.totalQuota)}
                </span>
              </div>
            ))}
          </div>
        )}

        {quotaQuery.isLoading && (
          <Skeleton className='mt-4 h-72 w-full rounded-lg' />
        )}

        {!quotaQuery.isLoading && seriesData.points.length === 0 && (
          <div className='text-muted-foreground mt-4 flex h-72 items-center justify-center rounded-lg border border-dashed text-xs'>
            {t('No usage data in this time range')}
          </div>
        )}

        {!quotaQuery.isLoading && seriesData.points.length > 0 && (
          <div
            className='mt-4 h-72 w-full'
            data-testid='models-analytics-chart'
          >
            <ResponsiveContainer
              width='100%'
              height='100%'
              initialDimension={{ width: 640, height: 280 }}
            >
              {chartMode === 'area' ? (
                <AreaChart
                  data={seriesData.points}
                  margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                >
                  <defs>
                    {seriesData.series.map((s) => (
                      <linearGradient
                        key={s.key}
                        id={`brand-model-grad-${s.key}`}
                        x1='0'
                        y1='0'
                        x2='0'
                        y2='1'
                      >
                        <stop
                          offset='0%'
                          stopColor={s.color}
                          stopOpacity={0.12}
                        />
                        <stop
                          offset='100%'
                          stopColor={s.color}
                          stopOpacity={0}
                        />
                      </linearGradient>
                    ))}
                  </defs>
                  <CartesianGrid
                    strokeDasharray='3 3'
                    vertical={false}
                    stroke='var(--border)'
                  />
                  <XAxis
                    dataKey='time'
                    tickLine={false}
                    axisLine={false}
                    tickMargin={8}
                    minTickGap={24}
                    tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    width={56}
                    tickMargin={6}
                    tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                    tickFormatter={formatYAxisTick}
                  />
                  <Tooltip
                    cursor={{
                      stroke: 'var(--border)',
                      strokeWidth: 1,
                      strokeDasharray: '3 3',
                    }}
                    content={<ModelsChartTooltip totalLabel={t('Total:')} />}
                  />
                  {seriesData.series.map((s) => (
                    <Area
                      key={s.key}
                      type='monotone'
                      dataKey={s.key}
                      name={s.label}
                      stroke={s.color}
                      strokeWidth={1.5}
                      fill={`url(#brand-model-grad-${s.key})`}
                      fillOpacity={1}
                      dot={false}
                      activeDot={{ r: 3.5, strokeWidth: 1.5 }}
                      isAnimationActive={false}
                    />
                  ))}
                </AreaChart>
              ) : (
                <BarChart
                  data={seriesData.points}
                  margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray='3 3'
                    vertical={false}
                    stroke='var(--border)'
                  />
                  <XAxis
                    dataKey='time'
                    tickLine={false}
                    axisLine={false}
                    tickMargin={8}
                    minTickGap={24}
                    tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    width={56}
                    tickMargin={6}
                    tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                    tickFormatter={formatYAxisTick}
                  />
                  <Tooltip
                    cursor={{
                      fill: 'var(--muted)',
                      fillOpacity: 0.35,
                      stroke: 'var(--border)',
                      strokeWidth: 1,
                      strokeDasharray: '3 3',
                    }}
                    content={<ModelsChartTooltip totalLabel={t('Total:')} />}
                  />
                  {seriesData.series.map((s) => (
                    <Bar
                      key={s.key}
                      dataKey={s.key}
                      name={s.label}
                      stackId='spend'
                      fill={s.color}
                      fillOpacity={0.85}
                      maxBarSize={32}
                      isAnimationActive={false}
                    />
                  ))}
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Row 3: Bottom 6+6 Split */}
      <div className='grid grid-cols-1 gap-4 lg:grid-cols-12'>
        {/* Left: Top Models by Spend */}
        <div className='bg-card rounded-xl border p-5 lg:col-span-6'>
          <div className='flex items-center justify-between gap-2'>
            <h3 className='text-foreground text-sm font-semibold'>
              {t('Top Models by Spend')}
            </h3>
            <span className='text-muted-foreground font-mono text-xs tabular-nums'>
              {formatQuota(topModels.totalQuota)}
            </span>
          </div>

          {quotaQuery.isLoading && (
            <div className='mt-4 space-y-3'>
              {LIST_SKELETON_KEYS.map((key) => (
                <Skeleton key={key} className='h-8 w-full' />
              ))}
            </div>
          )}

          {!quotaQuery.isLoading && topModels.items.length === 0 && (
            <div className='text-muted-foreground mt-4 flex h-40 items-center justify-center rounded-lg border border-dashed text-xs'>
              {t('No model spend recorded yet')}
            </div>
          )}

          {!quotaQuery.isLoading && topModels.items.length > 0 && (
            <div className='mt-4 space-y-3.5'>
              {topModels.items.map((item, idx) => {
                const barColor =
                  idx < BRAND_MODEL_PALETTE.length
                    ? BRAND_MODEL_PALETTE[idx]
                    : BRAND_OTHER_MODEL_COLOR
                return (
                  <div key={item.model} className='space-y-1.5'>
                    <div className='flex items-center justify-between gap-2 text-xs'>
                      <span className='text-foreground truncate font-mono font-medium'>
                        {item.model}
                      </span>
                      <span className='text-muted-foreground shrink-0 font-mono tabular-nums'>
                        {formatQuota(item.quota)} · {item.sharePct.toFixed(1)}%
                      </span>
                    </div>
                    <div className='bg-muted h-1.5 w-full overflow-hidden rounded-full'>
                      <div
                        className='h-full rounded-full transition-all'
                        style={{
                          width: `${item.barPct}%`,
                          backgroundColor: barColor,
                        }}
                      />
                    </div>
                    <div className='text-muted-foreground flex items-center justify-between text-[11px] tabular-nums'>
                      <span>
                        {t('Calls: {{count}}', {
                          count: formatNumber(item.count, intlLocale),
                        })}
                      </span>
                      <span className='font-mono'>
                        {formatCompactNumber(item.tokens, intlLocale)}{' '}
                        {t('Tokens')}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Right: Honest Token & Cache Breakdown */}
        <div className='bg-card rounded-xl border p-5 lg:col-span-6'>
          <div className='flex items-center justify-between gap-2'>
            <h3 className='text-foreground text-sm font-semibold'>
              {t('Token & Cache Breakdown')}
            </h3>
            <span className='text-muted-foreground font-mono text-xs tabular-nums'>
              {t('Cache Read Share')}: {summary.cacheHitRatePct.toFixed(1)}%
            </span>
          </div>

          {quotaQuery.isLoading && (
            <div className='mt-4 space-y-3'>
              {LIST_SKELETON_KEYS.map((key) => (
                <Skeleton key={key} className='h-8 w-full' />
              ))}
            </div>
          )}

          {!quotaQuery.isLoading && summary.tokenBreakdown.maxBarValue === 0 && (
            <div className='text-muted-foreground mt-4 flex h-40 items-center justify-center rounded-lg border border-dashed text-xs'>
              {t('No usage data in this time range')}
            </div>
          )}

          {!quotaQuery.isLoading && summary.tokenBreakdown.maxBarValue > 0 && (
            <div className='mt-4 space-y-4'>
              {tokenRows.map((row) => (
                <div key={row.key} className='space-y-1.5'>
                  <div className='flex items-center justify-between gap-2 text-xs'>
                    <span className='text-foreground font-medium'>
                      {row.label}
                    </span>
                    <span
                      title={formatNumber(row.value, intlLocale)}
                      className='text-muted-foreground font-mono tabular-nums'
                    >
                      {formatCompactNumber(row.value, intlLocale)}
                    </span>
                  </div>
                  <div className='bg-muted h-1.5 w-full overflow-hidden rounded-full'>
                    <div
                      className='h-full rounded-full transition-all'
                      style={{
                        width: `${row.pct}%`,
                        backgroundColor: row.color,
                      }}
                    />
                  </div>
                </div>
              ))}

              <div className='border-border/60 flex items-center justify-between border-t pt-3 text-xs'>
                <span className='text-muted-foreground'>
                  {t('Cache Hit Rate')}
                </span>
                <span className='text-foreground font-mono font-semibold tabular-nums'>
                  {summary.cacheHitRatePct.toFixed(1)}%
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

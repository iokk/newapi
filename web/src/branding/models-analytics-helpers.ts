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
import { calculateDashboardStats, safeDivide } from '@/features/dashboard/lib'
import type { QuotaDataItem } from '@/features/dashboard/types'
import dayjs from '@/lib/dayjs'
import { quotaUnitsToDollars } from '@/lib/format'
import { formatChartTime, type TimeGranularity } from '@/lib/time'

export const BRAND_MODEL_PALETTE = [
  '#3b82f6',
  '#06b6d4',
  '#8b5cf6',
  '#10b981',
  '#64748b',
] as const

export const BRAND_OTHER_MODEL_COLOR = '#94a3b8'

export interface ModelAnalyticsSummary {
  totalQuota: number
  totalCount: number
  totalTokens: number
  cacheHitRatePct: number
  avgRpm: number
  avgTpm: number
  activeModelCount: number
  tokenBreakdown: {
    ioTokens: number
    cacheReadTokens: number
    cacheCreationTokens: number
    maxBarValue: number
  }
}

interface ModelSeriesItem {
  key: string
  label: string
  color: string
  isOther: boolean
  totalQuota: number
}

export interface ModelSeriesPoint {
  time: string
  timestamp: number
  totalQuota: number
  rawQuotas: Record<string, number>
  [seriesKey: string]: number | string | Record<string, number>
}

export interface ModelSeriesData {
  series: ModelSeriesItem[]
  points: ModelSeriesPoint[]
  totalModelsCount: number
}

interface TopModelSpendItem {
  model: string
  quota: number
  count: number
  tokens: number
  sharePct: number
  barPct: number
}

export interface TopModelsSpendRanking {
  items: TopModelSpendItem[]
  totalQuota: number
}

function normalizeModelName(raw?: string): string {
  const trimmed = raw?.trim()
  return trimmed || 'Unknown'
}

function formatBucketKey(
  timestamp: number,
  granularity: TimeGranularity
): string {
  const d = dayjs(timestamp * 1000)
  if (granularity === 'hour') {
    return d.format('YYYY-MM-DD HH:00')
  }
  if (granularity === 'week') {
    return `${d.format('YYYY-MM-DD')} - ${d.add(6, 'day').format('YYYY-MM-DD')}`
  }
  return d.format('YYYY-MM-DD')
}

export function buildModelAnalyticsSummary(
  data: QuotaDataItem[] = [],
  timeRangeMinutes = 0
): ModelAnalyticsSummary {
  const stats = calculateDashboardStats(data)
  const safeMinutes =
    Number.isFinite(timeRangeMinutes) && timeRangeMinutes > 0
      ? timeRangeMinutes
      : 0

  const avgRpm = safeMinutes > 0 ? safeDivide(stats.totalCount, safeMinutes) : 0
  const avgTpm =
    safeMinutes > 0 ? safeDivide(stats.totalTokens, safeMinutes) : 0
  const cacheHitRatePct = Math.min(
    100,
    Math.max(
      0,
      safeDivide(stats.totalCacheReadTokens * 100, stats.totalTokens, 1)
    )
  )

  const activeModels = new Set<string>()
  for (const item of data) {
    const count = Number(item.count) || 0
    const quota = Number(item.quota) || 0
    const tokens = Number(item.token_used) || 0
    if (count > 0 || quota > 0 || tokens > 0) {
      activeModels.add(normalizeModelName(item.model_name))
    }
  }

  return {
    totalQuota: stats.totalQuota,
    totalCount: stats.totalCount,
    totalTokens: stats.totalTokens,
    cacheHitRatePct,
    avgRpm,
    avgTpm,
    activeModelCount: activeModels.size,
    tokenBreakdown: {
      ioTokens: stats.totalTokens,
      cacheReadTokens: stats.totalCacheReadTokens,
      cacheCreationTokens: stats.totalCacheCreationTokens,
      maxBarValue: Math.max(
        stats.totalTokens,
        stats.totalCacheReadTokens,
        stats.totalCacheCreationTokens
      ),
    },
  }
}

export function buildModelSeriesData(
  data: QuotaDataItem[] = [],
  timeGranularity: TimeGranularity = 'hour',
  otherLabel = 'Other',
  topLimit = BRAND_MODEL_PALETTE.length
): ModelSeriesData {
  const safeTopLimit = Math.max(
    1,
    Math.min(BRAND_MODEL_PALETTE.length, Math.floor(topLimit))
  )

  const modelTotals = new Map<
    string,
    { quota: number; count: number; tokens: number }
  >()
  const validRows: Array<{
    ts: number
    bucketKey: string
    timeLabel: string
    model: string
    quota: number
  }> = []

  for (const item of data) {
    const ts = Number(item.created_at)
    if (!Number.isFinite(ts) || ts <= 0) continue

    const model = normalizeModelName(item.model_name)
    const quota = Math.max(0, Number(item.quota) || 0)
    const count = Math.max(0, Number(item.count) || 0)
    const tokens = Math.max(0, Number(item.token_used) || 0)

    const existing = modelTotals.get(model) ?? { quota: 0, count: 0, tokens: 0 }
    modelTotals.set(model, {
      quota: existing.quota + quota,
      count: existing.count + count,
      tokens: existing.tokens + tokens,
    })

    validRows.push({
      ts,
      bucketKey: formatBucketKey(ts, timeGranularity),
      timeLabel: formatChartTime(ts, timeGranularity),
      model,
      quota,
    })
  }

  if (validRows.length === 0) {
    return { series: [], points: [], totalModelsCount: 0 }
  }

  const rankedModels = [...modelTotals.entries()].sort((a, b) => {
    if (b[1].quota !== a[1].quota) return b[1].quota - a[1].quota
    if (b[1].count !== a[1].count) return b[1].count - a[1].count
    if (b[1].tokens !== a[1].tokens) return b[1].tokens - a[1].tokens
    return a[0].localeCompare(b[0])
  })

  const topModels = rankedModels.slice(0, safeTopLimit)
  const hasOther = rankedModels.length > safeTopLimit

  const series: ModelSeriesItem[] = topModels.map(([model, totals], index) => ({
    key: `s${index}`,
    label: model,
    color: BRAND_MODEL_PALETTE[index],
    isOther: false,
    totalQuota: totals.quota,
  }))

  const modelToSeriesKey = new Map<string, string>()
  for (let i = 0; i < topModels.length; i += 1) {
    modelToSeriesKey.set(topModels[i][0], `s${i}`)
  }

  if (hasOther) {
    let otherQuota = 0
    for (let i = safeTopLimit; i < rankedModels.length; i += 1) {
      otherQuota += rankedModels[i][1].quota
      modelToSeriesKey.set(rankedModels[i][0], 'sOther')
    }
    series.push({
      key: 'sOther',
      label: otherLabel,
      color: BRAND_OTHER_MODEL_COLOR,
      isOther: true,
      totalQuota: otherQuota,
    })
  }

  const bucketMap = new Map<
    string,
    {
      time: string
      minTs: number
      totalQuota: number
      rawQuotas: Record<string, number>
    }
  >()

  for (const row of validRows) {
    const seriesKey = modelToSeriesKey.get(row.model)
    if (!seriesKey) continue

    let bucket = bucketMap.get(row.bucketKey)
    if (!bucket) {
      const initialRawQuotas: Record<string, number> = {}
      for (const s of series) {
        initialRawQuotas[s.key] = 0
      }
      bucket = {
        time: row.timeLabel,
        minTs: row.ts,
        totalQuota: 0,
        rawQuotas: initialRawQuotas,
      }
      bucketMap.set(row.bucketKey, bucket)
    } else if (row.ts < bucket.minTs) {
      bucket.minTs = row.ts
    }

    bucket.totalQuota += row.quota
    bucket.rawQuotas[seriesKey] = (bucket.rawQuotas[seriesKey] ?? 0) + row.quota
  }

  const sortedBuckets = [...bucketMap.values()].sort(
    (a, b) => a.minTs - b.minTs
  )

  const points: ModelSeriesPoint[] = sortedBuckets.map((bucket) => {
    const point: ModelSeriesPoint = {
      time: bucket.time,
      timestamp: bucket.minTs,
      totalQuota: bucket.totalQuota,
      rawQuotas: bucket.rawQuotas,
    }
    for (const s of series) {
      point[s.key] = Number(
        quotaUnitsToDollars(bucket.rawQuotas[s.key] ?? 0).toFixed(6)
      )
    }
    return point
  })

  return {
    series,
    points,
    totalModelsCount: rankedModels.length,
  }
}

export function buildTopModelsSpendRanking(
  data: QuotaDataItem[] = [],
  limit = 6
): TopModelsSpendRanking {
  const safeLimit = Math.max(1, Math.floor(limit))
  const byModel = new Map<
    string,
    { quota: number; count: number; tokens: number }
  >()

  for (const item of data) {
    const model = normalizeModelName(item.model_name)
    const quota = Math.max(0, Number(item.quota) || 0)
    const count = Math.max(0, Number(item.count) || 0)
    const tokens = Math.max(0, Number(item.token_used) || 0)
    const existing = byModel.get(model) ?? { quota: 0, count: 0, tokens: 0 }
    byModel.set(model, {
      quota: existing.quota + quota,
      count: existing.count + count,
      tokens: existing.tokens + tokens,
    })
  }

  const sorted = [...byModel.entries()]
    .map(([model, stats]) => ({ model, ...stats }))
    .sort((a, b) => {
      if (b.quota !== a.quota) return b.quota - a.quota
      if (b.count !== a.count) return b.count - a.count
      if (b.tokens !== a.tokens) return b.tokens - a.tokens
      return a.model.localeCompare(b.model)
    })

  const totalQuota = sorted.reduce((sum, item) => sum + item.quota, 0)
  const maxQuota = sorted[0]?.quota ?? 0
  const maxCount = Math.max(0, ...sorted.map((item) => item.count))

  const items: TopModelSpendItem[] = sorted.slice(0, safeLimit).map((item) => {
    const sharePct =
      totalQuota > 0
        ? Math.min(100, Math.round((item.quota / totalQuota) * 1000) / 10)
        : 0
    let barPct = 0
    if (maxQuota > 0) {
      barPct = Math.min(100, Math.round((item.quota / maxQuota) * 1000) / 10)
    } else if (maxCount > 0) {
      barPct = Math.min(100, Math.round((item.count / maxCount) * 1000) / 10)
    }

    return {
      model: item.model,
      quota: item.quota,
      count: item.count,
      tokens: item.tokens,
      sharePct,
      barPct,
    }
  })

  return { items, totalQuota }
}

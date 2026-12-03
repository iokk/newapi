/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  Activity,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  KeyRound,
  Plug,
  Plus,
  Wallet,
  X,
  Zap,
} from 'lucide-react'
import { type ReactNode, useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  type TooltipContentProps,
  XAxis,
  YAxis,
} from 'recharts'
import { toast } from 'sonner'

import { CopyButton } from '@/components/copy-button'
import { SectionPageLayout } from '@/components/layout'
import { buttonVariants } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { getUserQuotaDates } from '@/features/dashboard/api'
import { AnnouncementDetailModal } from '@/features/dashboard/components/overview/announcement-detail-dialog'
import { PerformanceHealthPanel } from '@/features/dashboard/components/overview/performance-health-panel'
import { UptimePanel } from '@/features/dashboard/components/overview/uptime-panel'
import {
  useAnnouncements,
  useApiInfo,
  useDashboardContentVisibility,
} from '@/features/dashboard/hooks/use-status-data'
import { getPreviewText } from '@/features/dashboard/lib'
import {
  getDefaultPingStatus,
  getLatencyColorClass,
  testUrlLatency,
} from '@/features/dashboard/lib/api-info'
import type { AnnouncementItem, PingStatus } from '@/features/dashboard/types'
import { fetchTokenKey, getApiKeys } from '@/features/keys/api'
import type { ApiKey } from '@/features/keys/types'
import { getSelfSubscriptionFull } from '@/features/subscriptions/api'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { useIsSidebarModuleVisible } from '@/hooks/use-sidebar-config'
import { toIntlLocale } from '@/i18n/languages'
import { getUserModels } from '@/lib/api'
import { getAnnouncementColorClass } from '@/lib/colors'
import { formatLocalCurrencyAmount, getCurrencyDisplay } from '@/lib/currency'
import {
  formatCompactNumber,
  formatNumber,
  formatQuota,
  quotaUnitsToDollars,
} from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { ROLE } from '@/lib/roles'
import { requireServerSuccess } from '@/lib/server-error-message'
import { computeTimeRange } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'
import { useSystemConfigStore } from '@/stores/system-config-store'

import { BrandDashboardTabs } from './dashboard-tabs'
import {
  type AccountHealthState,
  buildDailyTrendPoints,
  buildOverviewCurlSnippet,
  type DailyTrendPoint,
  normalizeOverviewBaseUrl,
  pickOverviewExampleModel,
  resolveAccountHealthState,
  summarizeActiveSubscriptions,
} from './overview-helpers'

const DISMISSED_ANNOUNCEMENT_KEY = 'bozzii_dismissed_announcement_id'
const EMPTY_KEYS: ApiKey[] = []
const MAX_FLAGSHIP_MODELS = 8
const MODEL_SKELETON_KEYS = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'] as const

const FLAGSHIP_MODEL_PATTERNS: readonly RegExp[] = [
  /claude/i,
  /^gpt|chatgpt|^o[134]-/i,
  /deepseek/i,
  /gemini/i,
  /glm|qwen/i,
]

function pickFlagshipModels(
  models?: string[] | null,
  limit = MAX_FLAGSHIP_MODELS
): string[] {
  if (!Array.isArray(models) || models.length === 0) return []
  const unique = [...new Set(models.filter(Boolean))]
  const prioritized: string[] = []
  const picked = new Set<string>()

  for (const pattern of FLAGSHIP_MODEL_PATTERNS) {
    for (const model of unique) {
      if (prioritized.length >= limit) break
      if (!picked.has(model) && pattern.test(model)) {
        prioritized.push(model)
        picked.add(model)
      }
    }
    if (prioritized.length >= limit) break
  }

  for (const model of unique) {
    if (prioritized.length >= limit) break
    if (!picked.has(model)) {
      prioritized.push(model)
      picked.add(model)
    }
  }

  return prioritized
}

function getVendorDotClass(modelId: string): string {
  const lower = modelId.toLowerCase()
  if (lower.includes('claude')) return 'bg-amber-500'
  if (
    lower.includes('gpt') ||
    lower.startsWith('o1') ||
    lower.startsWith('o3') ||
    lower.startsWith('o4')
  ) {
    return 'bg-emerald-500'
  }
  if (lower.includes('deepseek')) return 'bg-blue-500'
  if (lower.includes('gemini')) return 'bg-sky-500'
  if (lower.includes('glm') || lower.includes('qwen')) return 'bg-violet-500'
  return 'bg-muted-foreground/60'
}

function getSavedDismissedAnnouncementId(): string | null {
  if (typeof window === 'undefined') return null
  return window.localStorage.getItem(DISMISSED_ANNOUNCEMENT_KEY)
}

const HEALTH_META: Record<
  AccountHealthState,
  { dotClass: string; labelKey: string; textClass: string }
> = {
  healthy: {
    dotClass: 'bg-emerald-500',
    labelKey: 'Sufficient balance',
    textClass: 'text-emerald-700 dark:text-emerald-400',
  },
  low: {
    dotClass: 'bg-amber-500',
    labelKey: 'Low balance',
    textClass: 'text-amber-700 dark:text-amber-400',
  },
  depleted: {
    dotClass: 'bg-destructive',
    labelKey: 'Balance depleted',
    textClass: 'text-destructive',
  },
}

interface OverviewChartPoint extends DailyTrendPoint {
  displayAmount: number
}

function OverviewTrendTooltip({
  active,
  payload,
}: Partial<TooltipContentProps<number, string>>) {
  const { t, i18n } = useTranslation()
  if (!active || !payload || payload.length === 0) {
    return null
  }
  const point = payload[0]?.payload as OverviewChartPoint | undefined
  if (!point) {
    return null
  }
  const intlLocale = toIntlLocale(i18n.resolvedLanguage || i18n.language)

  return (
    <div className='bg-popover/95 text-popover-foreground rounded-lg border px-3 py-2 text-xs shadow-sm backdrop-blur-xs'>
      <p className='text-foreground font-mono tabular-nums'>
        {t('{{date}} Usage {{quota}} ({{count}} requests)', {
          date: point.label,
          quota: formatQuota(point.quota),
          count: formatNumber(point.requests, intlLocale),
        })}
      </p>
    </div>
  )
}

/**
 * Full-width 8+4 AI Relay Workbench Overview:
 * - Left 8 cols: Compact Asset & Burn Strip, Hot Flagship Models Quick-Copy, 7-Day Usage Trend.
 * - Right 4 cols: 30-Second Dual-Protocol API & Client Quick-Connect Card (single source of connection actions).
 * - Admin ops health panels collapsed behind a 1-line summary bar below the workbench.
 */
export function BrandOverviewDashboard() {
  const { t, i18n } = useTranslation()
  const intlLocale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const user = useAuthStore((state) => state.auth.user)
  const currencyConfig = useSystemConfigStore((state) => state.config.currency)
  const isAdmin = Boolean(user?.role && user.role >= ROLE.ADMIN)
  const isWalletVisible = useIsSidebarModuleVisible('/wallet')
  const {
    announcements: showAnnouncementsPanel,
    uptimeKuma: showUptimePanel,
  } = useDashboardContentVisibility()
  const { items: announcements } = useAnnouncements()
  const { items: apiInfoItems } = useApiInfo()
  const { copyToClipboard } = useCopyToClipboard({ notify: false })

  const [dismissedAnnouncementId, setDismissedAnnouncementId] = useState<
    string | null
  >(() => getSavedDismissedAnnouncementId())
  const [selectedAnnouncement, setSelectedAnnouncement] =
    useState<AnnouncementItem | null>(null)
  const [announcementDialogOpen, setAnnouncementDialogOpen] = useState(false)
  const [adminHealthOpen, setAdminHealthOpen] = useState(false)
  const [pingStatus, setPingStatus] = useState<PingStatus>(getDefaultPingStatus)
  const [copyingCurl, setCopyingCurl] = useState(false)
  const [copiedModelId, setCopiedModelId] = useState<string | null>(null)

  const sevenDayRange = useMemo(() => computeTimeRange(7), [])

  const apiKeysQuery = useQuery({
    queryKey: ['brand-overview', 'keys', user?.id ?? 0],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const res = requireServerSuccess(await getApiKeys({ p: 1, size: 10 }))
      return (res.data?.items ?? []) as ApiKey[]
    },
    staleTime: 60_000,
  })

  const modelsQuery = useQuery({
    queryKey: ['brand-overview', 'models', user?.id ?? 0],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const res = requireServerSuccess(await getUserModels())
      return (res.data ?? []) as string[]
    },
    staleTime: 300_000,
  })

  const subscriptionQuery = useQuery({
    queryKey: ['brand-overview', 'subscriptions', user?.id ?? 0],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const res = requireServerSuccess(await getSelfSubscriptionFull())
      return res.data?.subscriptions ?? []
    },
    staleTime: 60_000,
  })

  const trendQuery = useQuery({
    queryKey: [
      'brand-overview',
      'trend-7d',
      user?.id ?? 0,
      sevenDayRange.start_timestamp,
      sevenDayRange.end_timestamp,
    ],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const res = requireServerSuccess(
        await getUserQuotaDates(
          {
            start_timestamp: sevenDayRange.start_timestamp,
            end_timestamp: sevenDayRange.end_timestamp,
            default_time: 'day',
          },
          false
        )
      )
      return res.data ?? []
    },
    staleTime: 60_000,
  })

  const keys = apiKeysQuery.data ?? EMPTY_KEYS
  const activeKeyCount = useMemo(
    () => keys.filter((k) => k.status === 1).length,
    [keys]
  )
  const preferredKey = useMemo(
    () => keys.find((k) => k.status === 1) ?? keys[0] ?? null,
    [keys]
  )

  const subSummary = useMemo(
    () => summarizeActiveSubscriptions(subscriptionQuery.data ?? []),
    [subscriptionQuery.data]
  )

  const walletQuota = Number(user?.quota ?? 0)
  const totalRequests = Number(user?.request_count ?? 0)
  const totalAvailableQuota = subSummary.hasUnlimited
    ? walletQuota
    : walletQuota + subSummary.remainQuota

  const trendPoints = useMemo(
    () => buildDailyTrendPoints(trendQuery.data ?? [], 7),
    [trendQuery.data]
  )
  const recent24hUsage = trendPoints.at(-1)?.quota ?? 0
  const sevenDayQuotaTotal = useMemo(
    () => trendPoints.reduce((sum, pt) => sum + pt.quota, 0),
    [trendPoints]
  )
  const sevenDayRequestTotal = useMemo(
    () => trendPoints.reduce((sum, pt) => sum + pt.requests, 0),
    [trendPoints]
  )
  const chartTrendPoints = useMemo<OverviewChartPoint[]>(() => {
    void currencyConfig
    return trendPoints.map((pt) => ({
      ...pt,
      displayAmount: Number(quotaUnitsToDollars(pt.quota).toFixed(6)),
    }))
  }, [currencyConfig, trendPoints])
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

  const healthState = useMemo(
    () =>
      resolveAccountHealthState({
        walletQuota,
        activeSubRemainQuota: subSummary.remainQuota,
        hasUnlimitedSub: subSummary.hasUnlimited,
        recent24hUsage,
      }),
    [
      walletQuota,
      subSummary.remainQuota,
      subSummary.hasUnlimited,
      recent24hUsage,
    ]
  )
  const healthMeta = HEALTH_META[healthState]

  const primaryApiInfo = apiInfoItems[0]
  const baseUrl = normalizeOverviewBaseUrl(primaryApiInfo?.url)
  const openAiBaseUrl = `${baseUrl}/v1`
  const exampleModel = useMemo(
    () => pickOverviewExampleModel(modelsQuery.data),
    [modelsQuery.data]
  )
  const flagshipModels = useMemo(
    () => pickFlagshipModels(modelsQuery.data, MAX_FLAGSHIP_MODELS),
    [modelsQuery.data]
  )

  const handleCopyModel = useCallback(
    async (modelId: string) => {
      try {
        await copyToClipboard(modelId)
        setCopiedModelId(modelId)
        toast.success(t('Copied to clipboard'))
        window.setTimeout(() => {
          setCopiedModelId((current) => (current === modelId ? null : current))
        }, 1500)
      } catch (error) {
        handleServerError(error, t('Copy failed'))
      }
    },
    [copyToClipboard, t]
  )

  const handleCopyCurl = useCallback(async () => {
    setCopyingCurl(true)
    try {
      let resolvedKey = 'sk-your-api-key'
      if (preferredKey?.id) {
        const keyRes = await fetchTokenKey(preferredKey.id)
        if (keyRes.success && keyRes.data?.key) {
          resolvedKey = keyRes.data.key.startsWith('sk-')
            ? keyRes.data.key
            : `sk-${keyRes.data.key}`
        }
      }
      const cmd = buildOverviewCurlSnippet({
        baseUrl,
        apiKey: resolvedKey,
        model: exampleModel,
      })
      await copyToClipboard(cmd)
      toast.success(t('Copied to clipboard'))
    } catch (error) {
      handleServerError(error, t('Copy failed'))
    } finally {
      setCopyingCurl(false)
    }
  }, [baseUrl, copyToClipboard, exampleModel, preferredKey?.id, t])

  const handleTestLatency = useCallback(async () => {
    setPingStatus({ latency: null, testing: true, error: false })
    const result = await testUrlLatency(baseUrl)
    setPingStatus(result)
  }, [baseUrl])

  const latestAnnouncement = announcements[0] ?? null
  const latestAnnouncementKey = latestAnnouncement
    ? String(
        latestAnnouncement.id ??
          latestAnnouncement.publishDate ??
          latestAnnouncement.content.slice(0, 32)
      )
    : null
  const showAnnouncementStrip = Boolean(
    showAnnouncementsPanel &&
      latestAnnouncement &&
      latestAnnouncementKey &&
      dismissedAnnouncementId !== latestAnnouncementKey
  )

  const handleDismissAnnouncement = () => {
    if (!latestAnnouncementKey) return
    setDismissedAnnouncementId(latestAnnouncementKey)
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(
        DISMISSED_ANNOUNCEMENT_KEY,
        latestAnnouncementKey
      )
    }
  }

  let pingLabel: ReactNode = t('Ping')
  if (pingStatus.testing) {
    pingLabel = t('Pinging…')
  } else if (pingStatus.latency !== null) {
    pingLabel = (
      <span
        className={cn(
          'font-mono font-medium',
          getLatencyColorClass(pingStatus.latency)
        )}
      >
        {pingStatus.latency}ms
      </span>
    )
  } else if (pingStatus.error) {
    pingLabel = t('Unreachable')
  }

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t('Overview')}</SectionPageLayout.Title>
      <SectionPageLayout.Content>
        <div className='space-y-4'>
          <BrandDashboardTabs activeSection='overview' />

          <div className='flex w-full flex-col gap-4'>
            {/* Optional 1-line Dismissible Announcement Strip */}
            {showAnnouncementStrip && latestAnnouncement && (
              <div className='bg-card flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs'>
                <button
                  type='button'
                  onClick={() => {
                    setSelectedAnnouncement(latestAnnouncement)
                    setAnnouncementDialogOpen(true)
                  }}
                  className='group flex min-w-0 flex-1 items-center gap-2.5 text-left outline-none'
                >
                  <span
                    className={cn(
                      'size-1.5 shrink-0 rounded-full',
                      getAnnouncementColorClass(latestAnnouncement.type)
                    )}
                    aria-hidden='true'
                  />
                  <span className='text-foreground group-hover:text-primary truncate font-medium transition-colors'>
                    {getPreviewText(latestAnnouncement.content)}
                  </span>
                  <span className='text-muted-foreground hidden shrink-0 sm:inline'>
                    {t('View details')}
                  </span>
                </button>
                <div className='flex shrink-0 items-center gap-2'>
                  <Link
                    to='/contact'
                    search={{ tab: 'announcements' } as never}
                    className='text-muted-foreground hover:text-foreground hidden text-[11px] transition-colors md:inline'
                  >
                    {t('All announcements')}
                  </Link>
                  <button
                    type='button'
                    onClick={handleDismissAnnouncement}
                    aria-label={t('Dismiss announcement')}
                    className='text-muted-foreground hover:text-foreground rounded-sm p-0.5 transition-colors'
                  >
                    <X className='size-3.5' aria-hidden='true' />
                  </button>
                </div>
              </div>
            )}

            {/* Full-Width 8+4 Asymmetric AI Relay Workbench */}
            <div
              className='grid grid-cols-1 gap-5 xl:grid-cols-12'
              data-testid='overview-workbench-grid'
            >
              {/* Left 8 Columns: Asset Strip + Flagship Models + 7-Day Trend */}
              <div className='flex flex-col gap-4 xl:col-span-8'>
                {/* Card 1: Compact Asset & Burn Strip */}
                <div className='bg-card rounded-xl border p-5'>
                  <div className='flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between'>
                    {/* Left: Primary Balance + Subscription Progress + CTA */}
                    <div className='min-w-0 flex-1 space-y-3'>
                      <div className='flex flex-wrap items-center gap-2.5'>
                        <span className='text-muted-foreground text-xs font-medium'>
                          {t('Available Balance')}
                        </span>
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 text-[11px] font-medium',
                            healthMeta.textClass
                          )}
                        >
                          <span
                            className={cn(
                              'size-1.5 rounded-full',
                              healthMeta.dotClass
                            )}
                            aria-hidden='true'
                          />
                          {t(healthMeta.labelKey)}
                        </span>
                      </div>

                      {subscriptionQuery.isLoading ? (
                        <Skeleton className='h-9 w-36' />
                      ) : (
                        <div className='text-foreground font-mono text-3xl font-semibold tracking-tight tabular-nums'>
                          {subSummary.hasUnlimited
                            ? t('Unlimited')
                            : formatQuota(totalAvailableQuota)}
                        </div>
                      )}

                      {subSummary.activeCount > 0 &&
                      !subSummary.hasUnlimited &&
                      subSummary.totalQuota > 0 ? (
                        <div className='max-w-xs space-y-1'>
                          <Progress
                            value={subSummary.usagePercent}
                            className='h-1.5'
                          />
                          <div className='text-muted-foreground text-[11px] tabular-nums'>
                            {t('Wallet balance {{quota}}', {
                              quota: formatQuota(walletQuota),
                            })}
                          </div>
                        </div>
                      ) : (
                        <div className='text-muted-foreground text-xs tabular-nums'>
                          {t('Wallet balance {{quota}}', {
                            quota: formatQuota(walletQuota),
                          })}
                        </div>
                      )}

                      <div className='flex flex-wrap items-center gap-3 pt-0.5'>
                        <Link
                          to={isWalletVisible ? '/wallet' : '/contact'}
                          className={cn(
                            buttonVariants({ variant: 'default', size: 'sm' }),
                            'h-8 gap-1.5 px-3.5 text-xs'
                          )}
                        >
                          <Wallet className='size-3.5' aria-hidden='true' />
                          {isWalletVisible
                            ? t('Top Up / Plans')
                            : t('Contact Sales to Top Up')}
                        </Link>
                        <Link
                          to='/profile'
                          className='text-muted-foreground hover:text-foreground inline-flex items-center gap-0.5 text-xs transition-colors'
                        >
                          {t('Balance Alert')}
                          <ChevronRight className='size-3.5' aria-hidden='true' />
                        </Link>
                      </div>
                    </div>

                    {/* Right: 3 Compact Inline Burn Metrics */}
                    <div className='border-border/60 grid grid-cols-3 gap-4 border-t pt-4 lg:w-auto lg:min-w-[270px] lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6'>
                      <div className='space-y-1'>
                        <div className='text-muted-foreground text-[11px]'>
                          {t('Today Usage')}
                        </div>
                        <div className='text-foreground font-mono text-lg font-semibold tracking-tight tabular-nums'>
                          {formatQuota(recent24hUsage)}
                        </div>
                      </div>
                      <div className='space-y-1'>
                        <div className='text-muted-foreground text-[11px]'>
                          {t('7-Day Usage')}
                        </div>
                        <div className='text-foreground font-mono text-lg font-semibold tracking-tight tabular-nums'>
                          {formatQuota(sevenDayQuotaTotal)}
                        </div>
                      </div>
                      <div className='space-y-1'>
                        <div className='text-muted-foreground text-[11px]'>
                          {t('Total Requests')}
                        </div>
                        <div className='text-foreground font-mono text-lg font-semibold tracking-tight tabular-nums'>
                          {formatNumber(totalRequests, intlLocale)}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Card 2: Hot Available Models Quick-Copy Card */}
                <div className='bg-card flex flex-col gap-3.5 rounded-xl border p-5'>
                  <div className='flex flex-wrap items-baseline justify-between gap-2'>
                    <div className='flex flex-wrap items-baseline gap-2'>
                      <h2 className='text-foreground text-sm font-semibold'>
                        {t('Available Flagship Models')}
                      </h2>
                      <span className='text-muted-foreground text-xs'>
                        {t('Click to copy model ID')}
                      </span>
                    </div>
                    <Link
                      to='/pricing'
                      className='text-muted-foreground hover:text-foreground inline-flex items-center gap-0.5 text-xs transition-colors'
                    >
                      {t('All Model Pricing')}
                      <ChevronRight className='size-3.5' aria-hidden='true' />
                    </Link>
                  </div>

                  {modelsQuery.isLoading && (
                    <div className='grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3'>
                      {MODEL_SKELETON_KEYS.map((skeletonKey) => (
                        <Skeleton
                          key={skeletonKey}
                          className='h-9 rounded-lg'
                        />
                      ))}
                    </div>
                  )}
                  {!modelsQuery.isLoading && flagshipModels.length === 0 && (
                    <div className='text-muted-foreground flex items-center justify-between rounded-lg border border-dashed px-3.5 py-3 text-xs'>
                      <span>{t('No models available yet')}</span>
                      <Link
                        to='/pricing'
                        className='text-foreground hover:text-primary inline-flex items-center gap-0.5 font-medium transition-colors'
                      >
                        {t('All Model Pricing')}
                        <ChevronRight className='size-3.5' aria-hidden='true' />
                      </Link>
                    </div>
                  )}
                  {!modelsQuery.isLoading && flagshipModels.length > 0 && (
                    <div
                      className='grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3'
                      data-testid='overview-flagship-models'
                    >
                      {flagshipModels.map((modelId) => {
                        const isCopied = copiedModelId === modelId
                        return (
                          <button
                            key={modelId}
                            type='button'
                            onClick={() => handleCopyModel(modelId)}
                            title={t('Copy model ID')}
                            className='bg-muted/35 hover:bg-muted/70 hover:border-foreground/20 group flex min-w-0 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors'
                          >
                            <span className='flex min-w-0 items-center gap-2'>
                              <span
                                className={cn(
                                  'size-2 shrink-0 rounded-full',
                                  getVendorDotClass(modelId)
                                )}
                                aria-hidden='true'
                              />
                              <code className='text-foreground truncate font-mono text-xs'>
                                {modelId}
                              </code>
                            </span>
                            {isCopied ? (
                              <Check
                                className='size-3.5 shrink-0 text-emerald-500'
                                aria-hidden='true'
                              />
                            ) : (
                              <Copy
                                className='text-muted-foreground size-3.5 shrink-0 opacity-50 transition-opacity group-hover:opacity-100'
                                aria-hidden='true'
                              />
                            )}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>

                {/* Card 3: 7-Day Usage Trend */}
                <div className='bg-card flex flex-col justify-between gap-3.5 rounded-xl border p-5'>
                  <div className='flex flex-wrap items-baseline justify-between gap-2'>
                    <div className='space-y-0.5'>
                      <h2 className='text-foreground text-sm font-semibold'>
                        {t('7-Day Usage Trend')}
                      </h2>
                      <p className='text-muted-foreground font-mono text-xs tabular-nums'>
                        {t('7-Day Total {{quota}} ({{count}} requests)', {
                          quota: formatQuota(sevenDayQuotaTotal),
                          count: formatNumber(sevenDayRequestTotal, intlLocale),
                        })}
                      </p>
                    </div>
                    <Link
                      to='/dashboard/$section'
                      params={{ section: 'models' }}
                      className='text-muted-foreground hover:text-foreground inline-flex items-center gap-0.5 text-xs transition-colors'
                    >
                      {t('Detailed Analytics')}
                      <ArrowUpRight className='size-3.5' aria-hidden='true' />
                    </Link>
                  </div>

                  {trendQuery.isLoading && (
                    <Skeleton className='h-40 w-full rounded-lg' />
                  )}
                  {!trendQuery.isLoading && sevenDayRequestTotal === 0 && (
                    <div className='text-muted-foreground flex h-28 items-center justify-center rounded-lg border border-dashed text-xs'>
                      {t('No usage data in this time range')}
                    </div>
                  )}
                  {!trendQuery.isLoading && sevenDayRequestTotal > 0 && (
                    <div className='h-40 w-full' data-testid='overview-7d-chart'>
                      <ResponsiveContainer
                        width='100%'
                        height='100%'
                        initialDimension={{ width: 480, height: 160 }}
                      >
                        <AreaChart
                          data={chartTrendPoints}
                          margin={{ top: 6, right: 6, left: 0, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient
                              id='overview-7d-grad'
                              x1='0'
                              y1='0'
                              x2='0'
                              y2='1'
                            >
                              <stop
                                offset='0%'
                                stopColor='#3b82f6'
                                stopOpacity={0.12}
                              />
                              <stop
                                offset='100%'
                                stopColor='#3b82f6'
                                stopOpacity={0}
                              />
                            </linearGradient>
                          </defs>
                          <CartesianGrid
                            strokeDasharray='3 3'
                            vertical={false}
                            stroke='var(--border)'
                          />
                          <XAxis
                            dataKey='label'
                            tickLine={false}
                            axisLine={false}
                            tickMargin={6}
                            tick={{
                              fontSize: 11,
                              fill: 'var(--muted-foreground)',
                            }}
                          />
                          <YAxis
                            tickLine={false}
                            axisLine={false}
                            width={48}
                            tickMargin={4}
                            tick={{
                              fontSize: 11,
                              fill: 'var(--muted-foreground)',
                            }}
                            tickFormatter={formatYAxisTick}
                          />
                          <Tooltip
                            cursor={{
                              stroke: 'var(--border)',
                              strokeWidth: 1,
                              strokeDasharray: '3 3',
                            }}
                            content={<OverviewTrendTooltip />}
                          />
                          <Area
                            type='monotone'
                            dataKey='displayAmount'
                            stroke='#3b82f6'
                            strokeWidth={1.5}
                            fill='url(#overview-7d-grad)'
                            fillOpacity={1}
                            dot={false}
                            activeDot={{ r: 3.5, strokeWidth: 1.5 }}
                            isAnimationActive={false}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              </div>

              {/* Right 4 Columns: 30-Second API & Client Quick-Connect Card */}
              <div className='flex flex-col gap-4 xl:col-span-4'>
                <div className='bg-card flex h-full flex-col justify-between gap-4 rounded-xl border p-5'>
                  <div className='space-y-4'>
                    {/* Card Header */}
                    <div className='flex items-center justify-between gap-2'>
                      <h2 className='text-foreground text-sm font-semibold'>
                        {t('Quick Connect')}
                      </h2>
                      <div className='flex items-center gap-2'>
                        <span className='inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400'>
                          <span
                            className='size-1.5 rounded-full bg-emerald-500'
                            aria-hidden='true'
                          />
                          {t('Ready')}
                        </span>
                        <button
                          type='button'
                          onClick={handleTestLatency}
                          disabled={pingStatus.testing}
                          className='text-muted-foreground hover:text-foreground inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors'
                        >
                          <Zap
                            className={cn(
                              'size-3',
                              pingStatus.testing && 'animate-pulse'
                            )}
                            aria-hidden='true'
                          />
                          {pingLabel}
                        </button>
                      </div>
                    </div>

                    {/* Dual-Protocol Base URLs */}
                    <div className='space-y-2.5'>
                      {/* Row 1: OpenAI / General (/v1) */}
                      <div className='space-y-1'>
                        <div className='flex items-center justify-between gap-2 text-[11px]'>
                          <span className='text-foreground font-medium'>
                            {t('OpenAI / General')}
                          </span>
                          <span className='text-muted-foreground truncate'>
                            Cursor · Cherry Studio
                          </span>
                        </div>
                        <div className='bg-muted/40 flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5'>
                          <code
                            className='text-foreground truncate font-mono text-xs'
                            data-testid='overview-openai-base-url'
                          >
                            {openAiBaseUrl}
                          </code>
                          <CopyButton
                            value={openAiBaseUrl}
                            variant='ghost'
                            size='sm'
                            className='size-7 shrink-0 p-0'
                            iconClassName='size-3.5'
                            tooltip={t('Copy OpenAI Base URL')}
                            aria-label={t('Copy OpenAI Base URL')}
                          />
                        </div>
                      </div>

                      {/* Row 2: Anthropic Native (root) */}
                      <div className='space-y-1'>
                        <div className='flex items-center justify-between gap-2 text-[11px]'>
                          <span className='text-foreground font-medium'>
                            {t('Anthropic Native')}
                          </span>
                          <span className='text-muted-foreground truncate'>
                            Claude Code
                          </span>
                        </div>
                        <div className='bg-muted/40 flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5'>
                          <code
                            className='text-foreground truncate font-mono text-xs'
                            data-testid='overview-anthropic-base-url'
                          >
                            {baseUrl}
                          </code>
                          <CopyButton
                            value={baseUrl}
                            variant='ghost'
                            size='sm'
                            className='size-7 shrink-0 p-0'
                            iconClassName='size-3.5'
                            tooltip={t('Copy Anthropic Base URL')}
                            aria-label={t('Copy Anthropic Base URL')}
                          />
                        </div>
                      </div>
                    </div>

                    {/* API Keys Block */}
                    <div className='border-border/60 space-y-2.5 border-t pt-4'>
                      <div className='flex items-center justify-between gap-2'>
                        <span className='text-muted-foreground inline-flex items-center gap-1.5 text-xs font-medium'>
                          <KeyRound className='size-3.5' aria-hidden='true' />
                          {t('API Keys')}
                        </span>
                        <span className='text-foreground font-mono text-xs font-medium tabular-nums'>
                          {formatNumber(activeKeyCount, intlLocale)}{' '}
                          {t('Active')}
                        </span>
                      </div>

                      {activeKeyCount === 0 ? (
                        <Link
                          to='/keys'
                          className={cn(
                            buttonVariants({ variant: 'default', size: 'sm' }),
                            'h-8 w-full gap-1.5 text-xs'
                          )}
                        >
                          <Plus className='size-3.5' aria-hidden='true' />
                          {t('Create API Key')}
                        </Link>
                      ) : (
                        <Link
                          to='/keys'
                          className='bg-muted/35 hover:bg-muted/70 text-foreground flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium transition-colors'
                        >
                          <span>
                            {t('Manage Keys')} ({formatNumber(activeKeyCount, intlLocale)})
                          </span>
                          <ChevronRight
                            className='text-muted-foreground size-3.5'
                            aria-hidden='true'
                          />
                        </Link>
                      )}
                    </div>
                  </div>

                  {/* Bottom: 1-Click Client Setup CTA + Copy cURL */}
                  <div className='border-border/60 space-y-2.5 border-t pt-4'>
                    <Link
                      to='/client-config'
                      className={cn(
                        buttonVariants({ variant: 'outline', size: 'sm' }),
                        'h-auto w-full flex-col items-start gap-0.5 px-3 py-2.5 text-left'
                      )}
                    >
                      <span className='flex w-full items-center justify-between text-xs font-medium'>
                        <span className='inline-flex items-center gap-1.5'>
                          <Plug className='size-3.5' aria-hidden='true' />
                          {t('1-Click Client Setup')}
                        </span>
                        <ChevronRight className='size-3.5' aria-hidden='true' />
                      </span>
                      <span className='text-muted-foreground text-[11px] font-normal'>
                        Cursor · Claude Code · Cherry Studio · WorkBuddy
                      </span>
                    </Link>

                    <button
                      type='button'
                      onClick={handleCopyCurl}
                      disabled={copyingCurl}
                      className='text-muted-foreground hover:text-foreground inline-flex w-full items-center justify-center gap-1.5 py-1 text-xs transition-colors'
                    >
                      <Copy className='size-3' aria-hidden='true' />
                      {t('Copy cURL example')}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Admin-only Collapsible Ops Health (collapsed by default to keep Overview crisp) */}
            {isAdmin && (
              <div className='space-y-3'>
                <button
                  type='button'
                  onClick={() => setAdminHealthOpen((open) => !open)}
                  className='bg-card hover:bg-muted/30 flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-xs transition-colors'
                >
                  <span className='text-foreground inline-flex items-center gap-2 font-medium'>
                    <Activity
                      className='text-muted-foreground size-3.5'
                      aria-hidden='true'
                    />
                    {t('Ops Health Monitoring (Admin)')}
                  </span>
                  <span className='text-muted-foreground inline-flex items-center gap-1'>
                    {adminHealthOpen
                      ? t('Collapse')
                      : t('Expand to view 24h success rate & latency')}
                    <ChevronDown
                      className={cn(
                        'size-3.5 transition-transform',
                        adminHealthOpen && 'rotate-180'
                      )}
                      aria-hidden='true'
                    />
                  </span>
                </button>
                {adminHealthOpen && (
                  <div className='space-y-4'>
                    <PerformanceHealthPanel />
                    {showUptimePanel && <UptimePanel />}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <AnnouncementDetailModal
          open={announcementDialogOpen}
          onOpenChange={setAnnouncementDialogOpen}
          announcement={selectedAnnouncement}
        />
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}

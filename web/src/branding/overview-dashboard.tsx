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
  ChevronDown,
  ChevronRight,
  Copy,
  KeyRound,
  Plug,
  Terminal,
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
import { Button, buttonVariants } from '@/components/ui/button'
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
  isColdStartUser,
  normalizeOverviewBaseUrl,
  pickOverviewExampleModel,
  resolveAccountHealthState,
  summarizeActiveSubscriptions,
} from './overview-helpers'

const DISMISSED_ANNOUNCEMENT_KEY = 'bozzii_dismissed_announcement_id'
const EMPTY_KEYS: ApiKey[] = []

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
 * OpenRouter Asset Focus + Cloudflare Progressive Disclosure Overview:
 * - Single primary visual anchor: Available Balance & Usage paired with 7-day monochrome trend.
 * - Single-line API Readiness Bar (Base URL, copy, latency ping, 1-click client setup).
 * - Session-scoped onboarding drawer: auto-opens ONLY for cold-start users, never traps active users via localStorage.
 * - Admin ops health panels collapsed behind a 1-line summary bar by default to preserve visual clarity.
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
  const [manualSetupGuide, setManualSetupGuide] = useState<boolean | null>(null)
  const [adminHealthOpen, setAdminHealthOpen] = useState(false)
  const [pingStatus, setPingStatus] = useState<PingStatus>(getDefaultPingStatus)
  const [copyingCurl, setCopyingCurl] = useState(false)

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
  const totalUsedQuota = Number(user?.used_quota ?? 0)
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

  const coldStart = isColdStartUser({
    keyCount: keys.length,
    requestCount: totalRequests,
    walletQuota,
    activeSubCount: subSummary.activeCount,
  })

  const setupStatusReady =
    apiKeysQuery.isFetched && subscriptionQuery.isFetched && Boolean(user)
  const showSetupGuide =
    manualSetupGuide ?? (setupStatusReady ? coldStart : false)

  const primaryApiInfo = apiInfoItems[0]
  const baseUrl = normalizeOverviewBaseUrl(primaryApiInfo?.url)
  const exampleModel = useMemo(
    () => pickOverviewExampleModel(modelsQuery.data),
    [modelsQuery.data]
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
      <SectionPageLayout.Actions>
        <Button
          variant='ghost'
          size='sm'
          className='text-muted-foreground hover:text-foreground h-8 gap-1.5 text-xs'
          onClick={() => setManualSetupGuide(!showSetupGuide)}
        >
          <Terminal className='size-3.5' aria-hidden='true' />
          {showSetupGuide ? t('Hide setup guide') : t('Setup guide')}
        </Button>
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <div className='space-y-4'>
          <BrandDashboardTabs activeSection='overview' />
          <div className='flex w-full max-w-6xl flex-col gap-4'>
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

            {/* OpenRouter-style Calm Centered Cold-Start Hero */}
            {showSetupGuide && (
              <div className='bg-card relative rounded-xl border px-6 py-7 text-center'>
                <button
                  type='button'
                  onClick={() => setManualSetupGuide(false)}
                  aria-label={t('Hide')}
                  className='text-muted-foreground hover:text-foreground absolute top-3 right-3 rounded-md p-1 transition-colors'
                >
                  <X className='size-3.5' aria-hidden='true' />
                </button>
                <h2 className='text-foreground text-base font-semibold tracking-tight'>
                  {t('Make your first request')}
                </h2>
                <p className='text-muted-foreground mx-auto mt-1.5 max-w-lg text-xs leading-relaxed'>
                  {t(
                    'Create an API key and connect your client in one click. Your usage and spend will appear here automatically.'
                  )}
                </p>
                <div className='mt-5 flex flex-wrap items-center justify-center gap-2.5'>
                  <Link
                    to='/keys'
                    className={cn(
                      buttonVariants({ variant: 'default', size: 'sm' }),
                      'h-8 gap-1.5 px-3.5 text-xs'
                    )}
                  >
                    <KeyRound className='size-3.5' aria-hidden='true' />
                    {t('Create API Key')}
                  </Link>
                  <Link
                    to='/client-config'
                    className={cn(
                      buttonVariants({ variant: 'outline', size: 'sm' }),
                      'h-8 gap-1.5 px-3.5 text-xs'
                    )}
                  >
                    <Plug className='size-3.5' aria-hidden='true' />
                    {t('1-Click Client Setup')}
                  </Link>
                  {isWalletVisible && (
                    <Link
                      to='/wallet'
                      className={cn(
                        buttonVariants({ variant: 'outline', size: 'sm' }),
                        'h-8 gap-1.5 px-3.5 text-xs'
                      )}
                    >
                      <Wallet className='size-3.5' aria-hidden='true' />
                      {t('Top Up / Plans')}
                    </Link>
                  )}
                  <button
                    type='button'
                    onClick={handleCopyCurl}
                    disabled={copyingCurl}
                    className='text-muted-foreground hover:text-foreground inline-flex items-center gap-1 px-2 py-1 text-xs underline-offset-4 transition-colors hover:underline'
                  >
                    <Copy className='size-3' aria-hidden='true' />
                    {t('Copy cURL example')}
                  </button>
                </div>
              </div>
            )}

            {/* Row 1: OpenRouter-style 4-Column Restrained KPI Strip */}
            <div className='grid grid-cols-2 gap-3.5 lg:grid-cols-4'>
              {/* KPI 1: Available Balance */}
              <div className='bg-card flex flex-col justify-between gap-2.5 rounded-xl border px-4 py-4'>
                <div className='flex items-center justify-between gap-2'>
                  <span className='text-muted-foreground text-xs'>
                    {t('Available Balance')}
                  </span>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 text-[11px] font-medium',
                      healthMeta.textClass
                    )}
                  >
                    <span
                      className={cn(
                        'size-1.5 rounded-full',
                        healthMeta.dotClass
                      )}
                    />
                    {t(healthMeta.labelKey)}
                  </span>
                </div>
                {subscriptionQuery.isLoading ? (
                  <Skeleton className='h-8 w-28' />
                ) : (
                  <div className='text-foreground font-mono text-2xl font-semibold tracking-tight tabular-nums'>
                    {subSummary.hasUnlimited
                      ? t('Unlimited')
                      : formatQuota(totalAvailableQuota)}
                  </div>
                )}
                {subSummary.activeCount > 0 &&
                !subSummary.hasUnlimited &&
                subSummary.totalQuota > 0 ? (
                  <div className='space-y-1'>
                    <Progress
                      value={subSummary.usagePercent}
                      className='h-1'
                    />
                    <div className='text-muted-foreground flex items-center justify-between text-[11px] tabular-nums'>
                      <span className='truncate'>
                        {t('Wallet {{quota}}', {
                          quota: formatQuota(walletQuota),
                        })}
                      </span>
                      <Link
                        to={isWalletVisible ? '/wallet' : '/contact'}
                        className='hover:text-foreground shrink-0 transition-colors'
                      >
                        {isWalletVisible ? t('Top Up') : t('Support')} ›
                      </Link>
                    </div>
                  </div>
                ) : (
                  <div className='text-muted-foreground flex items-center justify-between gap-2 text-[11px] tabular-nums'>
                    <span className='truncate'>
                      {t('Wallet balance {{quota}}', {
                        quota: formatQuota(walletQuota),
                      })}
                    </span>
                    <Link
                      to={isWalletVisible ? '/wallet' : '/contact'}
                      className='hover:text-foreground shrink-0 transition-colors'
                    >
                      {isWalletVisible ? t('Top Up') : t('Support')} ›
                    </Link>
                  </div>
                )}
              </div>

              {/* KPI 2: Today Usage */}
              <div className='bg-card flex flex-col justify-between gap-2.5 rounded-xl border px-4 py-4'>
                <span className='text-muted-foreground text-xs'>
                  {t('Today Usage')}
                </span>
                <div className='text-foreground font-mono text-2xl font-semibold tracking-tight tabular-nums'>
                  {formatQuota(recent24hUsage)}
                </div>
                <div className='text-muted-foreground truncate text-[11px] tabular-nums'>
                  {t('7-Day Total {{quota}}', {
                    quota: formatQuota(sevenDayQuotaTotal),
                  })}
                </div>
              </div>

              {/* KPI 3: Total Requests */}
              <div className='bg-card flex flex-col justify-between gap-2.5 rounded-xl border px-4 py-4'>
                <span className='text-muted-foreground text-xs'>
                  {t('Total Requests')}
                </span>
                <div className='text-foreground font-mono text-2xl font-semibold tracking-tight tabular-nums'>
                  {formatNumber(totalRequests)}
                </div>
                <div className='text-muted-foreground truncate text-[11px] tabular-nums'>
                  {t('Total Usage')} {formatQuota(totalUsedQuota)}
                </div>
              </div>

              {/* KPI 4: Active API Keys */}
              <div className='bg-card flex flex-col justify-between gap-2.5 rounded-xl border px-4 py-4'>
                <div className='flex items-center justify-between gap-2'>
                  <span className='text-muted-foreground text-xs'>
                    {t('API Keys')}
                  </span>
                  <Link
                    to='/keys'
                    className='text-muted-foreground hover:text-foreground text-[11px] transition-colors'
                  >
                    {t('Manage Keys')} ›
                  </Link>
                </div>
                <div className='text-foreground font-mono text-2xl font-semibold tracking-tight tabular-nums'>
                  {formatNumber(activeKeyCount)}
                </div>
                <div className='text-muted-foreground truncate text-[11px]'>
                  {activeKeyCount > 0
                    ? t('Active API keys ready to use')
                    : t('No active keys yet')}
                </div>
              </div>
            </div>

            {/* Row 2: 2-Column Activity Trend + Quick Client Setup */}
            <div className='grid grid-cols-1 gap-4 lg:grid-cols-12'>
              {/* Left: 7-Day Activity Trend (with OpenRouter calm empty state) */}
              <div className='bg-card flex flex-col justify-between gap-4 rounded-xl border p-5 lg:col-span-7'>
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
                  <Skeleton className='h-36 w-full rounded-lg' />
                )}
                {!trendQuery.isLoading && sevenDayRequestTotal === 0 && (
                  <div className='text-muted-foreground flex h-36 items-center justify-center rounded-lg border border-dashed text-xs'>
                    {t('No usage data in this time range')}
                  </div>
                )}
                {!trendQuery.isLoading && sevenDayRequestTotal > 0 && (
                  <div className='h-36 w-full' data-testid='overview-7d-chart'>
                    <ResponsiveContainer
                      width='100%'
                      height='100%'
                      initialDimension={{ width: 480, height: 144 }}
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

              {/* Right: Beginner-Friendly API Endpoint & 1-Click Client Setup */}
              <div className='bg-card flex flex-col justify-between gap-4 rounded-xl border p-5 lg:col-span-5'>
                <div className='space-y-3'>
                  <div className='flex items-center justify-between gap-2'>
                    <h2 className='text-foreground text-sm font-semibold'>
                      {t('API & Client Quick Setup')}
                    </h2>
                    <span className='inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400'>
                      <span
                        className='size-1.5 rounded-full bg-emerald-500'
                        aria-hidden='true'
                      />
                      {t('Ready')}
                    </span>
                  </div>

                  <div className='bg-muted/40 flex items-center justify-between gap-2 rounded-lg border px-3 py-2'>
                    <code className='text-foreground truncate font-mono text-xs'>
                      {baseUrl}
                    </code>
                    <div className='flex shrink-0 items-center gap-1'>
                      <CopyButton
                        value={baseUrl}
                        variant='ghost'
                        size='sm'
                        className='size-7 p-0'
                        iconClassName='size-3.5'
                        tooltip={t('Copy URL')}
                        aria-label={t('Copy URL')}
                      />
                      <button
                        type='button'
                        onClick={handleTestLatency}
                        disabled={pingStatus.testing}
                        className='text-muted-foreground hover:text-foreground inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] transition-colors'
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

                  <p className='text-muted-foreground text-xs leading-relaxed'>
                    {t(
                      'Works out of the box with Cursor, Claude Code, Cherry Studio, Chatbox, and OpenAI / Anthropic SDKs.'
                    )}
                  </p>
                </div>

                <div className='flex flex-wrap items-center gap-2 pt-1'>
                  <Link
                    to='/client-config'
                    className={cn(
                      buttonVariants({ variant: 'outline', size: 'sm' }),
                      'h-8 flex-1 justify-between gap-1.5 text-xs'
                    )}
                  >
                    <span className='inline-flex items-center gap-1.5'>
                      <Plug className='size-3.5' aria-hidden='true' />
                      {t('1-Click Client Setup')}
                    </span>
                    <ChevronRight className='size-3.5' aria-hidden='true' />
                  </Link>
                </div>
              </div>
            </div>

          {/* Row 3: Admin-only Collapsible Ops Health (collapsed by default to keep Overview crisp) */}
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

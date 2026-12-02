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
  Terminal,
  Wallet,
  X,
  Zap,
} from 'lucide-react'
import { type ReactNode, useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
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
import { getUserModels } from '@/lib/api'
import { getAnnouncementColorClass } from '@/lib/colors'
import { formatNumber, formatQuota } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { ROLE } from '@/lib/roles'
import { requireServerSuccess } from '@/lib/server-error-message'
import { computeTimeRange } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

import { BrandDashboardTabs } from './dashboard-tabs'
import {
  type AccountHealthState,
  buildDailyTrendPoints,
  buildOverviewCurlSnippet,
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

function maskKeyForPreview(rawKey?: string): string {
  if (!rawKey) return 'sk-...'
  const full = rawKey.startsWith('sk-') ? rawKey : `sk-${rawKey}`
  if (full.length <= 14) return full
  return `${full.slice(0, 7)}...${full.slice(-4)}`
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

/**
 * OpenRouter Asset Focus + Cloudflare Progressive Disclosure Overview:
 * - Single primary visual anchor: Available Balance & Usage paired with 7-day monochrome trend.
 * - Single-line API Readiness Bar (Base URL, copy, latency ping, 1-click client setup).
 * - Session-scoped onboarding drawer: auto-opens ONLY for cold-start users, never traps active users via localStorage.
 * - Admin ops health panels collapsed behind a 1-line summary bar by default to preserve visual clarity.
 */
export function BrandOverviewDashboard() {
  const { t } = useTranslation()
  const user = useAuthStore((state) => state.auth.user)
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
  const [hoveredDayIndex, setHoveredDayIndex] = useState<number | null>(null)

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
  const maxTrendQuota = useMemo(
    () => Math.max(0, ...trendPoints.map((pt) => pt.quota)),
    [trendPoints]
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

  const curlDisplay = useMemo(
    () =>
      buildOverviewCurlSnippet({
        baseUrl,
        apiKey: maskKeyForPreview(preferredKey?.key),
        model: exampleModel,
      }),
    [baseUrl, preferredKey?.key, exampleModel]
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

  const onboardingSteps = [
    {
      index: 1,
      title: t('Create API Key'),
      description: t(
        'Generate isolated access credentials for your apps or local tools'
      ),
      completed: keys.length > 0,
      to: '/keys' as const,
      cta: keys.length > 0 ? t('Manage Keys') : t('Create'),
    },
    {
      index: 2,
      title: isWalletVisible
        ? t('Activate Starter Plan or Top Up')
        : t('Request Trial Credits'),
      description: isWalletVisible
        ? t('First order ¥19.9 gets ¥26 (+30% bonus), or top up as needed')
        : t('Contact our team for trial credits or corporate billing'),
      completed: walletQuota > 0 || subSummary.activeCount > 0,
      to: (isWalletVisible ? '/wallet' : '/contact') as '/wallet' | '/contact',
      cta: isWalletVisible ? t('Go to Wallet') : t('Contact Support'),
    },
    {
      index: 3,
      title: t('1-Click Client Setup or Make a Request'),
      description: t(
        'Automatically generate configs for WorkBuddy, Claude Code, and Codex'
      ),
      completed: totalRequests > 0,
      to: '/client-config' as const,
      cta: t('Configure'),
    },
  ]
  const completedSteps = onboardingSteps.filter((s) => s.completed).length
  const activeHoveredDay =
    hoveredDayIndex !== null ? trendPoints[hoveredDayIndex] : null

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
          <div className='mx-auto flex w-full max-w-6xl flex-col gap-5'>
            {/* Optional 1-line Dismissible Announcement Strip */}
          {showAnnouncementStrip && latestAnnouncement && (
            <div className='bg-card flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2 text-xs'>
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

          {/* Progressive-Disclosure Onboarding Panel (auto-open ONLY for cold-start, session-scoped) */}
          {showSetupGuide && (
            <div className='bg-card grid gap-5 rounded-xl border p-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]'>
              <div className='flex flex-col justify-between gap-3'>
                <div className='flex items-center justify-between gap-2'>
                  <div className='flex items-center gap-2'>
                    <h2 className='text-foreground text-sm font-semibold'>
                      {t('Quickstart')}
                    </h2>
                    <span className='bg-muted text-muted-foreground rounded-full px-2 py-0.5 font-mono text-[11px] tabular-nums'>
                      {completedSteps}/3
                    </span>
                  </div>
                  <button
                    type='button'
                    onClick={() => setManualSetupGuide(false)}
                    className='text-muted-foreground hover:text-foreground text-xs transition-colors'
                  >
                    {t('Hide')}
                  </button>
                </div>
                <ol className='divide-y rounded-lg border'>
                  {onboardingSteps.map((step) => (
                    <li key={step.index}>
                      <Link
                        to={step.to}
                        className='group hover:bg-muted/35 flex items-center justify-between gap-3 px-3 py-2.5 transition-colors'
                      >
                        <div className='flex min-w-0 items-center gap-2.5'>
                          <span
                            className={cn(
                              'flex size-5 shrink-0 items-center justify-center rounded-full border font-mono text-[11px] font-medium',
                              step.completed
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                                : 'border-border text-muted-foreground'
                            )}
                          >
                            {step.completed ? (
                              <Check className='size-3' />
                            ) : (
                              step.index
                            )}
                          </span>
                          <div className='min-w-0'>
                            <div className='text-foreground truncate text-xs font-medium'>
                              {step.title}
                            </div>
                            <p className='text-muted-foreground truncate text-[11px]'>
                              {step.description}
                            </p>
                          </div>
                        </div>
                        <span className='text-muted-foreground group-hover:text-foreground inline-flex shrink-0 items-center gap-0.5 text-xs transition-colors'>
                          {step.cta}
                          <ChevronRight className='size-3.5' />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </div>

              <div className='flex flex-col justify-between gap-3'>
                <div className='flex items-center justify-between gap-2'>
                  <div className='text-muted-foreground text-xs'>
                    {t('First request example')} ·{' '}
                    <span className='text-foreground font-mono'>
                      {exampleModel}
                    </span>
                  </div>
                  <Button
                    variant='outline'
                    size='sm'
                    className='h-7 gap-1.5 px-2.5 text-xs'
                    onClick={handleCopyCurl}
                    disabled={copyingCurl}
                  >
                    <Copy className='size-3' aria-hidden='true' />
                    {t('Copy command')}
                  </Button>
                </div>
                <pre className='bg-muted/40 text-foreground flex-1 overflow-x-auto rounded-lg border p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all'>
                  <code>{curlDisplay}</code>
                </pre>
              </div>
            </div>
          )}

          {/* Row 1: Primary Single-Screen Cockpit (Asset Hero + 7-Day Activity Trend) */}
          <div className='bg-card grid grid-cols-1 divide-y rounded-xl border lg:grid-cols-[minmax(320px,0.88fr)_minmax(0,1.12fr)] lg:divide-x lg:divide-y-0'>
            {/* Left: Primary Focal Point — Available Balance & Actions */}
            <div className='flex flex-col justify-between gap-5 p-6'>
              <div className='space-y-3'>
                <div className='flex items-center justify-between gap-2'>
                  <span className='text-muted-foreground text-xs font-medium'>
                    {t('Available Balance')}
                  </span>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 text-xs font-medium',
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
                  <Skeleton className='h-9 w-40' />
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
                  <div className='space-y-1.5'>
                    <Progress value={subSummary.usagePercent} className='h-1.5' />
                    <div className='text-muted-foreground flex justify-between text-[11px] tabular-nums'>
                      <span>
                        {subSummary.minRemainDays !== null
                          ? t('Plan remaining {{quota}} ({{days}}d)', {
                              quota: formatQuota(subSummary.remainQuota),
                              days: subSummary.minRemainDays,
                            })
                          : t('Plan remaining {{quota}}', {
                              quota: formatQuota(subSummary.remainQuota),
                            })}
                      </span>
                      <span>
                        {t('Wallet {{quota}}', {
                          quota: formatQuota(walletQuota),
                        })}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className='text-muted-foreground text-xs tabular-nums'>
                    {t('Wallet balance {{quota}}', {
                      quota: formatQuota(walletQuota),
                    })}
                    {subSummary.activeCount > 0
                      ? ` · ${t('{{count}} active subscription(s)', {
                          count: subSummary.activeCount,
                        })}`
                      : ''}
                  </div>
                )}
              </div>

              <div className='border-border/70 grid grid-cols-3 gap-3 border-t pt-4'>
                <div className='min-w-0'>
                  <div className='text-muted-foreground truncate text-[11px]'>
                    {t('Today Usage')}
                  </div>
                  <div className='text-foreground mt-0.5 truncate font-mono text-sm font-semibold tabular-nums'>
                    {formatQuota(recent24hUsage)}
                  </div>
                </div>
                <div className='min-w-0'>
                  <div className='text-muted-foreground truncate text-[11px]'>
                    {t('Total Usage')}
                  </div>
                  <div className='text-foreground mt-0.5 truncate font-mono text-sm font-semibold tabular-nums'>
                    {formatQuota(totalUsedQuota)}
                  </div>
                </div>
                <div className='min-w-0'>
                  <div className='text-muted-foreground truncate text-[11px]'>
                    {t('Total Requests')}
                  </div>
                  <div className='text-foreground mt-0.5 truncate font-mono text-sm font-semibold tabular-nums'>
                    {formatNumber(totalRequests)}
                  </div>
                </div>
              </div>

              <div className='flex flex-wrap items-center gap-2'>
                <Link
                  to={isWalletVisible ? '/wallet' : '/contact'}
                  className={cn(
                    buttonVariants({ variant: 'default', size: 'sm' }),
                    'h-8 gap-1.5 text-xs'
                  )}
                >
                  <Wallet className='size-3.5' aria-hidden='true' />
                  {isWalletVisible
                    ? t('Top Up / Plans')
                    : t('Contact Sales to Top Up')}
                </Link>
                <Link
                  to='/keys'
                  className={cn(
                    buttonVariants({ variant: 'outline', size: 'sm' }),
                    'h-8 gap-1.5 text-xs'
                  )}
                >
                  <KeyRound className='size-3.5' aria-hidden='true' />
                  {t('Manage Keys')}
                  <span className='text-muted-foreground font-mono tabular-nums'>
                    ({activeKeyCount})
                  </span>
                </Link>
              </div>
            </div>

            {/* Right: OpenRouter-Style Monochrome 7-Day Activity Trend */}
            <div className='flex flex-col justify-between gap-4 p-6'>
              <div className='flex flex-wrap items-baseline justify-between gap-2'>
                <div className='space-y-1'>
                  <h2 className='text-foreground text-sm font-semibold'>
                    {t('7-Day Usage Trend')}
                  </h2>
                  <p className='text-muted-foreground font-mono text-xs tabular-nums'>
                    {activeHoveredDay
                      ? t('{{date}} Usage {{quota}} ({{count}} requests)', {
                          date: activeHoveredDay.label,
                          quota: formatQuota(activeHoveredDay.quota),
                          count: formatNumber(activeHoveredDay.requests),
                        })
                      : t('7-Day Total {{quota}} ({{count}} requests)', {
                          quota: formatQuota(sevenDayQuotaTotal),
                          count: formatNumber(sevenDayRequestTotal),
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

              {trendQuery.isLoading ? (
                <Skeleton className='h-36 w-full rounded-lg' />
              ) : (
                <div className='grid h-36 grid-cols-7 items-end gap-2.5 sm:gap-3'>
                  {trendPoints.map((pt, idx) => {
                    const ratio =
                      maxTrendQuota > 0
                        ? Math.max(0.06, pt.quota / maxTrendQuota)
                        : 0.04
                    const isHovered = hoveredDayIndex === idx
                    let barToneClass = 'bg-muted'
                    if (pt.quota > 0) {
                      barToneClass = isHovered
                        ? 'bg-foreground'
                        : 'bg-foreground/75 group-hover:bg-foreground'
                    }
                    return (
                      <button
                        key={pt.dateKey}
                        type='button'
                        onMouseEnter={() => setHoveredDayIndex(idx)}
                        onMouseLeave={() => setHoveredDayIndex(null)}
                        onFocus={() => setHoveredDayIndex(idx)}
                        onBlur={() => setHoveredDayIndex(null)}
                        aria-label={t(
                          '{{date}}: {{quota}}, {{count}} requests',
                          {
                            date: pt.label,
                            quota: formatQuota(pt.quota),
                            count: pt.requests,
                          }
                        )}
                        className='group flex h-full flex-col items-center justify-end gap-2 outline-none'
                      >
                        <div className='flex w-full flex-1 items-end'>
                          <div
                            style={{
                              height: `${Math.round(ratio * 100)}%`,
                            }}
                            className={cn(
                              'w-full rounded-t-md transition-colors',
                              barToneClass
                            )}
                          />
                        </div>
                        <span
                          className={cn(
                            'font-mono text-[11px] tabular-nums transition-colors',
                            isHovered
                              ? 'text-foreground font-medium'
                              : 'text-muted-foreground'
                          )}
                        >
                          {pt.label}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Row 2: Minimal Cloudflare-Style API Readiness Bar */}
          <div className='bg-card flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs'>
            <div className='flex min-w-0 flex-wrap items-center gap-2.5'>
              <span className='inline-flex items-center gap-1.5 font-medium'>
                <span
                  className='size-1.5 rounded-full bg-emerald-500'
                  aria-hidden='true'
                />
                <span className='text-muted-foreground'>
                  {t('Primary API')}
                </span>
              </span>
              <code className='bg-muted/50 text-foreground rounded px-2 py-0.5 font-mono text-xs'>
                {baseUrl}
              </code>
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

            <Link
              to='/client-config'
              className='text-muted-foreground hover:text-foreground inline-flex items-center gap-1 font-medium transition-colors'
            >
              {t('1-Click Client Setup')}
              <ChevronRight className='size-3.5' aria-hidden='true' />
            </Link>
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

/*
 * CUSTOM(brand): Compact AI-console HUD profile bar for regular users.
 * Replaces the tall two-tier pastel ProfileHeader with a tight single-band
 * hairline strip: identity metadata on the left, tabular telemetry on the right.
 */
import { useTranslation } from 'react-i18next'

import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Skeleton } from '@/components/ui/skeleton'
import { getDisplayName } from '@/features/profile/lib'
import type { UserProfile } from '@/features/profile/types'
import { getUserAvatarFallback, getUserAvatarStyle } from '@/lib/avatar'
import { formatCompactNumber, formatQuota } from '@/lib/format'
import { getRoleLabel } from '@/lib/roles'

interface BrandProfileHeaderProps {
  profile: UserProfile | null
  loading: boolean
}

export function BrandProfileHeader({
  profile,
  loading,
}: BrandProfileHeaderProps) {
  const { t } = useTranslation()

  if (loading) {
    return (
      <div className='border-border bg-card flex flex-col gap-3 rounded-lg border p-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-4'>
        <div className='flex items-center gap-3'>
          <Skeleton className='size-10 rounded-md' />
          <div className='space-y-1.5'>
            <Skeleton className='h-4 w-36' />
            <Skeleton className='h-3.5 w-52' />
          </div>
        </div>
        <div className='grid grid-cols-3 gap-4'>
          <Skeleton className='h-9 w-24' />
          <Skeleton className='h-9 w-24' />
          <Skeleton className='h-9 w-20' />
        </div>
      </div>
    )
  }

  if (!profile) return null

  const displayName = getDisplayName(profile)
  const avatarName = profile.username || displayName
  const avatarFallback = getUserAvatarFallback(avatarName)
  const avatarFallbackStyle = getUserAvatarStyle(avatarName)
  const roleLabel = getRoleLabel(profile.role)

  const metrics = [
    {
      label: t('Current Balance'),
      value: formatQuota(profile.quota),
      accent: 'text-emerald-600 dark:text-emerald-400',
    },
    {
      label: t('Total Usage'),
      value: formatQuota(profile.used_quota),
      accent: 'text-foreground',
    },
    {
      label: t('API Requests'),
      value: formatCompactNumber(profile.request_count),
      accent: 'text-foreground',
    },
  ]

  return (
    <section className='border-border bg-card relative overflow-hidden rounded-lg border'>
      {/* Subtle 2px cobalt-to-cyan tech hairline along the top edge */}
      <div
        aria-hidden='true'
        className='from-primary via-sky-500/70 to-transparent h-[2px] w-full bg-gradient-to-r'
      />
      <div className='flex flex-col gap-3.5 px-4 py-3 lg:flex-row lg:items-center lg:justify-between'>
        <div className='flex min-w-0 items-center gap-3'>
          <Avatar className='size-10 shrink-0 rounded-md'>
            <AvatarFallback
              className='rounded-md text-sm font-semibold'
              style={avatarFallbackStyle}
            >
              {avatarFallback}
            </AvatarFallback>
          </Avatar>
          <div className='min-w-0'>
            <div className='flex flex-wrap items-center gap-1.5'>
              <h1 className='truncate text-base font-semibold tracking-tight'>
                {displayName}
              </h1>
              <span className='bg-muted text-muted-foreground rounded px-1.5 py-0.5 text-[11px] font-medium'>
                {roleLabel}
              </span>
              <span className='border-border bg-muted/60 text-muted-foreground rounded border px-1.5 py-0.5 font-mono text-[11px] tabular-nums'>
                UID {profile.id}
              </span>
            </div>
            <div className='text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs'>
              {profile.username && (
                <span className='font-mono'>@{profile.username}</span>
              )}
              {profile.email && (
                <>
                  <span aria-hidden='true' className='opacity-40'>
                    /
                  </span>
                  <span className='truncate'>{profile.email}</span>
                </>
              )}
              {profile.group && (
                <>
                  <span aria-hidden='true' className='opacity-40'>
                    /
                  </span>
                  <span>{profile.group}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className='divide-border border-border grid grid-cols-3 divide-x border-t pt-2.5 lg:shrink-0 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-4'>
          {metrics.map((metric) => (
            <div
              key={metric.label}
              className='px-3 first:pl-0 last:pr-0 lg:min-w-[116px]'
            >
              <div className='text-muted-foreground text-[11px] leading-tight'>
                {metric.label}
              </div>
              <div
                className={`mt-1 font-mono text-base font-semibold tracking-tight tabular-nums ${metric.accent}`}
              >
                {metric.value}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

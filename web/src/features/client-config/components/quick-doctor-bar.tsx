/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Loader2,
  Stethoscope,
  XCircle,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { LogErrorDiagnosticCard } from '@/branding/log-error-helper'
import { isErrorUsageLog } from '@/branding/log-diagnostics'
import { CopyButton } from '@/components/copy-button'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { API_KEY_STATUS } from '@/features/keys/constants'
import type { ApiKey } from '@/features/keys/types'
import { getUserLogs } from '@/features/usage-logs/api'
import type { UsageLog } from '@/features/usage-logs/data/schema'
import { parseLogOther } from '@/features/usage-logs/lib/format'
import type { LogOtherData } from '@/features/usage-logs/types'
import { getUserModels } from '@/lib/api'
import { cn } from '@/lib/utils'

type QuickFixChipId = '401' | '403' | '404' | '504'

type DoctorReport = {
  modelsOk: boolean
  modelCount: number
  latencyMs: number
  keyStatus: 'auto' | 'ok' | 'invalid'
  keyName?: string
  latestError?: { log: UsageLog; other: LogOtherData | null } | null
  checkedLogs: boolean
}

export function QuickDoctorBar({
  tokenId,
  endpointUrl,
  isAnthropicEndpoint,
}: {
  tokenId: number
  endpointUrl: string
  isAnthropicEndpoint: boolean
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [expanded, setExpanded] = useState(false)
  const [activeChip, setActiveChip] = useState<QuickFixChipId | null>(null)
  const [report, setReport] = useState<DoctorReport | null>(null)

  useEffect(() => {
    setReport(null)
  }, [tokenId, endpointUrl])

  const chips: {
    id: QuickFixChipId
    label: string
    cause: string
    fix: string
    actionHref?: string
    actionLabel?: string
    copyValue?: string
    copyLabel?: string
  }[] = [
    {
      id: '401',
      label: t('401 Auth Failed'),
      cause: t('API key is invalid, expired, or disabled.'),
      fix: t('Check in API Keys that the token is enabled and unexpired.'),
      actionHref: '/keys',
      actionLabel: t('Manage API Keys'),
    },
    {
      id: '403',
      label: t('402/403 Quota & Access'),
      cause: t(
        'Account or token balance is insufficient, or this model is not allowed on the key.'
      ),
      fix: t(
        'Check your account balance and the token quota limit and model allowlist in API Keys.'
      ),
      actionHref: '/wallet',
      actionLabel: t('Wallet'),
    },
    {
      id: '404',
      label: t('404 URL / Model'),
      cause: t(
        'Incorrect Base URL (e.g., extra /v1 for Anthropic) or an unavailable/retired model ID.'
      ),
      fix: t(
        'Verify Base URL matches this client ({{url}}) and check available models.',
        { url: endpointUrl }
      ),
      copyValue: endpointUrl,
      copyLabel: isAnthropicEndpoint
        ? t('Copy Anthropic Base URL')
        : t('Copy OpenAI Base URL'),
    },
    {
      id: '504',
      label: t('504 Timeout / Stream'),
      cause: t(
        'Non-streaming request exceeded the 120s gateway timeout, common for long outputs or deep reasoning.'
      ),
      fix: t(
        'Enable stream: true and increase client streaming read timeout to 120-300s.'
      ),
    },
  ]

  const doctorMutation = useMutation({
    mutationFn: async (): Promise<DoctorReport> => {
      const t0 = performance.now()
      const [modelsRes, logsRes] = await Promise.allSettled([
        getUserModels(),
        getUserLogs({ p: 1, page_size: 8 }),
      ])
      const latencyMs = Math.max(1, Math.round(performance.now() - t0))

      const models =
        modelsRes.status === 'fulfilled' &&
        modelsRes.value?.success &&
        Array.isArray(modelsRes.value.data)
          ? modelsRes.value.data
          : []
      const modelsOk =
        modelsRes.status === 'fulfilled' && modelsRes.value?.success === true

      const keys = queryClient.getQueryData<ApiKey[]>(['client-link', 'api-keys'])
      let keyStatus: DoctorReport['keyStatus'] = tokenId <= 0 ? 'auto' : 'ok'
      let keyName: string | undefined
      if (tokenId > 0 && Array.isArray(keys)) {
        const found = keys.find((k) => k.id === tokenId)
        const now = Math.floor(Date.now() / 1000)
        if (
          !found ||
          found.status !== API_KEY_STATUS.ENABLED ||
          (found.expired_time !== -1 && found.expired_time <= now)
        ) {
          keyStatus = 'invalid'
        } else {
          keyName = found.name
        }
      }

      let latestError: DoctorReport['latestError'] = null
      let checkedLogs = false
      if (logsRes.status === 'fulfilled' && logsRes.value?.success) {
        checkedLogs = true
        const items = logsRes.value.data?.items ?? []
        for (const item of items) {
          if (!('type' in item) || !('other' in item)) continue
          const usageLog = item as UsageLog
          const other = parseLogOther(usageLog.other)
          if (isErrorUsageLog(usageLog, other)) {
            latestError = { log: usageLog, other }
            break
          }
        }
      }

      return {
        modelsOk,
        modelCount: models.length,
        latencyMs,
        keyStatus,
        keyName,
        latestError,
        checkedLogs,
      }
    },
    onSuccess: (data) => {
      setReport(data)
      setExpanded(true)
    },
  })

  const selectedChip = chips.find((c) => c.id === activeChip) ?? null

  return (
    <Card className='gap-0 overflow-hidden py-0'>
      <div className='flex flex-wrap items-center justify-between gap-2 px-4 py-2'>
        <button
          type='button'
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className='text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-xs font-medium transition-colors'
        >
          <Stethoscope
            className='text-primary size-3.5 shrink-0'
            aria-hidden='true'
          />
          <span>{t('Troubleshooting & quick doctor')}</span>
          <ChevronDown
            className={cn(
              'size-3.5 shrink-0 transition-transform',
              expanded && 'rotate-180'
            )}
            aria-hidden='true'
          />
        </button>

        <Button
          type='button'
          variant='ghost'
          size='sm'
          onClick={() => doctorMutation.mutate()}
          disabled={doctorMutation.isPending}
          className='h-7 shrink-0 gap-1.5 px-2.5 text-xs'
        >
          {doctorMutation.isPending ? (
            <Loader2 className='size-3.5 animate-spin' aria-hidden='true' />
          ) : (
            <Activity className='size-3.5' aria-hidden='true' />
          )}
          {t('1s Quick Check')}
        </Button>
      </div>

      {expanded && (
        <div className='border-border flex flex-wrap items-center gap-1.5 border-t px-4 py-2.5'>
          <span className='text-muted-foreground mr-1 text-[11px]'>
            {t('Common errors:')}
          </span>
          {chips.map((chip) => {
            const selected = activeChip === chip.id
            return (
              <button
                key={chip.id}
                type='button'
                aria-pressed={selected}
                onClick={() =>
                  setActiveChip((prev) => (prev === chip.id ? null : chip.id))
                }
                className={cn(
                  'rounded-md border px-2 py-0.5 text-[11px] transition-colors',
                  selected
                    ? 'border-primary/50 bg-primary/10 text-foreground font-medium'
                    : 'border-border bg-muted/35 text-muted-foreground hover:text-foreground'
                )}
              >
                {chip.label}
              </button>
            )
          })}
        </div>
      )}

      {expanded && selectedChip && (
        <div className='border-border bg-muted/25 flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-xs'>
          <div className='min-w-0 space-y-0.5'>
            <p className='text-foreground font-medium'>{selectedChip.cause}</p>
            <p className='text-muted-foreground'>{selectedChip.fix}</p>
          </div>
          <div className='flex shrink-0 items-center gap-2'>
            {selectedChip.copyValue && (
              <CopyButton
                value={selectedChip.copyValue}
                variant='outline'
                size='sm'
                className='h-7 gap-1 px-2 text-xs'
              >
                {selectedChip.copyLabel}
              </CopyButton>
            )}
            {selectedChip.actionHref && (
              <a
                href={selectedChip.actionHref}
                className={cn(
                  buttonVariants({ variant: 'outline', size: 'sm' }),
                  'h-7 px-2.5 text-xs'
                )}
              >
                {selectedChip.actionLabel}
              </a>
            )}
          </div>
        </div>
      )}

      {report && (
        <div
          data-testid='quick-doctor-report'
          className='border-border space-y-2.5 border-t px-4 py-3 text-xs'
        >
          <div className='flex flex-wrap items-center gap-2'>
            <Badge
              variant='outline'
              className={cn(
                'h-6 gap-1 font-normal',
                report.modelsOk
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                  : 'border-destructive/40 bg-destructive/10 text-destructive'
              )}
            >
              {report.modelsOk ? (
                <CheckCircle2 className='size-3' aria-hidden='true' />
              ) : (
                <XCircle className='size-3' aria-hidden='true' />
              )}
              {report.modelsOk
                ? t('Gateway OK · {{count}} models · {{ms}}ms', {
                    count: report.modelCount,
                    ms: report.latencyMs,
                  })
                : t('Gateway unreachable')}
            </Badge>

            <Badge
              variant='outline'
              className={cn(
                'h-6 gap-1 font-normal',
                report.keyStatus === 'invalid'
                  ? 'border-destructive/40 bg-destructive/10 text-destructive'
                  : 'border-border bg-muted/40 text-foreground'
              )}
            >
              {report.keyStatus === 'auto' &&
                t('Key: Auto-managed per client')}
              {report.keyStatus === 'ok' &&
                t('Key OK: {{name}}', { name: report.keyName || `#${tokenId}` })}
              {report.keyStatus === 'invalid' &&
                t('Selected key disabled or expired')}
            </Badge>

            {report.checkedLogs && !report.latestError && (
              <Badge
                variant='outline'
                className='h-6 gap-1 border-emerald-500/35 bg-emerald-500/10 font-normal text-emerald-700 dark:text-emerald-400'
              >
                <CheckCircle2 className='size-3' aria-hidden='true' />
                {t('No recent request errors')}
              </Badge>
            )}

            {report.latestError && (
              <Badge
                variant='outline'
                className='h-6 gap-1 border-amber-500/40 bg-amber-500/10 font-normal text-amber-700 dark:text-amber-300'
              >
                <AlertTriangle className='size-3' aria-hidden='true' />
                {t('Latest error detected')}
              </Badge>
            )}
          </div>

          {report.latestError && (
            <LogErrorDiagnosticCard
              log={report.latestError.log}
              other={report.latestError.other}
            />
          )}
        </div>
      )}
    </Card>
  )
}

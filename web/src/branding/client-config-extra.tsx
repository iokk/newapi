/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, KeyRound } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import type { SystemStatus } from '@/features/auth/types'
import { ClientBrandIcon } from '@/features/client-config/components/client-brand-icon'
import type { ApiInfoItem } from '@/features/dashboard/types'
import type { ApiKey } from '@/features/keys/types'
import { getUserModels } from '@/lib/api'
import { readCachedStatus, STATUS_QUERY_KEY } from '@/lib/status-query'
import { cn } from '@/lib/utils'

import { normalizeOverviewBaseUrl } from './overview-helpers'

type ExtraClientTarget = 'cursor' | 'cherry-studio'

const FLAGSHIP_MODELS: readonly string[] = [
  'deepseek-v4.1-flash',
  'glm-5.3-flash',
  'claude-opus-5-5',
  'gpt-5.4',
]

const PLACEHOLDER_API_KEY = 'sk-your-api-key'

function pickRecommendedModels(available?: string[] | null): string[] {
  if (!Array.isArray(available) || available.length === 0) {
    return [...FLAGSHIP_MODELS]
  }
  const availableSet = new Set(available)
  const picked: string[] = []
  for (const model of FLAGSHIP_MODELS) {
    if (availableSet.has(model)) {
      picked.push(model)
    }
  }
  for (const model of available) {
    if (picked.length >= 4) break
    if (!picked.includes(model)) {
      picked.push(model)
    }
  }
  return picked.length > 0 ? picked : [...FLAGSHIP_MODELS]
}

function resolveOpenAiBaseUrl(status?: SystemStatus | null): string {
  const apiInfo =
    status?.api_info_enabled !== false && Array.isArray(status?.api_info)
      ? (status.api_info as ApiInfoItem[])
      : []
  const primaryApiUrl = apiInfo.find((item) => item?.url?.trim())?.url?.trim()
  const serverAddress =
    typeof status?.server_address === 'string'
      ? status.server_address.trim()
      : ''
  const baseUrl = normalizeOverviewBaseUrl(primaryApiUrl || serverAddress)
  return `${baseUrl}/v1`
}

export function BrandClientConfigExtra({
  tokenId,
  client,
}: {
  tokenId: number
  client?: ExtraClientTarget
}) {
  const { t } = useTranslation()
  const [internalClient, setInternalClient] =
    useState<ExtraClientTarget>('cursor')
  const activeClient = client ?? internalClient
  const isIntegratedTab = client !== undefined

  // Subscribe to cached status & client API keys without issuing duplicate requests
  const statusQuery = useQuery<SystemStatus | null>({
    queryKey: STATUS_QUERY_KEY,
    queryFn: () => null,
    enabled: false,
    placeholderData: () => (readCachedStatus() as SystemStatus | null) ?? null,
  })
  const keysQuery = useQuery<ApiKey[]>({
    queryKey: ['client-link', 'api-keys'],
    queryFn: () => [],
    enabled: false,
  })
  const modelsQuery = useQuery<string[]>({
    queryKey: ['user-models'],
    queryFn: async () => {
      try {
        const res = await getUserModels()
        return Array.isArray(res?.data) ? res.data : []
      } catch {
        return []
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  })

  const openAiBaseUrl = useMemo(
    () => resolveOpenAiBaseUrl(statusQuery.data),
    [statusQuery.data]
  )

  const selectedKey = useMemo(() => {
    if (tokenId <= 0) return undefined
    return keysQuery.data?.find((item) => item.id === tokenId)
  }, [keysQuery.data, tokenId])

  const displayKey = selectedKey?.key || PLACEHOLDER_API_KEY
  const recommendedModels = useMemo(
    () => pickRecommendedModels(modelsQuery.data),
    [modelsQuery.data]
  )

  const clientTabs: { id: ExtraClientTarget; label: string }[] = [
    { id: 'cursor', label: 'Cursor' },
    { id: 'cherry-studio', label: t('Cherry Studio / Universal') },
  ]

  let heading = t('Cursor & Cherry Studio (OpenAI Compatible)')
  let subtitle = t(
    '3-step manual setup for Cursor, Cherry Studio, and any OpenAI-compatible client.'
  )
  if (isIntegratedTab) {
    if (activeClient === 'cursor') {
      heading = t('Connect Cursor in 3 steps')
      subtitle = t(
        'Fill in the OpenAI-compatible Base URL, your API key, and model IDs in Cursor Settings.'
      )
    } else {
      heading = t('Connect Cherry Studio & OpenAI-compatible clients')
      subtitle = t(
        'Works with Cherry Studio, Chatbox, Open WebUI, and any client that supports the OpenAI /v1 protocol.'
      )
    }
  }

  let keyDetailNode = (
    <code className='text-muted-foreground block truncate pl-7 font-mono text-xs select-all'>
      {displayKey}
    </code>
  )
  if (selectedKey) {
    keyDetailNode = (
      <code className='text-foreground block truncate pl-7 font-mono text-xs select-all'>
        {selectedKey.key}
      </code>
    )
  } else if (isIntegratedTab) {
    keyDetailNode = (
      <p className='text-muted-foreground pl-7 text-xs'>
        {t(
          'Pick an existing key in the API Key selector above, or create one first.'
        )}
      </p>
    )
  }

  return (
    <section
      aria-label={t('OpenAI-Compatible Clients')}
      className={cn(
        'border-border bg-card relative overflow-hidden rounded-lg border',
        !isIntegratedTab && 'mt-6'
      )}
    >
      {/* Subtle 2px precision hairline top edge matching console HUD cards */}
      <div
        aria-hidden='true'
        className='from-primary via-sky-500/70 to-transparent h-[2px] w-full bg-gradient-to-r'
      />

      <div className='border-border flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5'>
        <div className='space-y-0.5'>
          <div className='flex flex-wrap items-center gap-2'>
            <ClientBrandIcon client={activeClient} size={18} />
            <h2 className='text-sm font-semibold tracking-tight'>{heading}</h2>
            <Badge
              variant='secondary'
              className='h-5 px-1.5 font-normal text-[11px]'
            >
              {t('OpenAI / Universal')}
            </Badge>
          </div>
          <p className='text-muted-foreground text-xs'>{subtitle}</p>
        </div>

        {!isIntegratedTab && (
          <div
            role='group'
            aria-label={t('OpenAI-Compatible Clients')}
            className='bg-muted inline-flex rounded-lg p-0.5'
          >
            {clientTabs.map((tab) => {
              const isActive = activeClient === tab.id
              return (
                <Button
                  key={tab.id}
                  type='button'
                  size='sm'
                  variant={isActive ? 'default' : 'ghost'}
                  aria-pressed={isActive}
                  onClick={() => setInternalClient(tab.id)}
                  className='h-7 px-3 text-xs'
                >
                  {tab.label}
                </Button>
              )
            })}
          </div>
        )}
      </div>

      <div className='divide-border divide-y'>
        {/* Step 1: Base URL */}
        <div className='flex flex-wrap items-center justify-between gap-3 px-4 py-3.5'>
          <div className='min-w-0 space-y-1'>
            <div className='flex items-center gap-2'>
              <Badge
                variant='secondary'
                className='size-5 justify-center px-0 font-mono text-[11px]'
              >
                1
              </Badge>
              <span className='text-xs font-medium'>
                {t('Base URL (OpenAI Compatible)')}
              </span>
            </div>
            <code className='text-foreground block truncate pl-7 font-mono text-xs select-all'>
              {openAiBaseUrl}
            </code>
          </div>
          <CopyButton
            value={openAiBaseUrl}
            variant='outline'
            size='sm'
            tooltip={t('Copy OpenAI Base URL')}
            aria-label={`${t('Copy OpenAI Base URL')}: ${openAiBaseUrl}`}
          />
        </div>

        {/* Step 2: API Key */}
        <div className='flex flex-wrap items-center justify-between gap-3 px-4 py-3.5'>
          <div className='min-w-0 space-y-1'>
            <div className='flex flex-wrap items-center gap-2'>
              <Badge
                variant='secondary'
                className='size-5 justify-center px-0 font-mono text-[11px]'
              >
                2
              </Badge>
              <span className='text-xs font-medium'>{t('API Key')}</span>
              {selectedKey && (
                <Badge variant='outline' className='h-5 text-[10px]'>
                  {selectedKey.name}
                </Badge>
              )}
            </div>
            {keyDetailNode}
          </div>
          <div className='flex items-center gap-2'>
            {(selectedKey || !isIntegratedTab) && (
              <CopyButton
                value={displayKey}
                variant='outline'
                size='sm'
                tooltip={t('Copy API Key')}
                aria-label={`${t('Copy API Key')}: ${displayKey}`}
              />
            )}
            {!selectedKey && (
              <a
                href='/keys'
                className={cn(
                  buttonVariants({
                    variant: isIntegratedTab ? 'outline' : 'ghost',
                    size: 'sm',
                  }),
                  'h-8 gap-1 text-xs'
                )}
              >
                <KeyRound className='size-3.5' aria-hidden='true' />
                {t('Manage API Keys')}
                <ArrowUpRight
                  className='size-3 opacity-70'
                  aria-hidden='true'
                />
              </a>
            )}
          </div>
        </div>

        {/* Step 3: Recommended Models + Setup Instructions */}
        <div className='space-y-3 px-4 py-3.5'>
          <div className='flex items-center gap-2'>
            <Badge
              variant='secondary'
              className='size-5 justify-center px-0 font-mono text-[11px]'
            >
              3
            </Badge>
            <span className='text-xs font-medium'>
              {t('Recommended Model IDs')}
            </span>
          </div>

          <div className='flex flex-wrap gap-1.5 pl-7'>
            {recommendedModels.map((model) => (
              <CopyButton
                key={model}
                value={model}
                variant='outline'
                size='sm'
                className='h-7 gap-1.5 font-mono text-xs'
                tooltip={t('Copy model ID')}
                aria-label={`${t('Copy model ID')}: ${model}`}
              >
                {model}
              </CopyButton>
            ))}
          </div>

          <div className='text-muted-foreground space-y-1 pl-7 text-xs leading-relaxed'>
            {activeClient === 'cursor' ? (
              <>
                <p>
                  {t(
                    'Cursor: Settings → Models → Override OpenAI Base URL, then paste the Base URL above.'
                  )}
                </p>
                <p>
                  {t(
                    'Paste your API Key into OpenAI API Key, click Verify, and add any model ID above.'
                  )}
                </p>
              </>
            ) : (
              <>
                <p>
                  {t(
                    'Cherry Studio: Settings → Model Services → Add OpenAI-compatible provider.'
                  )}
                </p>
                <p>
                  {t(
                    'Paste the Base URL and API Key above, then add any model ID above to start chatting.'
                  )}
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

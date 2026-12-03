/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Copy, Cpu, KeyRound, Plug } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import {
  CommandGroup,
  CommandItem,
  CommandSeparator,
} from '@/components/ui/command'
import type { SystemStatus } from '@/features/auth/types'
import type { ApiInfoItem } from '@/features/dashboard/types'
import { getUserModels } from '@/lib/api'
import { copyToClipboard } from '@/lib/copy-to-clipboard'
import { readCachedStatus, STATUS_QUERY_KEY } from '@/lib/status-query'

import { normalizeOverviewBaseUrl } from './overview-helpers'

const MAX_COMMAND_MODELS = 20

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
  return `${normalizeOverviewBaseUrl(primaryApiUrl || serverAddress)}/v1`
}

interface BrandCommandMenuExtensionsProps {
  open: boolean
  runCommand: (command: () => unknown) => void
}

export function BrandCommandMenuExtensions({
  open,
  runCommand,
}: BrandCommandMenuExtensionsProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()

  const statusQuery = useQuery<SystemStatus | null>({
    queryKey: STATUS_QUERY_KEY,
    queryFn: () => null,
    enabled: false,
    placeholderData: () => (readCachedStatus() as SystemStatus | null) ?? null,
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
    enabled: open,
    retry: false,
  })

  const openAiBaseUrl = useMemo(
    () => resolveOpenAiBaseUrl(statusQuery.data),
    [statusQuery.data]
  )

  const models = useMemo(
    () => (modelsQuery.data ?? []).slice(0, MAX_COMMAND_MODELS),
    [modelsQuery.data]
  )

  return (
    <>
      <CommandSeparator />
      <CommandGroup heading={t('Quick Actions')}>
        <CommandItem
          value={t('Copy OpenAI Base URL (/v1)')}
          onSelect={() => {
            runCommand(() => {
              void copyToClipboard(openAiBaseUrl).then((ok) => {
                if (ok) {
                  toast.success(`${t('Copied Base URL')}: ${openAiBaseUrl}`)
                }
              })
            })
          }}
        >
          <Copy />
          <span>{t('Copy OpenAI Base URL (/v1)')}</span>
        </CommandItem>
        <CommandItem
          value={t('Create API Key')}
          onSelect={() => {
            runCommand(() => navigate({ to: '/keys' }))
          }}
        >
          <KeyRound />
          <span>{t('Create API Key')}</span>
        </CommandItem>
        <CommandItem
          value={t('1-Click Client Setup')}
          onSelect={() => {
            runCommand(() => navigate({ to: '/client-config' }))
          }}
        >
          <Plug />
          <span>{t('1-Click Client Setup')}</span>
        </CommandItem>
      </CommandGroup>

      {models.length > 0 && (
        <>
          <CommandSeparator />
          <CommandGroup heading={t('Available Models')}>
            {models.map((modelId) => (
              <CommandItem
                key={modelId}
                value={modelId}
                onSelect={() => {
                  runCommand(() => {
                    void copyToClipboard(modelId).then((ok) => {
                      if (ok) {
                        toast.success(`${t('Copied model ID')}: ${modelId}`)
                      }
                    })
                  })
                }}
              >
                <Cpu />
                <span className='font-mono text-xs'>{modelId}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        </>
      )}
    </>
  )
}

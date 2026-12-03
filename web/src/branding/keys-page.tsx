/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/
import { Link } from '@tanstack/react-router'
import { ArrowUpRight, Plug } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { SectionPageLayout } from '@/components/layout'
import { buttonVariants } from '@/components/ui/button'
import { useApiInfo } from '@/features/dashboard/hooks/use-status-data'
import { ApiKeysDialogs } from '@/features/keys/components/api-keys-dialogs'
import { ApiKeysPrimaryButtons } from '@/features/keys/components/api-keys-primary-buttons'
import { ApiKeysProvider } from '@/features/keys/components/api-keys-provider'
import { ApiKeysTable } from '@/features/keys/components/api-keys-table'
import { useStatus } from '@/hooks/use-status'
import { cn } from '@/lib/utils'

import { normalizeOverviewBaseUrl } from './overview-helpers'

export function BrandKeysPage() {
  const { t } = useTranslation()
  const { status } = useStatus()
  const { items } = useApiInfo()

  const primaryApiUrl = items.find((item) => item.url?.trim())?.url?.trim()
  const serverAddress =
    typeof status?.server_address === 'string'
      ? status.server_address.trim()
      : ''
  const baseUrl = normalizeOverviewBaseUrl(primaryApiUrl || serverAddress)
  const openAiBaseUrl = `${baseUrl}/v1`

  return (
    <ApiKeysProvider>
      <SectionPageLayout fixedContent>
        <SectionPageLayout.Title>{t('API Keys')}</SectionPageLayout.Title>
        <SectionPageLayout.Actions>
          <ApiKeysPrimaryButtons />
        </SectionPageLayout.Actions>
        <SectionPageLayout.Content>
          <div className='flex h-full min-h-0 flex-col gap-3'>
            <div className='border-border/70 bg-card/50 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5'>
              <div className='flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1'>
                <span className='text-muted-foreground inline-flex items-center gap-1.5 text-xs font-medium'>
                  <span
                    className='h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500'
                    aria-hidden='true'
                  />
                  {t('API Endpoint')}
                </span>
                <span className='bg-muted text-muted-foreground rounded px-1.5 py-0.5 text-[10px] font-medium'>
                  {t('OpenAI / Universal')}
                </span>
                <code className='text-foreground max-w-full truncate font-mono text-xs select-all'>
                  {openAiBaseUrl}
                </code>
                <CopyButton
                  value={openAiBaseUrl}
                  size='sm'
                  tooltip={t('Copy API URL')}
                  aria-label={`${t('Copy API URL')}: ${openAiBaseUrl}`}
                />
                <span className='text-muted-foreground hidden text-xs md:inline'>
                  ·{' '}
                  {t(
                    'Manage API keys and connect directly to Cursor, Claude Code, or Cherry Studio.'
                  )}
                </span>
              </div>
              <Link
                to='/client-config'
                className={cn(
                  buttonVariants({ variant: 'outline', size: 'sm' }),
                  'shrink-0'
                )}
              >
                <Plug className='size-3.5' aria-hidden='true' />
                {t('Client Setup')}
                <ArrowUpRight className='size-3.5' aria-hidden='true' />
              </Link>
            </div>
            <div className='min-h-0 flex-1'>
              <ApiKeysTable />
            </div>
          </div>
        </SectionPageLayout.Content>
      </SectionPageLayout>

      <ApiKeysDialogs />
    </ApiKeysProvider>
  )
}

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
import { BookOpen, ExternalLink, KeyRound, Plug } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { resolveBrandApiBaseUrl } from '@/branding/api-base' // CUSTOM(brand)
import { QUICK_CONNECT_URL } from '@/branding/brand-links' // CUSTOM(brand)
import { BrandClientConfigExtra } from '@/branding/client-config-extra' // CUSTOM(brand)
import { CopyButton } from '@/components/copy-button' // CUSTOM(brand)
import { EmptyState } from '@/components/empty-state'
import { SectionPageLayout } from '@/components/layout'
import { Badge } from '@/components/ui/badge' // CUSTOM(brand)
import { buttonVariants } from '@/components/ui/button' // CUSTOM(brand)
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useStatus } from '@/hooks/use-status' // CUSTOM(brand)
import { cn } from '@/lib/utils' // CUSTOM(brand)

import { getClientLinkOptions, type ClientTarget } from './api'
import { ApiKeySelector } from './components/api-key-selector'
import {
  ClientBrandIcon,
  type UnifiedClientId,
} from './components/client-brand-icon'
import { TargetPanel } from './components/target-panel'
import { CLIENT_PRODUCTS } from './lib/prompt'

// CUSTOM(brand): unify all auto & OpenAI-compatible clients into one top-level workbench ordered by developer frequency
type UnifiedClientTab = UnifiedClientId

const AUTO_TARGETS: ClientTarget[] = ['workbuddy', 'claude', 'codex', 'dsh']
const UNIFIED_TABS: UnifiedClientTab[] = [
  'workbuddy',
  'claude',
  'cursor',
  'codex',
  'cherry-studio',
  'dsh',
]

function isAutoTarget(tab: UnifiedClientTab): tab is ClientTarget {
  return (
    tab === 'claude' ||
    tab === 'codex' ||
    tab === 'workbuddy' ||
    tab === 'dsh'
  )
}

export function ClientConfig() {
  const { t } = useTranslation()
  const { status } = useStatus()
  const [tokenId, setTokenId] = useState(0)
  const options = useQuery({
    queryKey: ['client-link', 'options'],
    queryFn: getClientLinkOptions,
  })
  const ready = useMemo(
    () => ({
      workbuddy: options.data?.workbuddy_ready === true,
      dsh: options.data?.dsh_ready === true,
      claude: options.data?.claude_ready === true,
      codex: options.data?.codex_ready === true,
    }),
    [options.data]
  )
  const autoUnavailable =
    options.data != null && AUTO_TARGETS.every((target) => !ready[target])

  // CUSTOM(brand): default to first ready auto client (preferring WorkBuddy), falling back to Cursor when auto setup is off
  const preferredDefaultTab: UnifiedClientTab = useMemo(() => {
    const firstReady = AUTO_TARGETS.find((target) => ready[target])
    if (firstReady) return firstReady
    return autoUnavailable ? 'cursor' : 'workbuddy'
  }, [autoUnavailable, ready])

  const [activeTab, setActiveTab] =
    useState<UnifiedClientTab>(preferredDefaultTab)
  const [hasUserSelectedTab, setHasUserSelectedTab] = useState(false)

  useEffect(() => {
    if (!hasUserSelectedTab) {
      setActiveTab(preferredDefaultTab)
    }
  }, [hasUserSelectedTab, preferredDefaultTab])

  const apiBase = useMemo(
    () => options.data?.api_base || resolveBrandApiBaseUrl(status),
    [options.data?.api_base, status]
  )
  const isAnthropicEndpoint = activeTab === 'claude'
  const activeEndpointUrl = isAnthropicEndpoint ? apiBase : `${apiBase}/v1`
  const activeProtocolLabel = useMemo(() => {
    if (isAutoTarget(activeTab)) {
      const caps = options.data?.protocols?.[activeTab]?.capabilities
      if (caps && caps.length > 0) {
        if (caps.length >= 3) return t('Multi-Protocol Native')
        if (caps.includes('anthropic-messages')) return t('Anthropic Native')
        if (caps.includes('openai-responses') && caps.includes('openai-chat')) {
          return t('Responses + Chat (Auto)')
        }
        if (caps.includes('openai-responses')) return t('OpenAI Responses')
      }
    }
    return isAnthropicEndpoint
      ? t('Anthropic Native')
      : t('OpenAI / Universal')
  }, [activeTab, isAnthropicEndpoint, options.data?.protocols, t])

  const getTabLabel = (tab: UnifiedClientTab): string => {
    if (tab === 'cursor') return 'Cursor'
    if (tab === 'cherry-studio') return t('Cherry Studio / Universal')
    return CLIENT_PRODUCTS[tab]
  }

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t('Client Setup')}</SectionPageLayout.Title>
      {/* CUSTOM(brand): quiet top-right utility links replacing the heavy bottom guide banner */}
      <SectionPageLayout.Actions>
        <a
          href='/keys'
          className={cn(
            buttonVariants({ variant: 'ghost', size: 'sm' }),
            'h-8 gap-1.5 text-xs'
          )}
        >
          <KeyRound className='size-3.5' aria-hidden='true' />
          {t('Manage API Keys')}
        </a>
        <a
          href={QUICK_CONNECT_URL}
          target='_blank'
          rel='noopener noreferrer'
          className={cn(
            buttonVariants({ variant: 'outline', size: 'sm' }),
            'h-8 gap-1.5 text-xs'
          )}
        >
          <BookOpen className='size-3.5' aria-hidden='true' />
          {t('Full Quick Connect Guide')}
          <ExternalLink className='size-3 opacity-70' aria-hidden='true' />
        </a>
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <div className='mx-auto w-full max-w-5xl space-y-4'>
          {/* CUSTOM(brand): unified single-bar client workbench with persistent credential & endpoint HUD */}
          <Tabs
            value={activeTab}
            onValueChange={(value) => {
              setHasUserSelectedTab(true)
              setActiveTab(value as UnifiedClientTab)
            }}
            className='gap-4'
          >
            <div className='border-border bg-card rounded-lg border'>
              <div className='border-border border-b px-3 py-2.5 sm:px-4'>
                <TabsList className='h-auto flex-wrap gap-1'>
                  {UNIFIED_TABS.map((tab) => (
                    <TabsTrigger
                      key={tab}
                      value={tab}
                      disabled={isAutoTarget(tab) ? !ready[tab] : false}
                      className='group/tab gap-1.5 px-3 py-1.5 text-xs sm:text-sm data-[active]:ring-1 data-[active]:ring-primary/35'
                    >
                      <ClientBrandIcon
                        client={tab}
                        size={16}
                        active={activeTab === tab}
                      />
                      <span>{getTabLabel(tab)}</span>
                    </TabsTrigger>
                  ))}
                </TabsList>
              </div>

              <div className='flex flex-col gap-3 px-3 py-3 sm:px-4 lg:flex-row lg:items-end lg:gap-4'>
                <ApiKeySelector
                  value={tokenId}
                  onValueChange={setTokenId}
                  compact
                />

                <div className='border-border flex flex-col gap-1.5 border-t pt-3 lg:w-[360px] lg:shrink-0 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-4'>
                  <div className='flex items-center justify-between gap-2'>
                    <span className='text-muted-foreground text-xs font-medium'>
                      {t('API Endpoint')}
                    </span>
                    <Badge
                      variant='secondary'
                      className='h-5 px-1.5 font-normal text-[11px]'
                    >
                      {activeProtocolLabel}
                    </Badge>
                  </div>
                  <div className='border-input bg-muted/35 flex h-9 items-center justify-between gap-2 rounded-md border px-2.5'>
                    <code className='text-foreground min-w-0 truncate font-mono text-xs select-all'>
                      {activeEndpointUrl}
                    </code>
                    <CopyButton
                      value={activeEndpointUrl}
                      variant='ghost'
                      size='sm'
                      className='h-7 shrink-0 px-2'
                      tooltip={
                        isAnthropicEndpoint
                          ? t('Copy Anthropic Base URL')
                          : t('Copy OpenAI Base URL')
                      }
                      aria-label={`${
                        isAnthropicEndpoint
                          ? t('Copy Anthropic Base URL')
                          : t('Copy OpenAI Base URL')
                      }: ${activeEndpointUrl}`}
                    />
                  </div>
                </div>
              </div>
            </div>

            {AUTO_TARGETS.map((target) => (
              <TabsContent key={target} value={target}>
                {autoUnavailable ? (
                  <EmptyState
                    icon={Plug}
                    title={t('Client setup is not available')}
                    description={t(
                      'Ask the administrator to enable it and configure the models.'
                    )}
                  />
                ) : (
                  <TargetPanel
                    key={`${target}-${tokenId}`}
                    target={target}
                    tokenId={tokenId}
                    shareEnabled={options.data?.share_enabled === true}
                    protocolSummary={options.data?.protocols?.[target]}
                  />
                )}
              </TabsContent>
            ))}

            <TabsContent value='cursor'>
              <BrandClientConfigExtra tokenId={tokenId} client='cursor' />
            </TabsContent>

            <TabsContent value='cherry-studio'>
              <BrandClientConfigExtra
                tokenId={tokenId}
                client='cherry-studio'
              />
            </TabsContent>
          </Tabs>
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}

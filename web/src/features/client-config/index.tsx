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
import { Button, buttonVariants } from '@/components/ui/button' // CUSTOM(brand)
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { ApiKey } from '@/features/keys/types' // CUSTOM(brand)
import { useStatus } from '@/hooks/use-status' // CUSTOM(brand)
import { cn } from '@/lib/utils' // CUSTOM(brand)

import { getClientLinkOptions, type ClientTarget } from './api'
import { ApiKeySelector } from './components/api-key-selector'
import {
  ClientBrandIcon,
  type UnifiedClientId,
} from './components/client-brand-icon'
import { QuickDoctorBar } from './components/quick-doctor-bar'
import { TargetPanel } from './components/target-panel'
import { CLIENT_PRODUCTS } from './lib/prompt'

// CUSTOM(brand): unify all auto & OpenAI-compatible clients into one top-level workbench ordered by developer frequency
type UnifiedClientTab = UnifiedClientId

const LAST_TAB_STORAGE_KEY = 'bozzii.client_config.tab'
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

function isUnifiedTab(value: unknown): value is UnifiedClientTab {
  return typeof value === 'string' && UNIFIED_TABS.includes(value as UnifiedClientTab)
}

function readInitialRequestedTab(): UnifiedClientTab | null {
  if (typeof window === 'undefined') return null
  try {
    const param = new URLSearchParams(window.location.search).get('t')
    if (isUnifiedTab(param)) return param
    const saved = window.localStorage?.getItem(LAST_TAB_STORAGE_KEY)
    if (isUnifiedTab(saved)) return saved
  } catch {
    // Ignore storage/location access issues in sandboxed contexts
  }
  return null
}

export function ClientConfig() {
  const { t } = useTranslation()
  const { status } = useStatus()
  const [tokenId, setTokenId] = useState(0)
  const [showKeySelector, setShowKeySelector] = useState(false)
  const options = useQuery({
    queryKey: ['client-link', 'options'],
    queryFn: getClientLinkOptions,
  })
  const cachedKeysQuery = useQuery<ApiKey[]>({
    queryKey: ['client-link', 'api-keys'],
    queryFn: () => [],
    enabled: false,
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

  const initialRequestedTab = useMemo(() => readInitialRequestedTab(), [])
  const [activeTab, setActiveTab] = useState<UnifiedClientTab>(
    () => initialRequestedTab ?? preferredDefaultTab
  )
  const [hasUserSelectedTab, setHasUserSelectedTab] = useState(
    () => initialRequestedTab !== null
  )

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

  const getTabScenario = (tab: UnifiedClientTab): string => {
    switch (tab) {
      case 'workbuddy':
        return t('Daily AI assistant')
      case 'claude':
        return t('Terminal AI coding')
      case 'cursor':
        return t('AI code editor')
      case 'codex':
        return t('OpenAI coding CLI')
      case 'cherry-studio':
        return t('Desktop chat & universal')
      case 'dsh':
        return t('DeepSeek reasoning CLI')
    }
  }

  const selectedKeyName = useMemo(() => {
    if (tokenId <= 0) return null
    const found = cachedKeysQuery.data?.find((k) => k.id === tokenId)
    return found ? `${found.name} · ${found.key}` : `#${tokenId}`
  }, [cachedKeysQuery.data, tokenId])

  const activeIsAuto = isAutoTarget(activeTab)

  return (
    <SectionPageLayout stackActionsOnMobile>
      <SectionPageLayout.Title>{t('Client Setup')}</SectionPageLayout.Title>
      {/* CUSTOM(brand): single concise docs link; API Keys is already directly above in the left sidebar */}
      <SectionPageLayout.Actions>
        <a
          href={QUICK_CONNECT_URL}
          target='_blank'
          rel='noopener noreferrer'
          className={cn(
            buttonVariants({ variant: 'outline', size: 'sm' }),
            'h-8 gap-1.5 px-2.5 text-xs'
          )}
        >
          <BookOpen className='size-3.5' aria-hidden='true' />
          {t('Quick Connect')}
          <ExternalLink className='size-3 opacity-70' aria-hidden='true' />
        </a>
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <div className='mx-auto w-full max-w-4xl space-y-3'>
          {/* CUSTOM(brand): unified client selector with adaptive credential strip (minimal for auto-setup, full for manual clients) */}
          <Tabs
            value={activeTab}
            onValueChange={(value) => {
              const next = value as UnifiedClientTab
              setHasUserSelectedTab(true)
              setActiveTab(next)
              try {
                window.localStorage?.setItem(LAST_TAB_STORAGE_KEY, next)
                const nextUrl = new URL(window.location.href)
                nextUrl.searchParams.set('t', next)
                window.history.replaceState(
                  window.history.state,
                  '',
                  nextUrl.toString()
                )
              } catch {
                // Ignore storage/history errors
              }
            }}
            className='gap-3'
          >
            <div className='border-border bg-card rounded-lg border'>
              <div className='border-border border-b px-3 py-2 sm:px-4'>
                <TabsList className='w-full max-w-full flex-wrap justify-start gap-1 group-data-horizontal/tabs:h-auto sm:w-fit'>
                  {UNIFIED_TABS.map((tab) => (
                    <TabsTrigger
                      key={tab}
                      value={tab}
                      title={getTabScenario(tab)}
                      disabled={isAutoTarget(tab) ? !ready[tab] : false}
                      className='group/tab h-auto flex-initial gap-1.5 px-3 py-1.5 text-xs sm:text-sm data-[active]:ring-1 data-[active]:ring-primary/35'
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

              {activeIsAuto ? (
                <div className='px-3 py-2 sm:px-4'>
                  <div className='flex flex-wrap items-center justify-between gap-2 text-xs'>
                    <div className='text-muted-foreground flex min-w-0 items-center gap-2'>
                      <KeyRound
                        className='size-3.5 shrink-0 opacity-80'
                        aria-hidden='true'
                      />
                      <span className='truncate'>
                        {selectedKeyName
                          ? t('Using key: {{name}}', { name: selectedKeyName })
                          : t('Auto-using a dedicated API key')}
                      </span>
                    </div>
                    <Button
                      type='button'
                      variant='ghost'
                      size='sm'
                      aria-expanded={showKeySelector}
                      onClick={() => setShowKeySelector((prev) => !prev)}
                      className='text-muted-foreground hover:text-foreground h-7 px-2 text-xs'
                    >
                      {showKeySelector ? t('Done') : t('Change key')}
                    </Button>
                  </div>
                  {showKeySelector && (
                    <div className='border-border mt-2 border-t pt-2.5'>
                      <ApiKeySelector
                        value={tokenId}
                        onValueChange={setTokenId}
                        compact
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className='flex flex-col gap-3 px-3 py-2.5 sm:px-4 lg:flex-row lg:items-end lg:gap-4'>
                  <ApiKeySelector
                    value={tokenId}
                    onValueChange={setTokenId}
                    compact
                  />

                  <div className='border-border flex flex-col gap-1 border-t pt-2.5 lg:w-[340px] lg:shrink-0 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-4'>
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
              )}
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
                    scenarioLabel={getTabScenario(target)}
                    endpointUrl={activeEndpointUrl}
                    protocolLabel={activeProtocolLabel}
                  />
                )}
              </TabsContent>
            ))}

            <TabsContent value='cursor'>
              <BrandClientConfigExtra
                tokenId={tokenId}
                onTokenIdChange={setTokenId}
                client='cursor'
              />
            </TabsContent>

            <TabsContent value='cherry-studio'>
              <BrandClientConfigExtra
                tokenId={tokenId}
                onTokenIdChange={setTokenId}
                client='cherry-studio'
              />
            </TabsContent>
          </Tabs>

          <QuickDoctorBar
            tokenId={tokenId}
            endpointUrl={activeEndpointUrl}
            isAnthropicEndpoint={isAnthropicEndpoint}
          />
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}

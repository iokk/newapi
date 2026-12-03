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
import { Plug } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ClientConfigGuideCard } from '@/branding/brand-links' // CUSTOM(brand)
import { BrandClientConfigExtra } from '@/branding/client-config-extra' // CUSTOM(brand)
import { EmptyState } from '@/components/empty-state'
import { SectionPageLayout } from '@/components/layout'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

import { getClientLinkOptions, type ClientTarget } from './api'
import { ApiKeySelector } from './components/api-key-selector'
import { TargetPanel } from './components/target-panel'
import { CLIENT_PRODUCTS } from './lib/prompt'

const TARGETS: ClientTarget[] = ['workbuddy', 'dsh', 'claude', 'codex']

export function ClientConfig() {
  const { t } = useTranslation()
  const [tokenId, setTokenId] = useState(0)
  const options = useQuery({
    queryKey: ['client-link', 'options'],
    queryFn: getClientLinkOptions,
  })
  const ready = {
    workbuddy: options.data?.workbuddy_ready === true,
    dsh: options.data?.dsh_ready === true,
    claude: options.data?.claude_ready === true,
    codex: options.data?.codex_ready === true,
  }
  const unavailable =
    options.data != null && TARGETS.every((target) => !ready[target])
  // CUSTOM(brand): default to first ready client target instead of hardcoded 'workbuddy'
  const firstReadyTarget =
    TARGETS.find((target) => ready[target]) ?? 'workbuddy'

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t('Client Setup')}</SectionPageLayout.Title>
      <SectionPageLayout.Content>
        {unavailable ? (
          <EmptyState
            icon={Plug}
            title={t('Client setup is not available')}
            description={t(
              'Ask the administrator to enable it and configure the models.'
            )}
          />
        ) : (
          <>
            <ApiKeySelector value={tokenId} onValueChange={setTokenId} />
            <Tabs key={firstReadyTarget} defaultValue={firstReadyTarget}>
              <TabsList className='h-auto flex-wrap'>
                {TARGETS.map((target) => (
                  <TabsTrigger
                    key={target}
                    value={target}
                    disabled={!ready[target]}
                  >
                    {CLIENT_PRODUCTS[target]}
                  </TabsTrigger>
                ))}
              </TabsList>
              {TARGETS.map((target) => (
                <TabsContent key={target} value={target}>
                  <TargetPanel
                    key={`${target}-${tokenId}`}
                    target={target}
                    tokenId={tokenId}
                    shareEnabled={options.data?.share_enabled === true}
                  />
                </TabsContent>
              ))}
            </Tabs>
          </>
        )}
        {/* CUSTOM(brand): Cursor & Cherry Studio OpenAI-compatible 3-step setup */}
        <BrandClientConfigExtra tokenId={tokenId} />
        {/* CUSTOM(brand): setup walkthrough + direct links to Quick Connect Hub & XSEEK Agent */}
        <ClientConfigGuideCard />
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}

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
import { useMutation } from '@tanstack/react-query'
import {
  ArrowLeftRight,
  Check,
  Download,
  Link2,
  RefreshCw,
  Sparkles,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BrandManualConfigCard } from '@/branding/client-config' // CUSTOM(brand): F3 inline manual snippets
import { getBrandDownloadMeta } from '@/branding/client-config-helpers' // CUSTOM(brand): F2 download clarity
import { CopyButton } from '@/components/copy-button'
import { Badge } from '@/components/ui/badge' // CUSTOM(brand)
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { useSystemConfig } from '@/hooks/use-system-config'
import { handleServerError } from '@/lib/handle-server-error'

import {
  createClientLink,
  saveClientConfig,
  type ClientTarget,
  type ClientTargetProtocolSummary,
} from '../api'
import { buildClientPrompt, CLIENT_PRODUCTS } from '../lib/prompt'
import { CCSwitchCard } from './cc-switch-card'
import { TerminalInstallCard } from './terminal-install-card'

type TargetPanelProps = {
  target: ClientTarget
  tokenId: number
  shareEnabled: boolean
  protocolSummary?: ClientTargetProtocolSummary
}

function formatProtocolLabel(protocol: string): string {
  switch (protocol) {
    case 'anthropic-messages':
      return 'Messages'
    case 'openai-responses':
      return 'Responses'
    default:
      return 'Chat'
  }
}

// Coyote-time session cache: preserves generated prompts across tab switches
const promptSessionCache = new Map<string, string>()
const COYOTE_COOLDOWN_MS = 600
const HITSTOP_MS = 75
const IMPACT_FRAME_MS = 260

export function TargetPanel(props: TargetPanelProps) {
  const { t } = useTranslation()
  const { systemName } = useSystemConfig()
  const { copyToClipboard } = useCopyToClipboard()
  const cacheKey = `${props.target}:${props.tokenId}`
  const [prompt, setPrompt] = useState(() => promptSessionCache.get(cacheKey) ?? '')
  const [shareUrl, setShareUrl] = useState('')
  const [impactActive, setImpactActive] = useState(false)
  const [justCopied, setJustCopied] = useState(false)
  const lastTriggerRef = useRef(0)
  const timersRef = useRef<number[]>([])
  const product = CLIENT_PRODUCTS[props.target]
  const downloadMeta = getBrandDownloadMeta(props.target, t) // CUSTOM(brand): target-specific download clarity

  useEffect(() => {
    setPrompt(promptSessionCache.get(cacheKey) ?? '')
    setImpactActive(false)
    setJustCopied(false)
  }, [cacheKey])

  useEffect(
    () => () => {
      timersRef.current.forEach((id) => window.clearTimeout(id))
      timersRef.current = []
    },
    []
  )

  const promptMutation = useMutation({
    mutationFn: () => createClientLink(props.target, false, props.tokenId),
    onSuccess: (link) => {
      const text = buildClientPrompt(
        t,
        props.target,
        link.guide_url,
        systemName
      )
      promptSessionCache.set(cacheKey, text)
      void copyToClipboard(text)
      // Hitstop (75ms) -> Impact frame (260ms high-contrast flash) -> calm settled state
      const t1 = window.setTimeout(() => {
        setPrompt(text)
        setImpactActive(true)
        setJustCopied(true)
        const t2 = window.setTimeout(() => setImpactActive(false), IMPACT_FRAME_MS)
        const t3 = window.setTimeout(() => setJustCopied(false), 2600)
        timersRef.current.push(t2, t3)
      }, HITSTOP_MS)
      timersRef.current.push(t1)
    },
    onError: (error) => handleServerError(error),
  })

  const handleGeneratePrompt = () => {
    const now = Date.now()
    if (promptMutation.isPending || now - lastTriggerRef.current < COYOTE_COOLDOWN_MS) {
      return
    }
    lastTriggerRef.current = now
    promptMutation.mutate()
  }
  const shareMutation = useMutation({
    mutationFn: () => createClientLink(props.target, true, 0),
    onSuccess: (link) => setShareUrl(link.landing_url),
    onError: (error) => handleServerError(error),
  })
  const downloadMutation = useMutation({
    mutationFn: () => saveClientConfig(props.target, props.tokenId),
    onError: (error) => handleServerError(error),
  })

  const showShareRow =
    props.shareEnabled &&
    (props.target === 'workbuddy' || props.target === 'dsh')
  const protocolRules = props.protocolSummary?.rules ?? []

  return (
    <div className='space-y-4'>
      {/* CUSTOM(brand): Primary full-auto setup hero — deterministic self-healing terminal script first, AI prompt delegating to same script second */}
      <Card className='relative gap-0 overflow-hidden py-0'>
        <div
          aria-hidden='true'
          className='from-primary via-sky-500/70 to-transparent h-[2px] w-full bg-gradient-to-r'
        />
        <CardContent className='divide-border divide-y p-0'>
          <div className='p-4'>
            <TerminalInstallCard
              target={props.target}
              tokenId={props.tokenId}
              primary
            />
          </div>

          <div className='space-y-3 p-4'>
            <div className='space-y-1'>
              <div className='flex flex-wrap items-center gap-2'>
                <Sparkles
                  className='text-muted-foreground size-4 shrink-0'
                  aria-hidden='true'
                />
                <span className='text-sm font-medium tracking-tight'>
                  {t('Copy setup prompt')}
                </span>
                <Badge
                  variant='outline'
                  className='h-5 px-1.5 font-normal text-[11px]'
                >
                  {t('Recommended · Zero secret exposure')}
                </Badge>
              </div>
              <p className='text-muted-foreground text-xs leading-relaxed'>
                {t(
                  'Paste it into {{product}} on your computer. It sets up the API for you, and your key never appears in the prompt.',
                  { product }
                )}
              </p>
            </div>

            <div className='flex flex-wrap items-center gap-2.5'>
              <Button
                variant='outline'
                onClick={handleGeneratePrompt}
                disabled={promptMutation.isPending}
                className='transition-transform duration-100 active:scale-[0.97] motion-reduce:transform-none'
              >
                <Sparkles />
                {t('Generate prompt')}
              </Button>
              {justCopied && (
                <span className='inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-700 transition-opacity duration-200 dark:text-emerald-400'>
                  <Check className='size-3.5' />
                  {t('Generated & copied — paste into {{product}}', { product })}
                </span>
              )}
            </div>

            {promptMutation.isPending && (
              <div
                aria-busy='true'
                aria-label={t('Generating setup prompt')}
                className='bg-muted/30 space-y-2 rounded-md border p-3'
              >
                <div className='bg-muted h-3.5 w-3/4 animate-pulse rounded' />
                <div className='bg-muted h-3.5 w-full animate-pulse rounded' />
                <div className='bg-muted h-3.5 w-1/2 animate-pulse rounded' />
              </div>
            )}

            {!promptMutation.isPending && prompt !== '' && (
              <div
                className={`flex items-start gap-2 rounded-lg p-1.5 transition-all duration-200 motion-reduce:transition-none ${
                  impactActive
                    ? 'scale-[1.005] bg-emerald-500/10 ring-2 ring-emerald-500/70'
                    : 'bg-transparent ring-0'
                }`}
              >
                <Textarea
                  readOnly
                  value={prompt}
                  rows={3}
                  aria-label={t('Setup prompt')}
                  className={
                    impactActive
                      ? 'border-emerald-500/60 font-mono text-xs'
                      : 'font-mono text-xs'
                  }
                />
                <CopyButton value={prompt} variant='outline' />
              </div>
            )}
          </div>
        </CardContent>

        <div className='border-border bg-muted/25 text-muted-foreground flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t px-4 py-2.5 text-xs'>
          <div className='flex min-w-0 items-center gap-2'>
            <RefreshCw
              className={`size-3.5 shrink-0 ${
                promptMutation.isPending ? 'animate-spin' : ''
              }`}
              aria-hidden='true'
            />
            <span className='leading-relaxed'>
              {t(
                'When the platform adds or updates models, generate and paste this prompt again to refresh your local {{product}} model list without touching other providers.',
                { product }
              )}
            </span>
          </div>
          {protocolRules.length > 0 && (
            <div
              data-testid='client-protocol-rules'
              className='flex flex-wrap items-center gap-1.5 font-mono text-[11px]'
            >
              {protocolRules.map((rule) => (
                <span
                  key={`${rule.family}-${rule.protocol}`}
                  className='border-border/70 bg-background/70 inline-flex items-center gap-1 rounded border px-1.5 py-0.5'
                >
                  {rule.translated ? (
                    <ArrowLeftRight
                      className='size-3 shrink-0 text-sky-500'
                      aria-hidden='true'
                    />
                  ) : (
                    <span
                      aria-hidden='true'
                      className='size-1.5 shrink-0 rounded-full bg-emerald-500'
                    />
                  )}
                  <span>
                    {rule.family} → {formatProtocolLabel(rule.protocol)}
                    {rule.translated ? ` (${t('Gateway translated')})` : ''}
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>
      </Card>

      {/* CUSTOM(brand): Unified secondary setup options — single hairline list instead of competing cards */}
      <Card className='gap-0 overflow-hidden py-0'>
        <div className='border-border flex items-center justify-between border-b px-4 py-2.5'>
          <h3 className='text-muted-foreground text-xs font-medium'>
            {t('Alternative setup methods (choose one if needed)')}
          </h3>
        </div>
        <div className='divide-border divide-y'>
          {(props.target === 'claude' || props.target === 'codex') && (
            <CCSwitchCard
              target={props.target}
              tokenId={props.tokenId}
              embedded
            />
          )}

          {showShareRow && (
            <div className='space-y-3 px-4 py-3.5'>
              <div className='flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between'>
                <div className='flex min-w-0 items-start gap-2.5'>
                  <Link2
                    className='text-muted-foreground mt-0.5 size-4 shrink-0'
                    aria-hidden='true'
                  />
                  <div className='min-w-0 space-y-0.5'>
                    <div className='text-sm font-medium'>
                      {t('Share with friends')}
                    </div>
                    <p className='text-muted-foreground text-xs leading-relaxed'>
                      {t(
                        'Friends can open the link without an account, copy the prompt and get started. Their new accounts are linked to you.'
                      )}
                    </p>
                  </div>
                </div>
                <Button
                  variant='outline'
                  size='sm'
                  onClick={() => shareMutation.mutate()}
                  disabled={shareMutation.isPending}
                  className='h-8 shrink-0 text-xs'
                >
                  <Link2 className='size-3.5' aria-hidden='true' />
                  {t('Generate share link')}
                </Button>
              </div>
              {shareUrl !== '' && (
                <div className='flex items-center gap-2'>
                  <Input
                    readOnly
                    value={shareUrl}
                    aria-label={t('Share link')}
                    className='font-mono text-xs'
                  />
                  <CopyButton value={shareUrl} variant='outline' />
                </div>
              )}
            </div>
          )}

          <div className='flex flex-col gap-2.5 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between'>
            <div className='flex min-w-0 items-start gap-2.5'>
              <Download
                className='text-muted-foreground mt-0.5 size-4 shrink-0'
                aria-hidden='true'
              />
              <div className='min-w-0 space-y-0.5'>
                <div className='text-sm font-medium'>
                  {t('Download config file')}
                </div>
                <p className='text-muted-foreground text-xs leading-relaxed'>
                  {downloadMeta.description}
                </p>
              </div>
            </div>
            <Button
              variant='outline'
              size='sm'
              onClick={() => downloadMutation.mutate()}
              disabled={downloadMutation.isPending}
              className='h-8 shrink-0 text-xs'
            >
              <Download className='size-3.5' aria-hidden='true' />
              {t('Download')}
            </Button>
          </div>

          {/* CUSTOM(brand): collapsible inline manual configuration snippet */}
          <BrandManualConfigCard
            target={props.target}
            tokenId={props.tokenId}
            embedded
          />
        </div>
      </Card>
    </div>
  )
}

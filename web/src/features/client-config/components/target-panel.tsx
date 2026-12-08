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
import { Check, Download, Link2, RefreshCw, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BrandManualConfigCard } from '@/branding/client-config' // CUSTOM(brand): F3 inline manual snippets
import { getBrandDownloadMeta } from '@/branding/client-config-helpers' // CUSTOM(brand): F2 download clarity
import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { useSystemConfig } from '@/hooks/use-system-config'
import { handleServerError } from '@/lib/handle-server-error'

import { createClientLink, saveClientConfig, type ClientTarget } from '../api'
import { buildClientPrompt, CLIENT_PRODUCTS } from '../lib/prompt'
import { CCSwitchCard } from './cc-switch-card'
import { TerminalInstallCard } from './terminal-install-card'

type TargetPanelProps = {
  target: ClientTarget
  tokenId: number
  shareEnabled: boolean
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

  return (
    <div className='grid gap-4 lg:grid-cols-2'>
      <Card className='lg:col-span-2'>
        <CardHeader>
          <CardTitle>{t('Copy setup prompt')}</CardTitle>
          <CardDescription>
            {t(
              'Paste it into {{product}} on your computer. It sets up the API for you, and your key never appears in the prompt.',
              { product }
            )}
          </CardDescription>
          <div className='group mt-2 flex items-start gap-2.5 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2.5 text-xs transition-colors hover:border-emerald-500/35 hover:bg-emerald-500/10'>
            <div className='mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'>
              <RefreshCw
                className={`size-3.5 transition-transform duration-500 ${
                  promptMutation.isPending
                    ? 'animate-spin'
                    : 'group-hover:rotate-180'
                }`}
              />
            </div>
            <div className='space-y-0.5 leading-relaxed'>
              <div className='flex items-center gap-1.5 font-medium text-foreground'>
                <span className='relative flex size-2'>
                  <span className='absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75' />
                  <span className='relative inline-flex size-2 rounded-full bg-emerald-500' />
                </span>
                <span>{t('Auto-sync on model updates')}</span>
              </div>
              <p className='text-muted-foreground'>
                {t(
                  'When the platform adds or updates models, generate and paste this prompt again to refresh your local {{product}} model list without touching other providers.',
                  { product }
                )}
              </p>
            </div>
          </div>
        </CardHeader>
        <CardContent className='space-y-3'>
          {props.target === 'workbuddy' && (
            <div className='flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground'>
              <span className='rounded border bg-muted/40 px-2 py-0.5 font-mono'>
                GPT-6 → Responses
              </span>
              <span className='rounded border bg-muted/40 px-2 py-0.5 font-mono'>
                Claude → Messages
              </span>
              <span className='rounded border bg-muted/40 px-2 py-0.5 font-mono'>
                DeepSeek / GLM / Gemini → Chat
              </span>
            </div>
          )}
          <div className='flex flex-wrap items-center gap-2.5'>
            <Button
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
              className='space-y-2 rounded-md border bg-muted/30 p-3'
            >
              <div className='h-3.5 w-3/4 animate-pulse rounded bg-muted' />
              <div className='h-3.5 w-full animate-pulse rounded bg-muted' />
              <div className='h-3.5 w-1/2 animate-pulse rounded bg-muted' />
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
                  impactActive ? 'border-emerald-500/60' : undefined
                }
              />
              <CopyButton value={prompt} variant='outline' />
            </div>
          )}
        </CardContent>
      </Card>

      <TerminalInstallCard target={props.target} tokenId={props.tokenId} />

      {(props.target === 'claude' || props.target === 'codex') && (
        <CCSwitchCard target={props.target} tokenId={props.tokenId} />
      )}

      {props.shareEnabled &&
        (props.target === 'workbuddy' || props.target === 'dsh') && (
          <Card>
            <CardHeader>
              <CardTitle>{t('Share with friends')}</CardTitle>
              <CardDescription>
                {t(
                  'Friends can open the link without an account, copy the prompt and get started. Their new accounts are linked to you.'
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className='space-y-3'>
              <Button
                variant='outline'
                onClick={() => shareMutation.mutate()}
                disabled={shareMutation.isPending}
              >
                <Link2 />
                {t('Generate share link')}
              </Button>
              {shareUrl !== '' && (
                <div className='flex items-center gap-2'>
                  <Input
                    readOnly
                    value={shareUrl}
                    aria-label={t('Share link')}
                  />
                  <CopyButton value={shareUrl} variant='outline' />
                </div>
              )}
            </CardContent>
          </Card>
        )}

      <Card>
        <CardHeader>
          <CardTitle>{t('Download config file')}</CardTitle>
          <CardDescription>{downloadMeta.description}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            variant='outline'
            onClick={() => downloadMutation.mutate()}
            disabled={downloadMutation.isPending}
          >
            <Download />
            {t('Download')}
          </Button>
        </CardContent>
      </Card>

      {/* CUSTOM(brand): collapsible inline manual configuration snippet */}
      <BrandManualConfigCard target={props.target} tokenId={props.tokenId} />
    </div>
  )
}

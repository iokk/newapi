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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  Link2,
  Loader2,
  Radio,
  RefreshCw,
  Sparkles,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BrandManualConfigCard } from '@/branding/client-config' // CUSTOM(brand): F3 inline manual snippets
import { getBrandDownloadMeta } from '@/branding/client-config-helpers' // CUSTOM(brand): F2 download clarity
import { isErrorUsageLog } from '@/branding/log-diagnostics' // CUSTOM(brand): live handshake check
import { CopyButton } from '@/components/copy-button'
import { Badge } from '@/components/ui/badge' // CUSTOM(brand)
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { getUserLogs } from '@/features/usage-logs/api' // CUSTOM(brand): live handshake polling
import { parseLogOther } from '@/features/usage-logs/lib/format' // CUSTOM(brand)
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { useSystemConfig } from '@/hooks/use-system-config'
import { getUserModels } from '@/lib/api' // CUSTOM(brand): instant gateway check
import { handleServerError } from '@/lib/handle-server-error'
import { cn } from '@/lib/utils'

import {
  createClientLink,
  saveClientConfig,
  type ClientLink,
  type ClientTarget,
  type ClientTargetProtocolSummary,
} from '../api'
import {
  buildClientPrompt,
  buildClientRefreshPrompt,
  CLIENT_PRODUCTS,
} from '../lib/prompt'
import { CCSwitchCard } from './cc-switch-card'
import { ClientBrandIcon } from './client-brand-icon'
import { TerminalInstallCard } from './terminal-install-card'

type TargetPanelProps = {
  target: ClientTarget
  tokenId: number
  shareEnabled: boolean
  protocolSummary?: ClientTargetProtocolSummary
  scenarioLabel?: string
  endpointUrl?: string
  protocolLabel?: string
}

type HandshakeState =
  | { kind: 'idle' }
  | { kind: 'listening' }
  | { kind: 'connected'; model: string }
  | { kind: 'gateway-ok'; modelCount: number; latencyMs: number }
  | { kind: 'error' }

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

const promptSessionCache = new Map<string, string>()

export function TargetPanel(props: TargetPanelProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const { systemName } = useSystemConfig()
  const { copyToClipboard } = useCopyToClipboard()
  const cacheKey = `${props.target}:${props.tokenId}`
  const [prompt, setPrompt] = useState(
    () => promptSessionCache.get(cacheKey) ?? ''
  )
  const [shareUrl, setShareUrl] = useState('')
  const [justCopied, setJustCopied] = useState(false)
  const [justCopiedRefresh, setJustCopiedRefresh] = useState(false)
  const [showMore, setShowMore] = useState(false)
  const [handshake, setHandshake] = useState<HandshakeState>({ kind: 'idle' })
  const lastTriggerRef = useRef(0)
  const timersRef = useRef<number[]>([])
  const pollIntervalRef = useRef<number | null>(null)
  const baselineLogIdRef = useRef<number>(Number.MAX_SAFE_INTEGER)
  const handshakeStartedAtRef = useRef<number | null>(null)
  const pollCountRef = useRef<number>(0)
  const product = CLIENT_PRODUCTS[props.target]
  const downloadMeta = getBrandDownloadMeta(props.target, t)

  const stopPolling = useCallback(() => {
    if (pollIntervalRef.current !== null) {
      window.clearInterval(pollIntervalRef.current)
      pollIntervalRef.current = null
    }
  }, [])

  // Pre-warm one reusable link code per (target, tokenId) so install command & prompt require zero extra wait.
  const sharedLinkQuery = useQuery<ClientLink>({
    queryKey: ['client-link', 'warm-code', props.target, props.tokenId],
    queryFn: () => createClientLink(props.target, false, props.tokenId),
    staleTime: 20 * 60_000,
    retry: false,
  })

  useEffect(() => {
    setPrompt(promptSessionCache.get(cacheKey) ?? '')
    setJustCopied(false)
    setJustCopiedRefresh(false)
    stopPolling()
    baselineLogIdRef.current = Number.MAX_SAFE_INTEGER
    handshakeStartedAtRef.current = null
    setHandshake({ kind: 'idle' })
  }, [cacheKey, stopPolling])

  const prewarmedPrompt = sharedLinkQuery.data?.guide_url
    ? buildClientPrompt(t, props.target, sharedLinkQuery.data.guide_url, systemName)
    : ''
  const activePrompt = prewarmedPrompt || prompt

  useEffect(
    () => () => {
      stopPolling()
      timersRef.current.forEach((id) => window.clearTimeout(id))
      timersRef.current = []
    },
    [stopPolling]
  )

  const probeLatestSuccessLog = useCallback(async () => {
    const startedAt = handshakeStartedAtRef.current
    if (startedAt === null) return null
    try {
      const res = await getUserLogs({ p: 1, page_size: 5 })
      if (!res?.success) return null
      const items = res.data?.items ?? []
      for (const item of items) {
        if (
          item.id > baselineLogIdRef.current &&
          'type' in item &&
          'other' in item
        ) {
          if (
            typeof item.created_at === 'number' &&
            item.created_at > 0 &&
            item.created_at < startedAt - 5
          ) {
            continue
          }
          const other = parseLogOther(item.other)
          if (!isErrorUsageLog(item, other)) {
            return ('model_name' in item && item.model_name) || product
          }
        }
      }
      return null
    } catch {
      return null
    }
  }, [product])

  const startHandshakeListening = useCallback(() => {
    stopPolling()
    pollCountRef.current = 0
    handshakeStartedAtRef.current = Math.floor(Date.now() / 1000)
    baselineLogIdRef.current = Number.MAX_SAFE_INTEGER
    setHandshake({ kind: 'listening' })

    void (async () => {
      try {
        const baseline = await getUserLogs({ p: 1, page_size: 1 })
        baselineLogIdRef.current = baseline?.data?.items?.[0]?.id ?? 0
      } catch {
        baselineLogIdRef.current = 0
      }

      pollIntervalRef.current = window.setInterval(() => {
        pollCountRef.current += 1
        if (pollCountRef.current > 30) {
          stopPolling()
          setHandshake((prev) =>
            prev.kind === 'listening' ? { kind: 'idle' } : prev
          )
          return
        }
        void probeLatestSuccessLog().then((model) => {
          if (model) {
            stopPolling()
            setHandshake({ kind: 'connected', model })
          }
        })
      }, 4000)
    })()
  }, [probeLatestSuccessLog, stopPolling])

  const verifyConnectionMutation = useMutation({
    mutationFn: async () => {
      const t0 = performance.now()
      const [newModel, modelsRes] = await Promise.all([
        probeLatestSuccessLog(),
        getUserModels().catch(() => null),
      ])
      const latencyMs = Math.max(1, Math.round(performance.now() - t0))
      if (newModel) {
        return { kind: 'connected', model: newModel } as HandshakeState
      }
      if (modelsRes?.success && Array.isArray(modelsRes.data)) {
        return {
          kind: 'gateway-ok',
          modelCount: modelsRes.data.length,
          latencyMs,
        } as HandshakeState
      }
      return { kind: 'error' } as HandshakeState
    },
    onSuccess: (next) => {
      if (next.kind === 'connected') stopPolling()
      setHandshake(next)
    },
    onError: () => setHandshake({ kind: 'error' }),
  })

  const applyGeneratedLink = (
    link: ClientLink,
    mode: 'setup' | 'refresh' = 'setup'
  ) => {
    const setupText = buildClientPrompt(
      t,
      props.target,
      link.guide_url,
      systemName
    )
    promptSessionCache.set(cacheKey, setupText)
    setPrompt(setupText)

    const copyText =
      mode === 'refresh'
        ? buildClientRefreshPrompt(t, props.target, link.guide_url, systemName)
        : setupText
    void copyToClipboard(copyText)
    startHandshakeListening()

    if (mode === 'refresh') {
      setJustCopiedRefresh(true)
      const timerId = window.setTimeout(() => setJustCopiedRefresh(false), 2600)
      timersRef.current.push(timerId)
    } else {
      setJustCopied(true)
      const timerId = window.setTimeout(() => setJustCopied(false), 2600)
      timersRef.current.push(timerId)
    }
  }

  const promptMutation = useMutation({
    mutationFn: async (mode: 'setup' | 'refresh') => {
      const link = await createClientLink(props.target, false, props.tokenId)
      return { link, mode }
    },
    onSuccess: ({ link, mode }) => {
      queryClient.setQueryData(
        ['client-link', 'warm-code', props.target, props.tokenId],
        link
      )
      applyGeneratedLink(link, mode)
    },
    onError: (error) => handleServerError(error),
  })

  const handleCopyPrompt = (mode: 'setup' | 'refresh' = 'setup') => {
    if (sharedLinkQuery.data) {
      applyGeneratedLink(sharedLinkQuery.data, mode)
      return
    }
    const now = Date.now()
    if (promptMutation.isPending || now - lastTriggerRef.current < 400) {
      return
    }
    lastTriggerRef.current = now
    promptMutation.mutate(mode)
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

  let handshakeToneClass = 'bg-muted/20 text-muted-foreground'
  if (handshake.kind === 'connected') {
    handshakeToneClass =
      'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
  } else if (handshake.kind === 'listening') {
    handshakeToneClass = 'bg-primary/5 text-foreground'
  }

  const showPromptSkeleton =
    (promptMutation.isPending ||
      (sharedLinkQuery.isLoading && activePrompt === '')) &&
    activePrompt === ''

  let primaryPromptIcon = <Copy className='size-4' />
  if (promptMutation.isPending) {
    primaryPromptIcon = <Loader2 className='size-4 animate-spin' />
  } else if (justCopied) {
    primaryPromptIcon = <Check className='size-4' />
  }

  return (
    <div className='space-y-3'>
      <Card className='relative gap-0 overflow-hidden py-0'>
        <div
          aria-hidden='true'
          className='from-primary via-sky-500/70 to-transparent h-[2px] w-full bg-gradient-to-r'
        />
        <CardContent className='divide-border divide-y p-0'>
          <div className='space-y-3 p-4'>
            <div className='flex flex-wrap items-center justify-between gap-2'>
              <div className='flex flex-wrap items-center gap-2'>
                <ClientBrandIcon client={props.target} size={18} />
                <span className='text-sm font-semibold tracking-tight'>
                  {t('One-step AI setup for {{product}}', { product })}
                </span>
                {props.scenarioLabel && (
                  <Badge
                    variant='secondary'
                    className='h-5 px-1.5 font-normal text-[11px]'
                  >
                    {props.scenarioLabel}
                  </Badge>
                )}
              </div>
              <Badge
                variant='outline'
                className='h-5 gap-1 border-emerald-500/30 bg-emerald-500/10 px-2 font-normal text-[11px] text-emerald-700 dark:text-emerald-400'
              >
                <Sparkles className='size-3' aria-hidden='true' />
                {t('No coding · Just paste & send')}
              </Badge>
            </div>

            <ol className='text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs'>
              <li className='inline-flex items-center gap-1.5'>
                <span className='bg-primary/15 text-primary inline-flex size-4 items-center justify-center rounded-full font-mono text-[10px] font-semibold'>
                  1
                </span>
                <span>{t('Click the button to copy this message')}</span>
              </li>
              <li className='inline-flex items-center gap-1.5'>
                <span className='bg-primary/15 text-primary inline-flex size-4 items-center justify-center rounded-full font-mono text-[10px] font-semibold'>
                  2
                </span>
                <span>
                  {t('Paste & send it in {{product}} chat', { product })}
                </span>
              </li>
              <li className='inline-flex items-center gap-1.5'>
                <span className='bg-primary/15 text-primary inline-flex size-4 items-center justify-center rounded-full font-mono text-[10px] font-semibold'>
                  3
                </span>
                <span>{t('Wait a few seconds — ready to chat')}</span>
              </li>
            </ol>

            <div className='flex flex-col gap-2 sm:flex-row sm:items-stretch'>
              <div className='min-w-0 flex-1'>
                {showPromptSkeleton && (
                  <div
                    aria-busy='true'
                    aria-label={t('Generating setup prompt')}
                    className='bg-muted/30 flex h-14 flex-col justify-center gap-1.5 rounded-lg border px-3'
                  >
                    <div className='bg-muted h-3 w-4/5 animate-pulse rounded' />
                    <div className='bg-muted h-3 w-1/2 animate-pulse rounded' />
                  </div>
                )}
                {!showPromptSkeleton && activePrompt !== '' && (
                  <div
                    className={cn(
                      'flex items-start gap-2 rounded-lg border px-2.5 py-1.5 transition-colors duration-150',
                      justCopied
                        ? 'border-emerald-500/50 bg-emerald-500/10'
                        : 'border-input bg-muted/30'
                    )}
                  >
                    <Textarea
                      readOnly
                      value={activePrompt}
                      rows={2}
                      aria-label={t('Setup prompt')}
                      className='min-h-0 flex-1 resize-none border-0 bg-transparent px-0.5 py-0.5 text-xs leading-relaxed shadow-none focus-visible:ring-0'
                    />
                    <CopyButton
                      value={activePrompt}
                      variant='ghost'
                      size='sm'
                      className='mt-0.5 h-7 shrink-0 px-2'
                    />
                  </div>
                )}
              </div>
              <Button
                onClick={() => handleCopyPrompt('setup')}
                disabled={promptMutation.isPending}
                className={cn(
                  'h-auto min-h-10 shrink-0 px-4 transition-transform duration-100 active:scale-[0.97] motion-reduce:transform-none',
                  justCopied &&
                    'bg-emerald-600 text-white hover:bg-emerald-600/90'
                )}
              >
                {primaryPromptIcon}
                {justCopied
                  ? t('Copied — paste in {{product}}', { product })
                  : t('Copy setup prompt')}
              </Button>
            </div>
          </div>

          <div
            data-testid='live-handshake-bar'
            className={cn(
              'flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs transition-colors',
              handshakeToneClass
            )}
          >
            <div className='flex min-w-0 items-center gap-2'>
              {handshake.kind === 'connected' && (
                <>
                  <CheckCircle2
                    className='size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400'
                    aria-hidden='true'
                  />
                  <span className='font-medium'>
                    {t('Connected to {{product}} · Latest request: {{model}}', {
                      product,
                      model: handshake.model,
                    })}
                  </span>
                </>
              )}
              {handshake.kind === 'listening' && (
                <>
                  <span
                    aria-hidden='true'
                    className='relative flex size-2 shrink-0'
                  >
                    <span className='bg-primary absolute inline-flex h-full w-full animate-ping rounded-full opacity-75' />
                    <span className='bg-primary relative inline-flex size-2 rounded-full' />
                  </span>
                  <span>
                    {t(
                      'Waiting for {{product}}… Send the message above, then say "Hello" to verify automatically.',
                      { product }
                    )}
                  </span>
                </>
              )}
              {handshake.kind === 'gateway-ok' && (
                <>
                  <CheckCircle2
                    className='size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400'
                    aria-hidden='true'
                  />
                  <span>
                    {t(
                      'Account & network ready ({{count}} models · {{ms}}ms). Paste the prompt into {{product}} and send a message.',
                      {
                        count: handshake.modelCount,
                        ms: handshake.latencyMs,
                        product,
                      }
                    )}
                  </span>
                </>
              )}
              {handshake.kind === 'error' && (
                <span>
                  {t(
                    'Could not reach gateway. Check your network or expand troubleshooting below.'
                  )}
                </span>
              )}
              {handshake.kind === 'idle' && (
                <>
                  <Radio
                    className='size-3.5 shrink-0 opacity-75'
                    aria-hidden='true'
                  />
                  <span>
                    {t(
                      'After sending the prompt, say "Hello" in {{product}} or click Check connection to confirm.',
                      { product }
                    )}
                  </span>
                </>
              )}
            </div>

            <div className='flex shrink-0 items-center gap-1.5'>
              {handshake.kind === 'listening' && (
                <Button
                  type='button'
                  variant='ghost'
                  size='sm'
                  onClick={() => {
                    stopPolling()
                    setHandshake({ kind: 'idle' })
                  }}
                  className='h-7 px-2 text-xs'
                >
                  {t('Stop')}
                </Button>
              )}
              <Button
                type='button'
                variant='outline'
                size='sm'
                onClick={() => verifyConnectionMutation.mutate()}
                disabled={verifyConnectionMutation.isPending}
                className='h-7 gap-1.5 px-2.5 text-xs'
              >
                {verifyConnectionMutation.isPending ? (
                  <Loader2
                    className='size-3 animate-spin'
                    aria-hidden='true'
                  />
                ) : (
                  <Activity className='size-3' aria-hidden='true' />
                )}
                {t('Check connection')}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card
        data-testid='model-refresh-card'
        className='gap-0 overflow-hidden py-0'
      >
        <div className='flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between'>
          <div className='flex min-w-0 items-start gap-2.5'>
            <RefreshCw
              className='text-primary mt-0.5 size-4 shrink-0'
              aria-hidden='true'
            />
            <div className='min-w-0 space-y-1'>
              <div className='text-sm font-medium tracking-tight'>
                {t('New models added? How to refresh your model list')}
              </div>
              <p className='text-muted-foreground text-xs leading-relaxed'>
                {t(
                  'No reinstall needed — your chat history and other providers stay untouched. Copy and send the refresh prompt to {{product}}; if the new models do not appear immediately, restart {{product}}.',
                  { product }
                )}
              </p>
            </div>
          </div>
          <Button
            type='button'
            variant='outline'
            size='sm'
            onClick={() => handleCopyPrompt('refresh')}
            disabled={promptMutation.isPending}
            className={cn(
              'h-8 shrink-0 gap-1.5 px-3 text-xs',
              justCopiedRefresh &&
                'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
            )}
          >
            {justCopiedRefresh ? (
              <Check className='size-3.5' aria-hidden='true' />
            ) : (
              <RefreshCw className='size-3.5' aria-hidden='true' />
            )}
            {justCopiedRefresh
              ? t('Refresh prompt copied')
              : t('Copy refresh prompt')}
          </Button>
        </div>
      </Card>

      <Card className='gap-0 overflow-hidden py-0'>
        <button
          type='button'
          aria-expanded={showMore}
          onClick={() => setShowMore((prev) => !prev)}
          className='hover:bg-muted/30 flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors'
        >
          <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5'>
            <span className='text-foreground text-xs font-medium'>
              {t('Developer & manual setup (optional)')}
            </span>
            <span className='text-muted-foreground text-xs'>
              {t('Terminal command · Download file · Manual config · Protocol info')}
            </span>
          </div>
          <ChevronDown
            className={cn(
              'text-muted-foreground size-4 shrink-0 transition-transform',
              showMore && 'rotate-180'
            )}
            aria-hidden='true'
          />
        </button>

        {showMore && (
          <div className='border-border divide-border divide-y border-t'>
            <TerminalInstallCard
              target={props.target}
              tokenId={props.tokenId}
              embedded
              sharedLink={sharedLinkQuery.data ?? null}
              sharedLinkLoading={sharedLinkQuery.isLoading}
              onLinkResolved={(link) =>
                queryClient.setQueryData(
                  ['client-link', 'warm-code', props.target, props.tokenId],
                  link
                )
              }
              onCopied={startHandshakeListening}
            />

            {(props.target === 'claude' || props.target === 'codex') && (
              <CCSwitchCard
                target={props.target}
                tokenId={props.tokenId}
                embedded
              />
            )}

            {showShareRow && (
              <div className='space-y-3 px-4 py-3'>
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

            <div className='flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between'>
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

            <BrandManualConfigCard
              target={props.target}
              tokenId={props.tokenId}
              embedded
            />

            {(props.endpointUrl || protocolRules.length > 0) && (
              <div className='bg-muted/20 space-y-2 px-4 py-3 text-xs'>
                {props.endpointUrl && (
                  <div className='flex flex-wrap items-center justify-between gap-2'>
                    <div className='flex min-w-0 items-center gap-2'>
                      <span className='text-muted-foreground font-medium'>
                        {t('API Endpoint')}
                      </span>
                      <code className='bg-background border-border truncate rounded border px-2 py-0.5 font-mono text-xs select-all'>
                        {props.endpointUrl}
                      </code>
                      {props.protocolLabel && (
                        <Badge
                          variant='secondary'
                          className='h-5 px-1.5 font-normal text-[11px]'
                        >
                          {props.protocolLabel}
                        </Badge>
                      )}
                    </div>
                    <CopyButton
                      value={props.endpointUrl}
                      variant='ghost'
                      size='sm'
                      className='h-7 px-2'
                    />
                  </div>
                )}
                {protocolRules.length > 0 && (
                  <div
                    data-testid='client-protocol-rules'
                    className='text-muted-foreground flex flex-wrap items-center gap-1.5 font-mono text-[11px]'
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
            )}
          </div>
        )}
      </Card>
    </div>
  )
}

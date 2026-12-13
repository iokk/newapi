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
  Download,
  Link2,
  Loader2,
  Radio,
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
import { buildClientPrompt, CLIENT_PRODUCTS } from '../lib/prompt'
import { CCSwitchCard } from './cc-switch-card'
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
  const [prompt, setPrompt] = useState(() => promptSessionCache.get(cacheKey) ?? '')
  const [shareUrl, setShareUrl] = useState('')
  const [justCopied, setJustCopied] = useState(false)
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
    stopPolling()
    baselineLogIdRef.current = Number.MAX_SAFE_INTEGER
    handshakeStartedAtRef.current = null
    setHandshake({ kind: 'idle' })
  }, [cacheKey, stopPolling])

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

  const applyGeneratedLink = (link: ClientLink) => {
    const text = buildClientPrompt(t, props.target, link.guide_url, systemName)
    promptSessionCache.set(cacheKey, text)
    void copyToClipboard(text)
    setPrompt(text)
    setJustCopied(true)
    startHandshakeListening()
    const timerId = window.setTimeout(() => setJustCopied(false), 2400)
    timersRef.current.push(timerId)
  }

  const promptMutation = useMutation({
    mutationFn: () => createClientLink(props.target, false, props.tokenId),
    onSuccess: (link) => {
      queryClient.setQueryData(
        ['client-link', 'warm-code', props.target, props.tokenId],
        link
      )
      applyGeneratedLink(link)
    },
    onError: (error) => handleServerError(error),
  })

  const handleGeneratePrompt = () => {
    if (sharedLinkQuery.data) {
      applyGeneratedLink(sharedLinkQuery.data)
      return
    }
    const now = Date.now()
    if (promptMutation.isPending || now - lastTriggerRef.current < 400) {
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

  let handshakeToneClass = 'bg-muted/20 text-muted-foreground'
  if (handshake.kind === 'connected') {
    handshakeToneClass =
      'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
  } else if (handshake.kind === 'listening') {
    handshakeToneClass = 'bg-primary/5 text-foreground'
  }

  return (
    <div className='space-y-3'>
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
              scenarioLabel={props.scenarioLabel}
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
                      'Waiting for first request from {{product}}… Send a message after setup to verify automatically.',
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
                      'Gateway ready ({{count}} models · {{ms}}ms). Run the command above and send a message in {{product}}.',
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
                      'After running the command, send a message in {{product}} or click Check connection to verify.',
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

      <Card className='gap-0 overflow-hidden py-0'>
        <button
          type='button'
          aria-expanded={showMore}
          onClick={() => setShowMore((prev) => !prev)}
          className='hover:bg-muted/30 flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors'
        >
          <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5'>
            <span className='text-foreground text-xs font-medium'>
              {t('More setup methods & advanced options')}
            </span>
            <span className='text-muted-foreground text-xs'>
              {t('AI prompt · Download file · Manual config · Protocol info')}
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
            <div className='space-y-2.5 px-4 py-3'>
              <div className='flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between'>
                <div className='min-w-0 space-y-0.5'>
                  <div className='flex flex-wrap items-center gap-2'>
                    <Sparkles
                      className='text-muted-foreground size-3.5 shrink-0'
                      aria-hidden='true'
                    />
                    <span className='text-sm font-medium tracking-tight'>
                      {t('Copy setup prompt (no terminal)')}
                    </span>
                  </div>
                  <p className='text-muted-foreground text-xs leading-relaxed'>
                    {t(
                      'Paste into {{product}} chat to auto-configure or refresh the model list without exposing your API key.',
                      { product }
                    )}
                  </p>
                </div>
                <div className='flex shrink-0 flex-wrap items-center gap-2'>
                  {justCopied && (
                    <span className='inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400'>
                      <Check className='size-3.5' />
                      {t('Copied')}
                    </span>
                  )}
                  <Button
                    variant='outline'
                    size='sm'
                    onClick={handleGeneratePrompt}
                    disabled={promptMutation.isPending}
                    className='h-8 transition-transform duration-100 active:scale-[0.97] motion-reduce:transform-none'
                  >
                    <Sparkles className='size-3.5' />
                    {t('Copy setup prompt')}
                  </Button>
                </div>
              </div>

              {promptMutation.isPending && (
                <div
                  aria-busy='true'
                  aria-label={t('Generating setup prompt')}
                  className='bg-muted/30 space-y-2 rounded-md border p-2.5'
                >
                  <div className='bg-muted h-3.5 w-3/4 animate-pulse rounded' />
                  <div className='bg-muted h-3.5 w-1/2 animate-pulse rounded' />
                </div>
              )}

              {!promptMutation.isPending && prompt !== '' && (
                <div className='flex items-start gap-2 rounded-lg border border-input bg-muted/25 p-1.5'>
                  <Textarea
                    readOnly
                    value={prompt}
                    rows={2}
                    aria-label={t('Setup prompt')}
                    className='min-h-0 resize-none border-0 bg-transparent px-1.5 py-1 font-mono text-xs shadow-none focus-visible:ring-0'
                  />
                  <CopyButton value={prompt} variant='ghost' size='sm' />
                </div>
              )}
            </div>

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

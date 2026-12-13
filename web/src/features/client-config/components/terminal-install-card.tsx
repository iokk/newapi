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
import { Check, Copy, Loader2, Terminal } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { api } from '@/lib/api'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import type { ClientLink, ClientTarget } from '../api'
import { CLIENT_PRODUCTS } from '../lib/prompt'
import { ClientBrandIcon } from './client-brand-icon'

type InstallerOS = 'unix' | 'windows'

type TerminalInstallCardProps = {
  target: ClientTarget
  tokenId: number
  embedded?: boolean
  primary?: boolean
  scenarioLabel?: string
  sharedLink?: ClientLink | null
  sharedLinkLoading?: boolean
  onLinkResolved?: (link: ClientLink) => void
  onCopied?: () => void
}

const commandSessionCache = new Map<string, string>()

function detectDefaultOS(
  platform = typeof navigator !== 'undefined' ? navigator.platform ?? '' : '',
  userAgent = typeof navigator !== 'undefined' ? navigator.userAgent ?? '' : ''
): InstallerOS {
  const ua = `${platform} ${userAgent}`
  // Must not match "Darwin" (macOS) via substring "win".
  return /\bwindows\b|\bwin32\b|\bwin64\b|\bwow64\b/i.test(ua)
    ? 'windows'
    : 'unix'
}

function buildInstallShellCommand(
  origin: string,
  code: string,
  target: ClientTarget,
  os: InstallerOS
): string {
  const query = `?t=${target}`
  if (os === 'windows') {
    return `iex (irm "${origin}/i/${code}/install.ps1${query}")`
  }
  return `bash <(curl -sS "${origin}/i/${code}/install.sh${query}")`
}

// Deterministic one-step self-healing installer + 2s live doctor for all 4 clients.
export function TerminalInstallCard(props: TerminalInstallCardProps) {
  const { t } = useTranslation()
  const { copyToClipboard } = useCopyToClipboard()
  const [os, setOs] = useState<InstallerOS>(() => detectDefaultOS())
  const cacheKey = `${props.target}:${props.tokenId}:${os}`
  const prewarmedCommand = props.sharedLink?.code
    ? buildInstallShellCommand(
        window.location.origin,
        props.sharedLink.code,
        props.target,
        os
      )
    : ''
  const [manualCommand, setManualCommand] = useState(
    () => commandSessionCache.get(cacheKey) ?? ''
  )
  const [lastCode, setLastCode] = useState<string | null>(
    () => props.sharedLink?.code ?? null
  )
  const [justCopied, setJustCopied] = useState(false)
  const lastTriggerRef = useRef(0)
  const timersRef = useRef<number[]>([])
  const product = CLIENT_PRODUCTS[props.target]

  useEffect(() => {
    setManualCommand(commandSessionCache.get(cacheKey) ?? '')
    setJustCopied(false)
  }, [cacheKey])

  useEffect(() => {
    if (props.sharedLink?.code) {
      setLastCode(props.sharedLink.code)
      commandSessionCache.set(
        cacheKey,
        buildInstallShellCommand(
          window.location.origin,
          props.sharedLink.code,
          props.target,
          os
        )
      )
    } else {
      setLastCode(null)
    }
  }, [cacheKey, os, props.sharedLink?.code, props.target])

  useEffect(
    () => () => {
      timersRef.current.forEach((id) => window.clearTimeout(id))
      timersRef.current = []
    },
    []
  )

  const command = prewarmedCommand || manualCommand

  const markCopied = () => {
    setJustCopied(true)
    props.onCopied?.()
    const timerId = window.setTimeout(() => setJustCopied(false), 2400)
    timersRef.current.push(timerId)
  }

  const commandMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post('/api/client_link', {
        target: props.target,
        share: false,
        token_id: props.tokenId,
      })
      return requireServerSuccess(res.data).data as ClientLink
    },
    onSuccess: (link) => {
      props.onLinkResolved?.(link)
      setLastCode(link.code)
      const shell = buildInstallShellCommand(
        window.location.origin,
        link.code,
        props.target,
        os
      )
      commandSessionCache.set(cacheKey, shell)
      setManualCommand(shell)
      void copyToClipboard(shell)
      markCopied()
    },
    onError: (error) => handleServerError(error),
  })

  const handleSwitchOS = (nextOS: InstallerOS) => {
    setOs(nextOS)
    const activeCode = props.sharedLink?.code || lastCode
    if (activeCode) {
      const shell = buildInstallShellCommand(
        window.location.origin,
        activeCode,
        props.target,
        nextOS
      )
      commandSessionCache.set(`${props.target}:${props.tokenId}:${nextOS}`, shell)
      setManualCommand(shell)
    }
  }

  const handleCopyOrGenerate = () => {
    if (command !== '') {
      void copyToClipboard(command)
      markCopied()
      return
    }
    const now = Date.now()
    if (commandMutation.isPending || now - lastTriggerRef.current < 400) return
    lastTriggerRef.current = now
    commandMutation.mutate()
  }

  const osToggle = (
    <div
      role='group'
      aria-label={t('Operating system')}
      className='border-border bg-muted/40 inline-flex rounded-md border p-0.5 text-xs'
    >
      <button
        type='button'
        onClick={() => handleSwitchOS('unix')}
        aria-pressed={os === 'unix'}
        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 transition-colors ${
          os === 'unix'
            ? 'bg-background text-foreground font-medium shadow-xs'
            : 'text-muted-foreground hover:text-foreground'
        }`}
      >
        <Terminal className='size-3 shrink-0 opacity-80' aria-hidden='true' />
        <span>macOS / Linux</span>
      </button>
      <button
        type='button'
        onClick={() => handleSwitchOS('windows')}
        aria-pressed={os === 'windows'}
        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 transition-colors ${
          os === 'windows'
            ? 'bg-background text-foreground font-medium shadow-xs'
            : 'text-muted-foreground hover:text-foreground'
        }`}
      >
        <svg
          aria-hidden='true'
          viewBox='0 0 16 16'
          className='size-3 shrink-0 fill-current opacity-80'
        >
          <path d='M1 2.5 7.2 1.6v5.9H1V2.5zm7.2-1 6.8-1v7H8.2v-6zM1 8.5h6.2v5.9L1 13.5V8.5zm7.2 0H15v7l-6.8-1v-6z' />
        </svg>
        <span>Windows</span>
      </button>
    </div>
  )

  const showSkeleton =
    (commandMutation.isPending || (props.sharedLinkLoading && command === '')) &&
    command === ''

  const outputBlock = (
    <>
      {showSkeleton && (
        <div
          aria-busy='true'
          className='bg-muted/30 flex h-10 items-center rounded-md border px-3'
        >
          <div className='bg-muted h-3.5 w-3/4 animate-pulse rounded' />
        </div>
      )}
      {command !== '' && (
        <div
          className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 transition-colors duration-150 ${
            justCopied
              ? 'border-emerald-500/50 bg-emerald-500/10'
              : 'border-input bg-muted/35'
          }`}
        >
          <Textarea
            readOnly
            value={command}
            rows={1}
            aria-label={t('Install command')}
            className='min-h-0 flex-1 resize-none border-0 bg-transparent px-0 py-1 font-mono text-xs shadow-none focus-visible:ring-0'
          />
          <CopyButton
            value={command}
            variant='ghost'
            size='sm'
            className='h-7 shrink-0 px-2'
          />
        </div>
      )}
    </>
  )

  let primaryActionLabel = t('Generate install command')
  if (command !== '') {
    primaryActionLabel = justCopied
      ? t('Copied — paste in {{shell}}', {
          shell: os === 'windows' ? 'PowerShell' : 'Terminal',
        })
      : t('Copy install command')
  }

  let primaryIcon = <Terminal className='size-4' />
  if (commandMutation.isPending) {
    primaryIcon = <Loader2 className='size-4 animate-spin' />
  } else if (justCopied) {
    primaryIcon = <Check className='size-4' />
  } else if (command !== '') {
    primaryIcon = <Copy className='size-4' />
  }

  const shellName = os === 'windows' ? 'PowerShell' : t('Terminal')

  const quietOsSwitch = (
    <div className='text-muted-foreground inline-flex items-center gap-1.5 text-xs'>
      <span>{os === 'windows' ? 'Windows' : 'macOS / Linux'}</span>
      <span aria-hidden='true' className='opacity-40'>
        ·
      </span>
      <button
        type='button'
        onClick={() => handleSwitchOS(os === 'windows' ? 'unix' : 'windows')}
        className='text-primary hover:underline'
      >
        {os === 'windows'
          ? t('Switch to macOS / Linux')
          : t('Switch to Windows')}
      </button>
    </div>
  )

  if (props.primary) {
    return (
      <div className='space-y-3'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <div className='flex flex-wrap items-center gap-2'>
            <ClientBrandIcon client={props.target} size={18} />
            <span className='text-sm font-semibold tracking-tight'>
              {t('One-step setup for {{product}}', { product })}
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
          {quietOsSwitch}
        </div>

        <ol className='text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs'>
          <li className='inline-flex items-center gap-1.5'>
            <span className='bg-primary/15 text-primary inline-flex size-4 items-center justify-center rounded-full font-mono text-[10px] font-semibold'>
              1
            </span>
            <span>{t('Copy command')}</span>
          </li>
          <li className='inline-flex items-center gap-1.5'>
            <span className='bg-primary/15 text-primary inline-flex size-4 items-center justify-center rounded-full font-mono text-[10px] font-semibold'>
              2
            </span>
            <span>
              {t('Paste & press Enter in {{shell}}', { shell: shellName })}
            </span>
          </li>
          <li className='inline-flex items-center gap-1.5'>
            <span className='bg-primary/15 text-primary inline-flex size-4 items-center justify-center rounded-full font-mono text-[10px] font-semibold'>
              3
            </span>
            <span>{t('Done — start chatting')}</span>
          </li>
        </ol>

        <div className='flex flex-col gap-2 sm:flex-row sm:items-center'>
          <div className='min-w-0 flex-1'>{outputBlock}</div>
          <Button
            onClick={handleCopyOrGenerate}
            disabled={commandMutation.isPending}
            className='shrink-0 transition-transform duration-100 active:scale-[0.97] motion-reduce:transform-none'
          >
            {primaryIcon}
            {primaryActionLabel}
          </Button>
        </div>
      </div>
    )
  }

  if (props.embedded) {
    return (
      <div className='space-y-3 px-4 py-3.5'>
        <div className='flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between'>
          <div className='flex min-w-0 items-start gap-2.5'>
            <Terminal
              className='text-muted-foreground mt-0.5 size-4 shrink-0'
              aria-hidden='true'
            />
            <div className='min-w-0 space-y-0.5'>
              <div className='flex flex-wrap items-center gap-2 text-sm font-medium'>
                <span>{t('One-step install (no AI needed)')}</span>
                {osToggle}
              </div>
              <p className='text-muted-foreground text-xs leading-relaxed'>
                {t(
                  'Copy this command and run it in Terminal on your computer. It backs up and merges the config itself.'
                )}
              </p>
            </div>
          </div>
          <Button
            variant='outline'
            size='sm'
            onClick={handleCopyOrGenerate}
            disabled={commandMutation.isPending}
            className='h-8 shrink-0 text-xs'
          >
            {justCopied ? (
              <Check className='size-3.5' aria-hidden='true' />
            ) : (
              <Terminal className='size-3.5' aria-hidden='true' />
            )}
            {primaryActionLabel}
          </Button>
        </div>
        {outputBlock}
      </div>
    )
  }

  return (
    <Card>
      <CardHeader>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <CardTitle>{t('One-step install (no AI needed)')}</CardTitle>
          {osToggle}
        </div>
        <CardDescription>
          {t(
            'Copy this command and run it in Terminal on your computer. It backs up and merges the config itself.'
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className='space-y-3'>
        <Button
          variant='outline'
          onClick={handleCopyOrGenerate}
          disabled={commandMutation.isPending}
        >
          <Terminal />
          {primaryActionLabel}
        </Button>
        {outputBlock}
      </CardContent>
    </Card>
  )
}

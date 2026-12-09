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
import { Check, Terminal } from 'lucide-react'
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

import type { ClientTarget } from '../api'
import { CLIENT_PRODUCTS } from '../lib/prompt'
import { ClientBrandIcon } from './client-brand-icon'

type InstallerOS = 'unix' | 'windows'

type TerminalInstallCardProps = {
  target: ClientTarget
  tokenId: number
  embedded?: boolean
  primary?: boolean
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
  const [command, setCommand] = useState(
    () => commandSessionCache.get(cacheKey) ?? ''
  )
  const [lastCode, setLastCode] = useState<string | null>(null)
  const [impactActive, setImpactActive] = useState(false)
  const [justCopied, setJustCopied] = useState(false)
  const lastTriggerRef = useRef(0)
  const timersRef = useRef<number[]>([])
  const product = CLIENT_PRODUCTS[props.target]

  useEffect(() => {
    setCommand(commandSessionCache.get(cacheKey) ?? '')
    setImpactActive(false)
    setJustCopied(false)
  }, [cacheKey])

  useEffect(() => {
    setLastCode(null)
  }, [props.target, props.tokenId])

  useEffect(
    () => () => {
      timersRef.current.forEach((id) => window.clearTimeout(id))
      timersRef.current = []
    },
    []
  )

  const commandMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post('/api/client_link', {
        target: props.target,
        share: false,
        token_id: props.tokenId,
      })
      return requireServerSuccess(res.data).data.code as string
    },
    onSuccess: (code) => {
      setLastCode(code)
      const shell = buildInstallShellCommand(
        window.location.origin,
        code,
        props.target,
        os
      )
      commandSessionCache.set(cacheKey, shell)
      void copyToClipboard(shell)
      const t1 = window.setTimeout(() => {
        setCommand(shell)
        setImpactActive(true)
        setJustCopied(true)
        const t2 = window.setTimeout(() => setImpactActive(false), 260)
        const t3 = window.setTimeout(() => setJustCopied(false), 2600)
        timersRef.current.push(t2, t3)
      }, 75)
      timersRef.current.push(t1)
    },
    onError: (error) => handleServerError(error),
  })

  const handleSwitchOS = (nextOS: InstallerOS) => {
    setOs(nextOS)
    if (lastCode) {
      const shell = buildInstallShellCommand(
        window.location.origin,
        lastCode,
        props.target,
        nextOS
      )
      commandSessionCache.set(`${props.target}:${props.tokenId}:${nextOS}`, shell)
      setCommand(shell)
    }
  }

  const handleGenerateCommand = () => {
    const now = Date.now()
    if (commandMutation.isPending || now - lastTriggerRef.current < 600) return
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

  const outputBlock = (
    <>
      {commandMutation.isPending && (
        <div
          aria-busy='true'
          className='bg-muted/30 space-y-2 rounded-md border p-3'
        >
          <div className='bg-muted h-3.5 w-4/5 animate-pulse rounded' />
          <div className='bg-muted h-3.5 w-2/5 animate-pulse rounded' />
        </div>
      )}
      {!commandMutation.isPending && command !== '' && (
        <div
          className={`flex items-start gap-2 rounded-lg p-1.5 transition-all duration-200 motion-reduce:transition-none ${
            impactActive
              ? 'scale-[1.005] bg-emerald-500/10 ring-2 ring-emerald-500/70'
              : 'bg-transparent ring-0'
          }`}
        >
          <Textarea
            readOnly
            value={command}
            rows={2}
            aria-label={t('Install command')}
            className='font-mono text-xs'
          />
          <CopyButton value={command} variant='outline' />
        </div>
      )}
    </>
  )

  if (props.primary) {
    return (
      <div className='space-y-3'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <div className='flex flex-wrap items-center gap-2'>
            <ClientBrandIcon client={props.target} size={18} />
            <span className='text-sm font-semibold tracking-tight'>
              {product} · {t('One-step auto-setup & self-heal')}
            </span>
            <Badge
              variant='secondary'
              className='h-5 px-1.5 font-normal text-[11px]'
            >
              {t('Auto-backup · Auto-fix · 2s live check')}
            </Badge>
          </div>
          {osToggle}
        </div>
        <p className='text-muted-foreground text-xs leading-relaxed'>
          {t(
            'Run one command in {{shell}} to back up old configs, fix protocol/URL conflicts for {{product}}, and run a 2-second live connectivity check automatically.',
            {
              shell: os === 'windows' ? 'PowerShell' : 'Terminal',
              product,
            }
          )}
        </p>
        <div className='flex flex-wrap items-center gap-2.5'>
          <Button
            onClick={handleGenerateCommand}
            disabled={commandMutation.isPending}
            className='transition-transform duration-100 active:scale-[0.97] motion-reduce:transform-none'
          >
            <Terminal />
            {t('Generate install command')}
          </Button>
          {justCopied && (
            <span className='inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-700 transition-opacity duration-200 dark:text-emerald-400'>
              <Check className='size-3.5' />
              {t('Generated & copied — run in {{shell}}', {
                shell: os === 'windows' ? 'PowerShell' : 'Terminal',
              })}
            </span>
          )}
        </div>
        {outputBlock}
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
          <div className='flex shrink-0 items-center gap-2'>
            {justCopied && (
              <span className='inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400'>
                <Check className='size-3' />
                {t('Copied')}
              </span>
            )}
            <Button
              variant='outline'
              size='sm'
              onClick={handleGenerateCommand}
              disabled={commandMutation.isPending}
              className='h-8 text-xs'
            >
              <Terminal className='size-3.5' aria-hidden='true' />
              {t('Generate install command')}
            </Button>
          </div>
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
        <div className='flex flex-wrap items-center gap-2'>
          <Button
            variant='outline'
            onClick={handleGenerateCommand}
            disabled={commandMutation.isPending}
            className='transition-transform duration-100 active:scale-[0.97] motion-reduce:transform-none'
          >
            <Terminal />
            {t('Generate install command')}
          </Button>
          {justCopied && (
            <span className='inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400'>
              <Check className='size-3' />
              {t('Copied')}
            </span>
          )}
        </div>
        {outputBlock}
      </CardContent>
    </Card>
  )
}

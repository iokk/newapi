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

import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { handleServerError } from '@/lib/handle-server-error'

import { createClientLink, type ClientLink, type ClientTarget } from '../api'

type InstallerOS = 'unix' | 'windows'

type TerminalInstallCardProps = {
  target: ClientTarget
  tokenId: number
  embedded?: boolean
  sharedLink?: ClientLink | null
  sharedLinkLoading?: boolean
  onLinkResolved?: (link: ClientLink) => void
  onCopied?: () => void
}

function detectDefaultOS(
  platform = typeof navigator !== 'undefined' ? (navigator.platform ?? '') : '',
  userAgent = typeof navigator !== 'undefined'
    ? (navigator.userAgent ?? '')
    : ''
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

// Deterministic one-step domain-only installer + 2s live doctor for developers (embedded in developer drawer).
export function TerminalInstallCard(props: TerminalInstallCardProps) {
  const { t } = useTranslation()
  const { copyToClipboard } = useCopyToClipboard()
  const [os, setOs] = useState<InstallerOS>(() => detectDefaultOS())
  const [justCopied, setJustCopied] = useState(false)
  const lastTriggerRef = useRef(0)
  const timersRef = useRef<number[]>([])

  const command = props.sharedLink?.code
    ? buildInstallShellCommand(
        window.location.origin,
        props.sharedLink.code,
        props.target,
        os
      )
    : ''

  useEffect(() => {
    setJustCopied(false)
  }, [props.target, props.tokenId, os])

  useEffect(
    () => () => {
      timersRef.current.forEach((id) => window.clearTimeout(id))
      timersRef.current = []
    },
    []
  )

  const markCopied = () => {
    setJustCopied(true)
    props.onCopied?.()
    const timerId = window.setTimeout(() => setJustCopied(false), 2400)
    timersRef.current.push(timerId)
  }

  const commandMutation = useMutation({
    mutationFn: () => createClientLink(props.target, false, props.tokenId),
    onSuccess: (link) => {
      props.onLinkResolved?.(link)
      const shell = buildInstallShellCommand(
        window.location.origin,
        link.code,
        props.target,
        os
      )
      void copyToClipboard(shell)
      markCopied()
    },
    onError: (error) => handleServerError(error),
  })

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

  const showSkeleton =
    (commandMutation.isPending || (props.sharedLinkLoading && command === '')) &&
    command === ''

  let actionLabel = t('Generate install command')
  if (command !== '') {
    actionLabel = justCopied
      ? t('Copied — paste in {{shell}}', {
          shell: os === 'windows' ? 'PowerShell' : 'Terminal',
        })
      : t('Copy install command')
  }

  let actionIcon = <Terminal className='size-3.5' aria-hidden='true' />
  if (commandMutation.isPending) {
    actionIcon = <Loader2 className='size-3.5 animate-spin' aria-hidden='true' />
  } else if (justCopied) {
    actionIcon = <Check className='size-3.5' aria-hidden='true' />
  } else if (command !== '') {
    actionIcon = <Copy className='size-3.5' aria-hidden='true' />
  }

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
              <div
                role='group'
                aria-label={t('Operating system')}
                className='border-border bg-muted/40 inline-flex rounded-md border p-0.5 text-xs'
              >
                <button
                  type='button'
                  onClick={() => setOs('unix')}
                  aria-pressed={os === 'unix'}
                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 transition-colors ${
                    os === 'unix'
                      ? 'bg-background text-foreground font-medium shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Terminal
                    className='size-3 shrink-0 opacity-80'
                    aria-hidden='true'
                  />
                  <span>macOS / Linux</span>
                </button>
                <button
                  type='button'
                  onClick={() => setOs('windows')}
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
            </div>
            <p className='text-muted-foreground text-xs leading-relaxed'>
              {t(
                'Copy this command and run it in Terminal on your computer. It backs up and merges only entries belonging to this site.'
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
          {actionIcon}
          {actionLabel}
        </Button>
      </div>

      {showSkeleton && (
        <div
          aria-busy='true'
          className='bg-muted/30 flex h-9 items-center rounded-md border px-3'
        >
          <div className='bg-muted h-3.5 w-3/4 animate-pulse rounded' />
        </div>
      )}
      {command !== '' && (
        <div
          className={`flex items-center rounded-lg border px-2.5 py-1 transition-colors duration-150 ${
            justCopied
              ? 'border-emerald-500/50 bg-emerald-500/10'
              : 'border-input bg-muted/30'
          }`}
        >
          <Textarea
            readOnly
            value={command}
            rows={1}
            aria-label={t('Install command')}
            className='min-h-0 flex-1 resize-none border-0 bg-transparent px-0 py-1 font-mono text-xs shadow-none focus-visible:ring-0'
          />
        </div>
      )}
    </div>
  )
}

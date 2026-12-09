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

type TerminalInstallCardProps = {
  target: ClientTarget
  tokenId: number
  embedded?: boolean // CUSTOM(brand): render as a compact hairline row inside the unified secondary list
}

const commandSessionCache = new Map<string, string>()

// One-step terminal install: the command downloads the server-rendered script
// and runs it, so no AI client is needed and the key never leaves the machine.
export function TerminalInstallCard(props: TerminalInstallCardProps) {
  const { t } = useTranslation()
  const { copyToClipboard } = useCopyToClipboard()
  const cacheKey = `${props.target}:${props.tokenId}`
  const [command, setCommand] = useState(() => commandSessionCache.get(cacheKey) ?? '')
  const [impactActive, setImpactActive] = useState(false)
  const [justCopied, setJustCopied] = useState(false)
  const lastTriggerRef = useRef(0)
  const timersRef = useRef<number[]>([])

  useEffect(() => {
    setCommand(commandSessionCache.get(cacheKey) ?? '')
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

  const commandMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post('/api/client_link', {
        target: props.target,
        share: false,
        token_id: props.tokenId,
      })
      return requireServerSuccess(res.data).data.code
    },
    onSuccess: (code) => {
      const file = props.target === 'workbuddy' ? 'install.sh' : 'install.ps1'
      const shell =
        props.target === 'workbuddy'
          ? `bash <(curl -sS ${window.location.origin}/i/${code}/${file})`
          : `iex (irm ${window.location.origin}/i/${code}/${file})`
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

  if (props.target !== 'workbuddy') return null

  const handleGenerateCommand = () => {
    const now = Date.now()
    if (commandMutation.isPending || now - lastTriggerRef.current < 600) return
    lastTriggerRef.current = now
    commandMutation.mutate()
  }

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
              <div className='text-sm font-medium'>
                {t('One-step install (no AI needed)')}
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
        <CardTitle>{t('One-step install (no AI needed)')}</CardTitle>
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

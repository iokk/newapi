/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/
import { useMutation } from '@tanstack/react-query'
import { ChevronDown, Code2, KeyRound, Loader2 } from 'lucide-react'
import { useState } from 'react'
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
import type { ClientTarget } from '@/features/client-config/api'
import { useStatus } from '@/hooks/use-status'
import { api } from '@/lib/api'
import { handleServerError } from '@/lib/handle-server-error'
import { createServerError } from '@/lib/server-error-message'
import { cn } from '@/lib/utils'

import { resolveBrandApiBaseUrl } from './api-base'

async function fetchClientSnippetApiKey(
  target: ClientTarget,
  tokenId: number
): Promise<string> {
  const res = await api.get('/api/client_link/download', {
    params: { target, token_id: tokenId },
    responseType: 'blob',
  })
  const parsed: unknown = JSON.parse(await (res.data as Blob).text())
  if (
    parsed &&
    typeof parsed === 'object' &&
    !Array.isArray(parsed) &&
    (parsed as { success?: boolean }).success === false
  ) {
    throw createServerError(parsed)
  }
  if (Array.isArray(parsed)) {
    const firstKey = (parsed[0] as { apiKey?: unknown } | undefined)?.apiKey
    if (typeof firstKey === 'string' && firstKey !== '') return firstKey
  } else if (parsed && typeof parsed === 'object') {
    const apiKey = (parsed as { api_key?: unknown }).api_key
    if (typeof apiKey === 'string' && apiKey !== '') return apiKey
  }
  throw new Error('Client config has no API key')
}

function buildManualSnippet(
  target: ClientTarget,
  apiBase: string,
  apiKey: string
): { filePath: string; content: string } {
  switch (target) {
    case 'claude':
      return {
        filePath: '~/.claude/settings.json',
        content: JSON.stringify(
          {
            env: {
              ANTHROPIC_BASE_URL: apiBase,
              ANTHROPIC_AUTH_TOKEN: apiKey,
              ANTHROPIC_MODEL: 'claude-opus-5-5',
            },
          },
          null,
          2
        ),
      }
    case 'codex':
      return {
        filePath: '~/.codex/config.toml',
        content: [
          'model_provider = "bozzii"',
          'model = "gpt-6.2-sol"',
          '',
          '[model_providers.bozzii]',
          'name = "bozzii"',
          `base_url = "${apiBase}/v1"`,
          'wire_api = "responses"',
          `experimental_bearer_token = "${apiKey}"`,
        ].join('\n'),
      }
    case 'dsh':
      return {
        filePath: '~/.dsh/.credentials.yaml & cordis.patch.yml',
        content: [
          '# ~/.dsh/.credentials.yaml',
          'version: 1',
          'refs:',
          `  BOZZII_API_KEY: "${apiKey}"`,
          '',
          '# cordis.patch.yml (under id: llm-pi-ai -> config.providers)',
          'bozzii:',
          '  api: openai-responses',
          `  baseUrl: "${apiBase}/v1"`,
          '  apiKey: "${BOZZII_API_KEY}"',
        ].join('\n'),
      }
    case 'workbuddy':
      return {
        filePath: '~/.workbuddy/models.json',
        content: JSON.stringify(
          [
            {
              id: 'deepseek-v4.1-flash',
              name: 'DeepSeek V4.1 Flash',
              url: `${apiBase}/v1/chat/completions`,
              apiKey,
            },
          ],
          null,
          2
        ),
      }
  }
}

/**
 * Collapsible inline manual configuration card for developers who prefer
 * inspecting or pasting ~/.claude/settings.json, ~/.codex/config.toml,
 * ~/.dsh YAML, or ~/.workbuddy/models.json directly.
 */
export function BrandManualConfigCard(props: {
  target: ClientTarget
  tokenId: number
  embedded?: boolean
}) {
  const { t } = useTranslation()
  const { status } = useStatus()
  const [expanded, setExpanded] = useState(false)
  const [loadedKey, setLoadedKey] = useState<string | null>(null)

  const apiBase = resolveBrandApiBaseUrl(status)
  const snippet = buildManualSnippet(
    props.target,
    apiBase,
    loadedKey || 'sk-your-api-key'
  )

  const keyMutation = useMutation({
    mutationFn: () => fetchClientSnippetApiKey(props.target, props.tokenId),
    onSuccess: (key) => setLoadedKey(key),
    onError: (error) => handleServerError(error),
  })

  const expandedContent = (
    <div className='space-y-3'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <code className='bg-muted text-foreground rounded px-2 py-0.5 font-mono text-xs'>
          {snippet.filePath}
        </code>
        <div className='flex items-center gap-2'>
          <Button
            type='button'
            variant='outline'
            size='sm'
            onClick={() => keyMutation.mutate()}
            disabled={keyMutation.isPending}
            className='h-8 text-xs'
          >
            {keyMutation.isPending ? (
              <Loader2 className='size-3.5 animate-spin' />
            ) : (
              <KeyRound className='size-3.5' aria-hidden='true' />
            )}
            {loadedKey ? t('Refresh API key') : t('Fill my API key')}
          </Button>
          <CopyButton value={snippet.content} variant='outline' size='sm' />
        </div>
      </div>
      <pre className='bg-muted/40 text-foreground overflow-x-auto rounded-lg border p-3 font-mono text-xs leading-relaxed'>
        <code>{snippet.content}</code>
      </pre>
    </div>
  )

  if (props.embedded) {
    return (
      <div className='space-y-3 px-4 py-3.5'>
        <div className='flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between'>
          <div className='flex min-w-0 items-start gap-2.5'>
            <Code2
              className='text-muted-foreground mt-0.5 size-4 shrink-0'
              aria-hidden='true'
            />
            <div className='min-w-0 space-y-0.5'>
              <div className='text-sm font-medium'>
                {t('Manual configuration snippet')}
              </div>
              <p className='text-muted-foreground text-xs leading-relaxed'>
                {t('Prefer editing config files directly? View {{path}}.', {
                  path: snippet.filePath,
                })}
              </p>
            </div>
          </div>
          <Button
            type='button'
            variant='outline'
            size='sm'
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className='h-8 shrink-0 text-xs'
          >
            <span>{expanded ? t('Hide snippet') : t('View snippet')}</span>
            <ChevronDown
              className={cn(
                'size-3.5 transition-transform',
                expanded && 'rotate-180'
              )}
              aria-hidden='true'
            />
          </Button>
        </div>
        {expanded && expandedContent}
      </div>
    )
  }

  return (
    <Card className='lg:col-span-2'>
      <CardHeader className='flex flex-row items-center justify-between gap-3 space-y-0'>
        <div className='space-y-1'>
          <CardTitle className='flex items-center gap-2 text-base'>
            <Code2 className='size-4' aria-hidden='true' />
            {t('Manual configuration snippet')}
          </CardTitle>
          <CardDescription>
            {t('Prefer editing config files directly? View {{path}}.', {
              path: snippet.filePath,
            })}
          </CardDescription>
        </div>
        <Button
          type='button'
          variant='outline'
          size='sm'
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
        >
          <span>{expanded ? t('Hide snippet') : t('View snippet')}</span>
          <ChevronDown
            className={cn(
              'size-3.5 transition-transform',
              expanded && 'rotate-180'
            )}
            aria-hidden='true'
          />
        </Button>
      </CardHeader>

      {expanded && <CardContent>{expandedContent}</CardContent>}
    </Card>
  )
}

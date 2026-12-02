/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/
import type { TFunction } from 'i18next'

import type { ClientTarget } from '@/features/client-config/api'

export interface BrandDownloadMeta {
  description: string
  targetPath?: string
}

/**
 * Target-specific download copy clarifying which files are direct drop-in
 * client configs vs credential/endpoint reference JSONs.
 */
export function getBrandDownloadMeta(
  target: ClientTarget,
  t: TFunction
): BrandDownloadMeta {
  switch (target) {
    case 'workbuddy':
      return {
        description: t(
          'Downloads models.json for direct placement into ~/.workbuddy/models.json (or ~/.workbuddy-ai/models.json). Merge with existing entries if you use other providers.'
        ),
        targetPath: '~/.workbuddy/models.json',
      }
    case 'dsh':
      return {
        description: t(
          'Downloads a reference bundle (dsh.json containing your key and providers YAML) — not a direct drop-in file. Use the Setup Prompt above or copy the manual YAML snippet.'
        ),
      }
    case 'claude':
      return {
        description: t(
          'Downloads a reference JSON (claude-code.json containing api_key, base_url, and model IDs) for CC Switch or manual setup — not a direct drop-in ~/.claude/settings.json.'
        ),
      }
    case 'codex':
      return {
        description: t(
          'Downloads a reference JSON (codex.json containing api_key, base_url, and model IDs) for CC Switch or manual setup — not a direct drop-in ~/.codex/config.toml.'
        ),
      }
  }
}

const PREFERRED_CC_SWITCH_MODELS: Record<
  'claude' | 'codex' | 'gemini',
  readonly string[]
> = {
  claude: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  codex: ['gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-5.4'],
  gemini: ['gemini-4-argon', 'gemini-3.8-flash'],
}

function pickFirstMatching(
  models: string[],
  preferred: readonly string[],
  predicate: (m: string) => boolean
): string {
  const byLower = new Map(models.map((m) => [m.toLowerCase(), m]))
  for (const candidate of preferred) {
    const found = byLower.get(candidate.toLowerCase())
    if (found) return found
  }
  return models.find(predicate) ?? ''
}

/**
 * Choose flagship default models for CC Switch import so users do not have to
 * manually pick 1-4 model dropdowns when opening the dialog.
 */
export function pickDefaultCCSwitchModels(
  app: 'claude' | 'codex' | 'gemini',
  availableModels: string[]
): Record<string, string> {
  if (!Array.isArray(availableModels) || availableModels.length === 0) {
    return {}
  }

  if (app === 'claude') {
    const primary =
      pickFirstMatching(availableModels, PREFERRED_CC_SWITCH_MODELS.claude, (m) =>
        m.toLowerCase().startsWith('claude-')
      ) || availableModels[0]
    const opusModel = pickFirstMatching(
      availableModels,
      ['claude-opus-5-5'],
      (m) => m.toLowerCase().startsWith('claude-opus-')
    )
    const sonnetModel = pickFirstMatching(
      availableModels,
      ['claude-sonnet-5-5'],
      (m) => m.toLowerCase().startsWith('claude-sonnet-')
    )
    const haikuModel = pickFirstMatching(
      availableModels,
      ['claude-haiku-5-5'],
      (m) => m.toLowerCase().startsWith('claude-haiku-')
    )
    const result: Record<string, string> = { model: primary }
    if (opusModel) result.opusModel = opusModel
    if (sonnetModel) result.sonnetModel = sonnetModel
    if (haikuModel) result.haikuModel = haikuModel
    return result
  }

  if (app === 'codex') {
    const primary =
      pickFirstMatching(availableModels, PREFERRED_CC_SWITCH_MODELS.codex, (m) => {
        const lower = m.toLowerCase()
        return lower.startsWith('gpt-') && !lower.startsWith('gpt-image-')
      }) || availableModels[0]
    return { model: primary }
  }

  const primary =
    pickFirstMatching(availableModels, PREFERRED_CC_SWITCH_MODELS.gemini, (m) => {
      const lower = m.toLowerCase()
      return lower.startsWith('gemini-') && !lower.includes('banana')
    }) || availableModels[0]
  return { model: primary }
}

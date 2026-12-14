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
import type { TFunction } from 'i18next'

import type { ClientTarget } from '../api'

export const CLIENT_PRODUCTS: Record<ClientTarget, string> = {
  workbuddy: 'WorkBuddy',
  dsh: 'DeepSeek Harness',
  claude: 'Claude Code',
  codex: 'Codex',
}

export function isClientTarget(value: unknown): value is ClientTarget {
  return (
    value === 'workbuddy' ||
    value === 'dsh' ||
    value === 'claude' ||
    value === 'codex'
  )
}

// The sentence the user pastes into the AI client; the guide URL carries everything else.
export function buildClientPrompt(
  t: TFunction,
  target: ClientTarget,
  guideUrl: string,
  siteName: string
): string {
  return t(
    'Please open {{url}} and follow its steps to set up the {{name}} models in {{product}} on my computer.',
    {
      url: guideUrl,
      name: siteName,
      product: CLIENT_PRODUCTS[target],
      // The text is pasted as plain text, so the URL must not be HTML-escaped.
      interpolation: { escapeValue: false },
    }
  )
}

export function buildClientRefreshPrompt(
  t: TFunction,
  target: ClientTarget,
  guideUrl: string,
  siteName: string
): string {
  return t(
    'Please open {{url}} and refresh the {{name}} model list in {{product}} on my computer to the latest version while keeping my other providers intact.',
    {
      url: guideUrl,
      name: siteName,
      product: CLIENT_PRODUCTS[target],
      interpolation: { escapeValue: false },
    }
  )
}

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
import { getLobeIcon } from '@/lib/lobe-icon'
import { cn } from '@/lib/utils'

import type { ClientTarget } from '../api'

export type UnifiedClientId = ClientTarget | 'cursor' | 'cherry-studio'

const CLIENT_ICON_NAMES: Record<UnifiedClientId, string> = {
  workbuddy: 'CodeBuddy.Color',
  claude: 'ClaudeCode.Color',
  cursor: 'Cursor',
  codex: 'Codex.Color',
  'cherry-studio': 'CherryStudio.Color',
  dsh: 'DeepSeek.Color',
}

export function ClientBrandIcon({
  client,
  size = 16,
  active = true,
  className,
}: {
  client: UnifiedClientId
  size?: number
  active?: boolean
  className?: string
}) {
  return (
    <span
      aria-hidden='true'
      data-client-icon={client}
      className={cn(
        'inline-flex shrink-0 items-center justify-center transition-opacity duration-150',
        active ? 'opacity-100' : 'opacity-70 group-hover/tab:opacity-100',
        className
      )}
    >
      {getLobeIcon(CLIENT_ICON_NAMES[client], size)}
    </span>
  )
}

/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/
import type { TFunction } from 'i18next'
import {
  Activity,
  FileText,
  FlaskConical,
  Headset,
  Key,
  Plug,
  Settings,
  ShieldCheck,
  User,
  Wallet,
} from 'lucide-react'

import { QUICK_CONNECT_URL, XSEEK_AGENT_URL } from '@/branding/brand-links'
import type {
  NavChatPresets,
  NavGroup,
  NavItem,
  NavLink,
  ResolvedSidebarView,
  TopNavLink,
} from '@/components/layout/types'

export const USER_SETTINGS_PATHS = ['/profile', '/security'] as const

export const USER_SETTINGS_VIEW_ID = 'user-settings'

const USER_SETTINGS_PATH_PATTERN = /^\/(profile|security)(\/|$)/

const ROOT_VIEW_KEY = '__root'

export function isUserSettingsPath(pathname: string): boolean {
  return USER_SETTINGS_PATH_PATTERN.test(pathname)
}

function collectVisibleUrls(rootNavGroups: NavGroup[]): Set<string> {
  const urls = new Set<string>()
  for (const group of rootNavGroups) {
    for (const item of group.items) {
      if ('url' in item && item.url) {
        urls.add(item.url)
      } else if ('items' in item && item.items) {
        for (const subItem of item.items) {
          if (subItem.url) urls.add(subItem.url)
        }
      }
    }
  }
  return urls
}

function findChatPresetsItem(
  rootNavGroups: NavGroup[]
): NavChatPresets | undefined {
  for (const group of rootNavGroups) {
    for (const item of group.items) {
      if ('type' in item && item.type === 'chat-presets') {
        return item
      }
    }
  }
  return undefined
}

function pickVisibleLinks(
  items: NavLink[],
  visibleUrls: Set<string>
): NavLink[] {
  return items.filter(
    (item) => typeof item.url === 'string' && visibleUrls.has(item.url)
  )
}

export function resolveUserSidebarView(
  pathname: string,
  rootNavGroups: NavGroup[],
  isAdmin: boolean,
  t: TFunction
): ResolvedSidebarView | null {
  // Admins keep all upstream menus flat on the left sidebar for fast ops access.
  if (isAdmin) return null

  const visibleUrls = collectVisibleUrls(rootNavGroups)

  // Settings & Support drill-in view (shared by normal users and admins)
  if (isUserSettingsPath(pathname)) {
    const settingsNavGroups: NavGroup[] = [
      {
        id: 'user-account',
        title: t('Account & Security'),
        items: pickVisibleLinks(
          [
            {
              title: t('Profile'),
              url: '/profile',
              icon: User,
            },
            {
              title: t('Security & Access'),
              url: '/security',
              icon: ShieldCheck,
            },
          ],
          visibleUrls
        ),
      },
      {
        id: 'user-support',
        title: t('Support'),
        items: pickVisibleLinks(
          [
            {
              title: t('Contact Support'),
              url: '/contact',
              icon: Headset,
            },
          ],
          visibleUrls
        ),
      },
    ].filter((group) => group.items.length > 0)

    return {
      key: USER_SETTINGS_VIEW_ID,
      view: {
        id: USER_SETTINGS_VIEW_ID,
        pathPattern: USER_SETTINGS_PATH_PATTERN,
        parent: {
          to: '/dashboard/overview',
          label: 'Back to Workspace',
        },
        getNavGroups: () => settingsNavGroups,
      },
      navGroups: settingsNavGroups,
    }
  }

  const workspaceItems: NavItem[] = pickVisibleLinks(
    [
      {
        title: t('Overview'),
        url: '/dashboard/overview',
        activeUrls: ['/dashboard/models', '/dashboard/flow', '/dashboard/users'],
        icon: Activity,
      },
      {
        title: t('API Keys'),
        url: '/keys',
        icon: Key,
      },
      {
        title: t('Client Setup'),
        url: '/client-config',
        icon: Plug,
      },
      {
        title: t('Usage Logs'),
        url: '/usage-logs/common',
        activeUrls: [
          '/usage-logs/task',
          '/usage-logs/drawing',
          '/usage-logs/audit',
        ],
        icon: FileText,
      },
      {
        title: t('Wallet'),
        url: '/wallet',
        icon: Wallet,
      },
      {
        title: t('Playground'),
        url: '/playground',
        icon: FlaskConical,
      },
    ],
    visibleUrls
  )

  const chatPresetsItem = findChatPresetsItem(rootNavGroups)
  if (chatPresetsItem) {
    workspaceItems.push(chatPresetsItem)
  }

  const firstVisibleSettingsUrl = USER_SETTINGS_PATHS.find((path) =>
    visibleUrls.has(path)
  )
  if (firstVisibleSettingsUrl) {
    workspaceItems.push({
      title: t('Settings'),
      url: firstVisibleSettingsUrl,
      activeUrls: [...USER_SETTINGS_PATHS],
      icon: Settings,
    })
  }

  if (visibleUrls.has('/contact')) {
    workspaceItems.push({
      title: t('Contact Support'),
      url: '/contact',
      icon: Headset,
    })
  }

  const navGroups: NavGroup[] = []
  if (workspaceItems.length > 0) {
    navGroups.push({
      id: 'workspace',
      title: t('Workspace'),
      items: workspaceItems,
    })
  }

  return {
    key: ROOT_VIEW_KEY,
    view: null,
    navGroups,
  }
}

export function getSearchableNavGroups(rootNavGroups: NavGroup[]): NavGroup[] {
  return rootNavGroups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) => !('external' in item && item.external === true)
      ),
    }))
    .filter((group) => group.items.length > 0)
}

const CONSOLE_TOP_NAV_DENY_HREFS = new Set<string>([
  '/',
  '/dashboard',
  '/dashboard/overview',
  '/about',
  QUICK_CONNECT_URL,
])

/**
 * Declutter authenticated console TopNav to OpenRouter-style essentials:
 * Pricing, Docs, and XSEEK Agent (single unique entry; no Home/Console/About noise).
 */
export function filterConsoleTopNavLinks(links: TopNavLink[]): TopNavLink[] {
  const filtered = links.filter((link) => {
    if (link.href === XSEEK_AGENT_URL) return true
    if (CONSOLE_TOP_NAV_DENY_HREFS.has(link.href)) return false
    return true
  })
  return filtered.length > 0 ? filtered : links
}

import type { TFunction } from 'i18next'
import { describe, expect, it } from 'vitest'

import { QUICK_CONNECT_URL, XSEEK_AGENT_URL } from '@/branding/brand-links'
import {
  ADMIN_CONSOLE_VIEW_ID,
  filterConsoleTopNavLinks,
  getSearchableNavGroups,
  isAdminConsolePath,
  isUserSettingsPath,
  resolveUserSidebarView,
  USER_SETTINGS_PATHS,
  USER_SETTINGS_VIEW_ID,
} from '@/branding/user-shell'
import type { NavGroup, TopNavLink } from '@/components/layout/types'

const identityT = ((key: string) => key) as unknown as TFunction

function createFullUserRootNavGroups(options?: {
  hideWallet?: boolean
  hideProfile?: boolean
  hideSecurity?: boolean
  hideClientConfig?: boolean
  hideContact?: boolean
}): NavGroup[] {
  const personalItems = [
    ...(options?.hideWallet ? [] : [{ title: 'Wallet', url: '/wallet' }]),
    ...(options?.hideProfile ? [] : [{ title: 'Profile', url: '/profile' }]),
    ...(options?.hideSecurity
      ? []
      : [{ title: 'Security & Access', url: '/security' }]),
  ]

  const generalItems = [
    { title: 'Overview', url: '/dashboard/overview' },
    { title: 'Dashboard', url: '/dashboard/models' },
    { title: 'API Keys', url: '/keys' },
    ...(options?.hideClientConfig
      ? []
      : [{ title: 'Client Setup', url: '/client-config' }]),
    {
      title: 'Quick Connect Guide',
      url: QUICK_CONNECT_URL,
      external: true,
    },
    { title: 'Usage Logs', url: '/usage-logs/common' },
    { title: 'Audit Logs', url: '/usage-logs/audit' },
    {
      title: 'Task Logs',
      url: '/usage-logs/task',
      activeUrls: ['/usage-logs/drawing'],
    },
  ]

  const supportItems = options?.hideContact
    ? []
    : [{ title: 'Contact Support', url: '/contact' }]

  return [
    {
      id: 'chat',
      title: 'Chat',
      items: [
        {
          title: 'XSEEK Agent',
          url: XSEEK_AGENT_URL,
          external: true,
        },
        { title: 'Playground', url: '/playground' },
        { title: 'Chat', type: 'chat-presets' },
      ],
    },
    {
      id: 'general',
      title: 'General',
      items: generalItems,
    },
    ...(personalItems.length > 0
      ? [{ id: 'personal', title: 'Personal', items: personalItems }]
      : []),
    ...(supportItems.length > 0
      ? [{ id: 'support', title: 'Support', items: supportItems }]
      : []),
  ]
}

describe('user-shell', () => {
  it('detects user settings paths and ignores non-settings routes', () => {
    for (const path of USER_SETTINGS_PATHS) {
      expect(isUserSettingsPath(path)).toBe(true)
      expect(isUserSettingsPath(`${path}/detail`)).toBe(true)
    }
    expect(isUserSettingsPath('/dashboard/overview')).toBe(false)
    expect(isUserSettingsPath('/profile-other')).toBe(false)
    expect(isUserSettingsPath('/keys')).toBe(false)
  })

  it('builds unified workspace + compact Admin entry (with System Settings badge) for admin users on /dashboard/overview', () => {
    const adminGroup: NavGroup = {
      id: 'admin',
      title: 'Admin',
      items: [
        { title: 'Channels', url: '/channels' },
        { title: 'Users', url: '/users' },
        {
          title: 'System Settings',
          url: '/system-settings/site',
          badge: '2',
        },
      ],
    }
    const rootGroups = [...createFullUserRootNavGroups(), adminGroup]
    const resolved = resolveUserSidebarView(
      '/dashboard/overview',
      rootGroups,
      true,
      identityT
    )

    expect(resolved?.key).toBe('__root')
    expect(resolved?.view).toBeNull()
    expect(resolved?.navGroups).toHaveLength(2)
    expect(resolved?.navGroups[0]?.id).toBe('workspace')
    expect(resolved?.navGroups[1]?.id).toBe('admin')
    expect(resolved?.navGroups[1]?.items.map((i) => i.title)).toEqual([
      'Admin Console',
      'System Settings',
    ])
    const sysSettings = resolved?.navGroups[1]?.items.find(
      (i) => i.title === 'System Settings'
    )
    expect(sysSettings && 'badge' in sysSettings ? sysSettings.badge : null).toBe(
      '2'
    )
  })

  it('drills into admin-console view for admin routes with Back to Workspace parent', () => {
    expect(isAdminConsolePath('/channels')).toBe(true)
    expect(isAdminConsolePath('/models/metadata')).toBe(true)
    expect(isAdminConsolePath('/dashboard/overview')).toBe(false)

    const adminGroup: NavGroup = {
      id: 'admin',
      title: 'Admin',
      items: [
        { title: 'Channels', url: '/channels' },
        { title: 'Users', url: '/users' },
        { title: 'System Settings', url: '/system-settings/site' },
      ],
    }
    const rootGroups = [...createFullUserRootNavGroups(), adminGroup]
    const resolved = resolveUserSidebarView(
      '/channels',
      rootGroups,
      true,
      identityT
    )

    expect(resolved?.key).toBe(ADMIN_CONSOLE_VIEW_ID)
    expect(resolved?.view?.parent).toEqual({
      to: '/dashboard/overview',
      label: 'Back to Workspace',
    })
    expect(resolved?.navGroups[0]?.items.map((i) => i.title)).toEqual([
      'Channels',
      'Users',
      'System Settings',
    ])
  })

  it('declutters console top nav to keep Pricing, Docs, and XSEEK Agent only', () => {
    const allLinks: TopNavLink[] = [
      { title: 'Home', href: '/' },
      { title: 'Console', href: '/dashboard' },
      { title: 'Pricing', href: '/pricing' },
      { title: 'Docs', href: 'https://doc.bozzii.com/', external: true },
      { title: 'About', href: '/about' },
      { title: 'Quick Connect', href: QUICK_CONNECT_URL, external: true },
      { title: 'XSEEK Agent', href: XSEEK_AGENT_URL, external: true },
    ]
    const filtered = filterConsoleTopNavLinks(allLinks)
    expect(filtered.map((l) => l.title)).toEqual([
      'Pricing',
      'Docs',
      'XSEEK Agent',
    ])
  })

  it('builds a single-group workspace sidebar for regular users on /dashboard/overview', () => {
    const rootGroups = createFullUserRootNavGroups()
    const resolved = resolveUserSidebarView(
      '/dashboard/overview',
      rootGroups,
      false,
      identityT
    )

    expect(resolved).not.toBeNull()
    expect(resolved?.key).toBe('__root')
    expect(resolved?.view).toBeNull()
    expect(resolved?.navGroups).toHaveLength(1)

    const workspace = resolved?.navGroups[0]
    expect(workspace?.id).toBe('workspace')
    expect(workspace?.title).toBe('Workspace')

    const titles = workspace?.items.map((item) => item.title) ?? []
    expect(titles).toEqual([
      'Overview',
      'API Keys',
      'Client Setup',
      'Usage Logs',
      'Wallet',
      'Playground',
      'Chat',
      'Settings & Support',
    ])
    expect(titles).not.toContain('XSEEK Agent')
    expect(titles).not.toContain('Quick Connect Guide')

    const overview = workspace?.items.find((i) => i.title === 'Overview')
    expect(overview?.activeUrls).toEqual([
      '/dashboard/models',
      '/dashboard/flow',
      '/dashboard/users',
    ])

    const usageLogs = workspace?.items.find((i) => i.title === 'Usage Logs')
    expect(usageLogs?.activeUrls).toEqual([
      '/usage-logs/task',
      '/usage-logs/drawing',
      '/usage-logs/audit',
    ])

    const chatPresets = workspace?.items.find(
      (i) => 'type' in i && i.type === 'chat-presets'
    )
    expect(chatPresets).toBeDefined()

    const settingsEntry = workspace?.items.find(
      (i) => i.title === 'Settings & Support'
    )
    expect(settingsEntry && 'url' in settingsEntry && settingsEntry.url).toBe(
      '/profile'
    )
    expect(settingsEntry?.activeUrls).toEqual([...USER_SETTINGS_PATHS])
  })

  it('omits Wallet when absent from rootNavGroups (e.g. hide_wallet)', () => {
    const rootGroups = createFullUserRootNavGroups({ hideWallet: true })
    const resolved = resolveUserSidebarView(
      '/dashboard/overview',
      rootGroups,
      false,
      identityT
    )

    const urls =
      resolved?.navGroups[0]?.items
        .filter((item) => 'url' in item)
        .map((item) => item.url) ?? []
    expect(urls).not.toContain('/wallet')
    expect(urls).toContain('/keys')
  })

  it('falls back Settings & Support target to the first visible settings path and omits it when all are hidden', () => {
    const noProfile = createFullUserRootNavGroups({
      hideProfile: true,
      hideSecurity: true,
    })
    const resolvedFallback = resolveUserSidebarView(
      '/keys',
      noProfile,
      false,
      identityT
    )
    const settingsItem = resolvedFallback?.navGroups[0]?.items.find(
      (i) => i.title === 'Settings & Support'
    )
    expect(settingsItem && 'url' in settingsItem && settingsItem.url).toBe(
      '/contact'
    )

    const allSettingsHidden = createFullUserRootNavGroups({
      hideProfile: true,
      hideSecurity: true,
      hideClientConfig: true,
      hideContact: true,
    })
    const resolvedHidden = resolveUserSidebarView(
      '/keys',
      allSettingsHidden,
      false,
      identityT
    )
    expect(
      resolvedHidden?.navGroups[0]?.items.some(
        (i) => i.title === 'Settings & Support'
      )
    ).toBe(false)
  })

  it('returns the user-settings drill-in view on /profile and /contact while keeping /client-config in root workspace', () => {
    const fullGroups = createFullUserRootNavGroups()
    const clientConfigRoot = resolveUserSidebarView(
      '/client-config',
      fullGroups,
      false,
      identityT
    )
    expect(clientConfigRoot?.key).toBe('__root')
    expect(clientConfigRoot?.view).toBeNull()

    const profileView = resolveUserSidebarView(
      '/profile',
      fullGroups,
      false,
      identityT
    )

    expect(profileView?.key).toBe(USER_SETTINGS_VIEW_ID)
    expect(profileView?.view?.id).toBe(USER_SETTINGS_VIEW_ID)
    expect(profileView?.view?.parent).toEqual({
      to: '/dashboard/overview',
      label: 'Back to Workspace',
    })
    expect(profileView?.navGroups.map((g) => g.id)).toEqual([
      'user-account',
      'user-support',
    ])
    expect(
      profileView?.navGroups[0]?.items.map((i) => ('url' in i ? i.url : ''))
    ).toEqual(['/profile', '/security'])
    expect(
      profileView?.navGroups[1]?.items.map((i) => ('url' in i ? i.url : ''))
    ).toEqual(['/contact'])

    const filteredGroups = createFullUserRootNavGroups({
      hideProfile: true,
      hideSecurity: true,
    })
    const contactView = resolveUserSidebarView(
      '/contact',
      filteredGroups,
      false,
      identityT
    )
    expect(contactView?.key).toBe(USER_SETTINGS_VIEW_ID)
    expect(contactView?.navGroups.map((g) => g.id)).toEqual(['user-support'])
    expect(
      contactView?.navGroups[0]?.items.map((i) => ('url' in i ? i.url : ''))
    ).toEqual(['/contact'])
  })

  it('getSearchableNavGroups keeps internal routes and strips external links', () => {
    const rootGroups: NavGroup[] = [
      ...createFullUserRootNavGroups(),
      {
        id: 'external-only',
        title: 'External Only',
        items: [
          {
            title: 'Docs',
            url: QUICK_CONNECT_URL,
            external: true,
          },
        ],
      },
    ]

    const searchable = getSearchableNavGroups(rootGroups)
    const urls = searchable
      .flatMap((group) => group.items)
      .filter((item) => 'url' in item)
      .map((item) => item.url)

    expect(urls).toEqual(
      expect.arrayContaining(['/profile', '/wallet', '/usage-logs/audit'])
    )
    expect(urls).not.toContain(XSEEK_AGENT_URL)
    expect(urls).not.toContain(QUICK_CONNECT_URL)
    expect(searchable.map((g) => g.id)).not.toContain('external-only')
  })
})

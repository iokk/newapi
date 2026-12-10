import type { TFunction } from 'i18next'
import { describe, expect, it } from 'vitest'

import {
  BOZZII_IMAGE_URL,
  QUICK_CONNECT_URL,
  XSEEK_AGENT_URL,
} from '@/branding/brand-links'
import {
  filterConsoleTopNavLinks,
  getSearchableNavGroups,
  isUserSettingsPath,
  resolveUserSidebarView,
  USER_SETTINGS_PATHS,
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
        {
          title: 'Bozzii Image',
          url: BOZZII_IMAGE_URL,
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

  it('returns null for admin users so all admin menus stay flat on the left sidebar', () => {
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
    expect(
      resolveUserSidebarView('/dashboard/overview', rootGroups, true, identityT)
    ).toBeNull()
    expect(
      resolveUserSidebarView('/channels', rootGroups, true, identityT)
    ).toBeNull()
    expect(
      resolveUserSidebarView('/profile', rootGroups, true, identityT)
    ).toBeNull()
  })

  it('declutters console top nav to keep Pricing, Docs, Bozzii Image, and XSEEK Agent only', () => {
    const allLinks: TopNavLink[] = [
      { title: 'Home', href: '/' },
      { title: 'Console', href: '/dashboard' },
      { title: 'Pricing', href: '/pricing' },
      { title: 'Docs', href: 'https://doc.bozzii.com/', external: true },
      { title: 'About', href: '/about' },
      { title: 'Quick Connect', href: QUICK_CONNECT_URL, external: true },
      { title: 'Bozzii Image', href: BOZZII_IMAGE_URL, external: true },
      { title: 'XSEEK Agent', href: XSEEK_AGENT_URL, external: true },
    ]
    const filtered = filterConsoleTopNavLinks(allLinks)
    expect(filtered.map((l) => l.title)).toEqual([
      'Pricing',
      'Docs',
      'Bozzii Image',
      'XSEEK Agent',
    ])
  })

  it('builds a flat two-group sidebar (Workspace + Settings & Support) with Contact Support shown exactly once', () => {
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
    expect(resolved?.navGroups).toHaveLength(2)

    const workspace = resolved?.navGroups[0]
    expect(workspace?.id).toBe('workspace')
    expect(workspace?.title).toBe('Workspace')

    const workspaceTitles = workspace?.items.map((item) => item.title) ?? []
    expect(workspaceTitles).toEqual([
      'Overview',
      'API Keys',
      'Client Setup',
      'Usage Logs',
      'Wallet',
      'Playground',
      'Bozzii Image',
      'Chat',
    ])
    expect(workspaceTitles).not.toContain('XSEEK Agent')
    expect(workspaceTitles).not.toContain('Quick Connect Guide')

    const accountSupport = resolved?.navGroups[1]
    expect(accountSupport?.id).toBe('account-support')
    expect(accountSupport?.title).toBe('Settings & Support')
    expect(accountSupport?.items.map((item) => item.title)).toEqual([
      'Profile',
      'Security & Access',
      'Contact Support',
    ])

    const allContactLinks = resolved?.navGroups
      .flatMap((group) => group.items)
      .filter((item) => 'url' in item && item.url === '/contact')
    expect(allContactLinks).toHaveLength(1)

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

  it('omits hidden account/support items and drops the second group when all are hidden', () => {
    const noProfile = createFullUserRootNavGroups({
      hideProfile: true,
    })
    const resolvedPartial = resolveUserSidebarView(
      '/keys',
      noProfile,
      false,
      identityT
    )
    expect(
      resolvedPartial?.navGroups[1]?.items.map((i) => ('url' in i ? i.url : ''))
    ).toEqual(['/security', '/contact'])

    const allHidden = createFullUserRootNavGroups({
      hideProfile: true,
      hideSecurity: true,
      hideContact: true,
    })
    const resolvedHidden = resolveUserSidebarView(
      '/keys',
      allHidden,
      false,
      identityT
    )
    expect(resolvedHidden?.navGroups.map((g) => g.id)).toEqual(['workspace'])
  })

  it('keeps /profile, /security, /contact, and /client-config in the flat root sidebar with no drill-in view', () => {
    const fullGroups = createFullUserRootNavGroups()
    for (const path of ['/profile', '/security', '/contact', '/client-config']) {
      const resolved = resolveUserSidebarView(path, fullGroups, false, identityT)
      expect(resolved?.key).toBe('__root')
      expect(resolved?.view).toBeNull()
      const contactCount = resolved?.navGroups
        .flatMap((g) => g.items)
        .filter((i) => 'url' in i && i.url === '/contact').length
      expect(contactCount).toBe(1)
    }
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
    expect(urls).not.toContain(BOZZII_IMAGE_URL)
    expect(urls).not.toContain(XSEEK_AGENT_URL)
    expect(urls).not.toContain(QUICK_CONNECT_URL)
    expect(searchable.map((g) => g.id)).not.toContain('external-only')
  })
})

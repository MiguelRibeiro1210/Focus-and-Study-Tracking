import { afterEach, describe, expect, it, vi } from 'vitest'

const notificationMocks = vi.hoisted(() => ({
  isPermissionGranted: vi.fn().mockResolvedValue(true),
  requestPermission: vi.fn().mockResolvedValue('granted'),
  sendNotification: vi.fn().mockResolvedValue(undefined),
  resourceDir: vi.fn().mockResolvedValue('/opt/focusdesktop/resources'),
  join: vi.fn((...parts: string[]) => parts.join('/')),
}))

vi.mock('@tauri-apps/plugin-notification', () => ({
  isPermissionGranted: notificationMocks.isPermissionGranted,
  requestPermission: notificationMocks.requestPermission,
  sendNotification: notificationMocks.sendNotification,
}))
vi.mock('@tauri-apps/api/path', () => ({
  resourceDir: notificationMocks.resourceDir,
  join: notificationMocks.join,
}))
vi.mock('../src/api/nativeTransport', () => ({ isDesktopShell: () => true }))

import {
  sendIntervalCompletionNotification,
  sendIntervalCompletionNotificationIfEnabled,
  type NotificationPermissionPort,
} from '../src/api/nativeNotifications'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('interval completion notifications', () => {
  it.each([
    ['WORK', 'Focus interval complete'],
    ['SHORT_BREAK', 'Short break complete'],
    ['LONG_BREAK', 'Long break complete'],
  ] as const)('uses the distinct message for %s', async (intervalType, title) => {
    const port: NotificationPermissionPort = {
      ensurePermission: vi.fn().mockResolvedValue('granted'),
      isPermissionGranted: vi.fn().mockResolvedValue(true),
      send: vi.fn(),
    }

    await sendIntervalCompletionNotification(intervalType, port)

    expect(port.send).toHaveBeenCalledWith(title, expect.any(String))
  })

  it('does not send when operating-system permission is no longer granted', async () => {
    const port: NotificationPermissionPort = {
      ensurePermission: vi.fn().mockResolvedValue('denied'),
      isPermissionGranted: vi.fn().mockResolvedValue(false),
      send: vi.fn(),
    }

    await sendIntervalCompletionNotification('WORK', port)

    expect(port.send).not.toHaveBeenCalled()
  })

  it('passes the packaged FocusDesktop logo as the native notification icon', async () => {
    notificationMocks.sendNotification.mockClear()

    await sendIntervalCompletionNotification('WORK')

    expect(notificationMocks.join).toHaveBeenCalledWith('/opt/focusdesktop/resources', 'notification-icon.png')
    expect(notificationMocks.sendNotification).toHaveBeenCalledWith({
      title: 'Focus interval complete',
      body: expect.any(String),
      icon: '/opt/focusdesktop/resources/notification-icon.png',
      sound: 'complete',
    })
  })

  it.each([
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Default'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'Ping'],
    ['Mozilla/5.0 (X11; Linux x86_64)', 'complete'],
  ])('requests the native interval sound for %s', async (userAgent, sound) => {
    vi.stubGlobal('navigator', { userAgent })

    await sendIntervalCompletionNotification('SHORT_BREAK')

    expect(notificationMocks.sendNotification).toHaveBeenCalledExactlyOnceWith({
      title: 'Short break complete', body: expect.any(String),
      icon: '/opt/focusdesktop/resources/notification-icon.png', sound,
    })
  })

  it('retains sound when the packaged icon cannot be resolved', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Macintosh' })
    notificationMocks.resourceDir.mockRejectedValueOnce(new Error('unavailable icon'))

    await sendIntervalCompletionNotification('LONG_BREAK')

    expect(notificationMocks.sendNotification).toHaveBeenCalledExactlyOnceWith({
      title: 'Long break complete', body: expect.any(String), sound: 'Ping',
    })
  })

  it('does not request a notification or sound when native permission is denied', async () => {
    notificationMocks.isPermissionGranted.mockResolvedValueOnce(false)

    await sendIntervalCompletionNotification('WORK')

    expect(notificationMocks.sendNotification).not.toHaveBeenCalled()
  })

  it('suppresses delivery immediately when the saved preference is disabled', async () => {
    const enabled = vi.fn(() => false)

    await sendIntervalCompletionNotificationIfEnabled('WORK', enabled)

    expect(enabled).toHaveBeenCalledOnce()
    expect(notificationMocks.sendNotification).not.toHaveBeenCalled()
  })
})

import { describe, expect, it } from 'vitest'
import { chatSettingsFromConfig, DEFAULT_CHAT_SETTINGS } from './chatStore'

describe('chatSettingsFromConfig', () => {
  it('falls back to defaults when the config has no ui section', () => {
    expect(chatSettingsFromConfig(undefined)).toEqual(DEFAULT_CHAT_SETTINGS)
    expect(chatSettingsFromConfig(null)).toEqual(DEFAULT_CHAT_SETTINGS)
    expect(chatSettingsFromConfig({})).toEqual(DEFAULT_CHAT_SETTINGS)
    expect(chatSettingsFromConfig({ chat: 'nope' })).toEqual(DEFAULT_CHAT_SETTINGS)
  })

  it('maps snake_case config values and ignores invalid ones', () => {
    expect(
      chatSettingsFromConfig({ chat: { show_thinking: false, tool_display: 'extended', process_after: 'hide', context_bar: 'circle' } }),
    ).toEqual({ showThinking: false, toolDisplay: 'extended', processAfter: 'hide', contextBar: 'circle' })
    expect(
      chatSettingsFromConfig({ chat: { show_thinking: 'yes', tool_display: 'huge', process_after: 'collapse' } }),
    ).toEqual({ showThinking: true, toolDisplay: 'compact', processAfter: 'collapse', contextBar: 'linear' })
  })
})

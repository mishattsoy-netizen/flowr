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
    ).toEqual({
      showThinking: false,
      toolDisplay: 'extended',
      processAfter: 'hide',
      contextBar: 'circle',
      contextBarCodeOnly: true,
      showWorkingNotes: false,
      toolCards: 'keep',
      toolCardTimeoutMin: 3,
      mode: 'chat',
    })
    expect(
      chatSettingsFromConfig({ chat: { show_thinking: 'yes', tool_display: 'huge', process_after: 'collapse' } }),
    ).toEqual({
      showThinking: true,
      toolDisplay: 'compact',
      processAfter: 'collapse',
      contextBar: 'linear',
      contextBarCodeOnly: true,
      showWorkingNotes: false,
      toolCards: 'keep',
      toolCardTimeoutMin: 3,
      mode: 'chat',
    })
  })

  it('maps the Chat ↔ Code process style (5m.8a)', () => {
    expect(chatSettingsFromConfig({ chat: { mode: 'code' } }).mode).toBe('code')
    expect(chatSettingsFromConfig({ chat: { mode: 'chat' } }).mode).toBe('chat')
    expect(chatSettingsFromConfig({ chat: { mode: 'fancy' } }).mode).toBe('chat')
    expect(chatSettingsFromConfig({}).mode).toBe('chat')
  })

  it('maps tool card history and timeout settings with clamps', () => {
    expect(chatSettingsFromConfig({ chat: { tool_cards: 'hide', tool_card_timeout_min: 10 } })).toMatchObject({
      toolCards: 'hide',
      toolCardTimeoutMin: 10,
    })
    expect(chatSettingsFromConfig({ chat: { tool_cards: 'nope', tool_card_timeout_min: 0 } })).toMatchObject({
      toolCards: 'keep',
      toolCardTimeoutMin: 0,
    })
    expect(chatSettingsFromConfig({ chat: { tool_card_timeout_min: 999 } }).toolCardTimeoutMin).toBe(120)
    expect(chatSettingsFromConfig({ chat: { tool_card_timeout_min: -5 } }).toolCardTimeoutMin).toBe(3)
    expect(chatSettingsFromConfig({ chat: { tool_card_timeout_min: '3' } }).toolCardTimeoutMin).toBe(3)
  })

  it('maps context meter off / code-only and working notes', () => {
    expect(DEFAULT_CHAT_SETTINGS.contextBarCodeOnly).toBe(true)
    expect(DEFAULT_CHAT_SETTINGS.showWorkingNotes).toBe(false)
    expect(chatSettingsFromConfig({ chat: { context_bar: 'off' } }).contextBar).toBe('off')
    expect(chatSettingsFromConfig({ chat: { context_bar: 'bogus' } }).contextBar).toBe('linear')
    expect(chatSettingsFromConfig({ chat: { context_bar_code_only: false } }).contextBarCodeOnly).toBe(false)
    expect(chatSettingsFromConfig({ chat: { show_working_notes: true } }).showWorkingNotes).toBe(true)
    expect(chatSettingsFromConfig({}).showWorkingNotes).toBe(false)
  })
})

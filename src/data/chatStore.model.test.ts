import { describe, expect, it } from 'vitest'
import {
  modelSelectionFromChat,
  modelLabelFor,
  lastUsedChatModel,
  newChatModel,
  chatModelForOpen,
} from './chatStore'
import type { ChatSummary } from '@/lib/vault/repo/types'

function conv(partial: Partial<ChatSummary> & { id: string }): ChatSummary {
  return {
    title: partial.id,
    path: `chats/${partial.id}.md`,
    created: '2026-12-01T00:00:00.000Z',
    updated: '2026-12-01T00:00:00.000Z',
    ...partial,
  }
}

describe('per-chat model selection restore', () => {
  it('prefers explicit frontmatter provider/model fields', () => {
    expect(modelSelectionFromChat({ model: 'old label', model_provider: 'gemini', model_id: 'gemini-3.5-flash-lite' })).toMatchObject({
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
    })
  })

  it('parses legacy "Provider · model" labels for existing chats', () => {
    expect(modelSelectionFromChat({ model: 'Gemini · gemini-3.5-flash-lite' })).toMatchObject({
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
    })
    expect(modelSelectionFromChat({ model: 'LM Studio · qwen4-35b-a3b-abliterated-ud' })).toMatchObject({
      provider: 'lmstudio',
      model: 'qwen4-35b-a3b-abliterated-ud',
    })
    expect(modelSelectionFromChat({ model: 'unknown' })).toBeNull()
  })

  it('round-trips through modelLabelFor', () => {
    const label = modelLabelFor({ provider: 'openrouter', model: 'x/y' })
    expect(modelSelectionFromChat({ model: label })).toMatchObject({ provider: 'openrouter', model: 'x/y' })
  })
})

describe('model shown per chat (new = default or last used, saved = its own last used)', () => {
  it('lastUsedChatModel picks the most recently updated chat that recorded a model', () => {
    const chats: ChatSummary[] = [
      conv({ id: 'old', updated: '2026-12-01T00:00:00.000Z', model_provider: 'gemini', model_id: 'gemini-3.5-flash-lite' }),
      conv({ id: 'new-no-model', updated: '2026-12-20T00:00:00.000Z' }),
      conv({ id: 'new', updated: '2026-12-19T00:00:00.000Z', model_provider: 'openrouter', model_id: 'x/y' }),
    ]
    expect(lastUsedChatModel(chats)).toMatchObject({ selection: { provider: 'openrouter', model: 'x/y' } })
    expect(lastUsedChatModel([conv({ id: 'a' })])).toBeNull()
  })

  it('newChatModel prefers the configured default, then the last used chat model, then none', () => {
    const def = { provider: 'gemini', model: 'gemini-3.5-flash-lite', effort: null, thinking: null }
    const chats = [conv({ id: 'c', model_provider: 'openrouter', model_id: 'x/y' })]
    expect(newChatModel({ defaultModelSelection: def, conversations: chats }).modelLabel).toBe(
      modelLabelFor(def),
    )
    expect(newChatModel({ defaultModelSelection: null, conversations: chats })).toMatchObject({
      modelSelection: { provider: 'openrouter', model: 'x/y' },
    })
    expect(newChatModel({ defaultModelSelection: { provider: 'gemini', model: '', effort: null, thinking: null }, conversations: [] })).toEqual({
      modelSelection: null,
      modelLabel: 'No model selected',
    })
  })

  it('chatModelForOpen uses the saved chat own model first, then its last turn model, then the fallback', () => {
    const fallback = { modelSelection: { provider: 'gemini', model: 'default-m', effort: null, thinking: null }, modelLabel: 'Gemini · default-m' }
    // own frontmatter wins, regardless of fallback
    expect(
      chatModelForOpen({ model_provider: 'openrouter', model_id: 'x/y' }, 'Gemini · other', fallback).modelLabel,
    ).toBe('OpenRouter · x/y')
    // no frontmatter, last turn recorded a model → parse its label
    expect(chatModelForOpen({}, 'Gemini · gemini-3.5-flash-lite', fallback)).toMatchObject({
      modelSelection: { provider: 'gemini', model: 'gemini-3.5-flash-lite' },
      modelLabel: 'Gemini · gemini-3.5-flash-lite',
    })
    // unparseable last turn label is still shown instead of the fallback
    expect(chatModelForOpen({}, 'custom model', fallback)).toEqual({ modelSelection: null, modelLabel: 'custom model' })
    // nothing on the chat at all → default / last used fallback
    expect(chatModelForOpen({}, null, fallback)).toEqual(fallback)
  })
})

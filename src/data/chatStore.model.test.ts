import { describe, expect, it } from 'vitest'
import { modelSelectionFromChat, modelLabelFor } from './chatStore'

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

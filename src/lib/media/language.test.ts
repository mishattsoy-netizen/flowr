import { describe, expect, it } from 'vitest'
import { normalizeLanguageInput } from './language'

describe('normalizeLanguageInput', () => {
  it('keeps valid codes and clears auto/empty', () => {
    expect(normalizeLanguageInput('en')).toBe('en')
    expect(normalizeLanguageInput(' CS ')).toBe('cs')
    expect(normalizeLanguageInput('pt-br')).toBe('pt-br')
    expect(normalizeLanguageInput('auto')).toBe('')
    expect(normalizeLanguageInput('')).toBe('')
    expect(normalizeLanguageInput('авто')).toBe('')
    expect(normalizeLanguageInput(null)).toBe('')
  })

  it('understands full language names in English, Czech and Russian', () => {
    expect(normalizeLanguageInput('czech')).toBe('cs')
    expect(normalizeLanguageInput('Russian')).toBe('ru')
    expect(normalizeLanguageInput('čeština')).toBe('cs')
    expect(normalizeLanguageInput('русский')).toBe('ru')
    expect(normalizeLanguageInput('англ')).toBe('en')
  })

  it('decodes codes typed on a Russian keyboard layout', () => {
    expect(normalizeLanguageInput('кг')).toBe('ru') // "ru"
    expect(normalizeLanguageInput('ут')).toBe('en') // "en"
    expect(normalizeLanguageInput('сы')).toBe('cs') // "cs"
  })

  it('rejects garbage', () => {
    expect(normalizeLanguageInput('english-ish')).toBeNull()
    expect(normalizeLanguageInput('12345')).toBeNull()
    expect(normalizeLanguageInput('e')).toBeNull()
  })
})

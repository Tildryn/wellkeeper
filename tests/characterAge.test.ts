import { describe, it, expect } from 'vitest'
import { ageLine, characterAge, createdLine, createdTitle } from '@/characterAge'

const now = new Date(2026, 11, 24, 12)
const at = (...when: [number, number, number, number?]) => ({ at: new Date(...when).toISOString() })
const day = (y: number, m: number, d: number) => new Date(y, m, d).toLocaleDateString(undefined, { dateStyle: 'medium' })

describe('characterAge', () => {
  it('counts days up to two months, months up to two years, then years', () => {
    expect(characterAge(at(2026, 11, 24, 9), now)).toBe('today')
    expect(characterAge(at(2026, 11, 23, 9), now)).toBe('1 day')
    expect(characterAge(at(2026, 10, 1, 9), now)).toBe('53 days')
    expect(characterAge(at(2026, 9, 24, 9), now)).toBe('2 months')
    expect(characterAge(at(2026, 8, 25, 9), now)).toBe('2 months')
    expect(characterAge(at(2024, 11, 25, 9), now)).toBe('23 months')
    expect(characterAge(at(2024, 11, 24, 9), now)).toBe('2 years')
  })

  it('takes a clock ahead of this one for today', () => {
    expect(characterAge(at(2026, 11, 24, 13), now)).toBe('today')
  })

  it('gives the least a character older than the records can be', () => {
    expect(characterAge({ before: '2026-09-28' }, now)).toBe('2+ months')
    expect(characterAge({ before: '2026-09-28' }, new Date(2026, 9, 10))).toBe('12+ days')
  })
})

describe('ageLine', () => {
  it('puts the age in words', () => {
    expect(ageLine(at(2026, 11, 12, 9), now)).toBe('12 days old')
    expect(ageLine(at(2026, 11, 24, 9), now)).toBe('created today')
    expect(ageLine({ before: '2026-09-28' }, now)).toBe('2+ months old')
  })
})

describe('createdLine', () => {
  it('gives the date and the age', () => {
    expect(createdLine(at(2026, 11, 12, 9), now)).toBe(`Created ${day(2026, 11, 12)} (12 days old)`)
    expect(createdLine(at(2026, 11, 24, 9), now)).toBe(`Created ${day(2026, 11, 24)} (today)`)
  })

  it('gives only the date a character is older than, as that day everywhere', () => {
    expect(createdLine({ before: '2026-09-28' }, now)).toBe(`Created before ${day(2026, 8, 28)}`)
    expect(createdTitle({ before: '2026-09-28' })).toMatch(/when the game began to record/)
  })
})

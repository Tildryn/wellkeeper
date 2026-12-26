import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import CharacterSheetModal from '@/CharacterSheetModal'
import type { CharacterSheet } from '@/types'
import { server } from './msw/server'

const API = 'http://localhost:3001'

const LEVELS = [
  { level: 1, class: 'Fighter', hit_die: 10, ability: null, feats: [{ id: 2, name: 'Proficiency: Armour, Heavy' }], skills: [{ name: 'Athletics', ranks: 2 }] },
  { level: 2, class: 'Rogue', hit_die: 4, ability: 'STR', feats: [], skills: [] },
]

const LIVE: CharacterSheet = {
  source: 'live', saved_at: '2026-11-30T10:00:00.000Z', game_error: null,
  name: 'Aldric Vane', race: 'Human', subrace: 'Northman', gender: 0, deity: 'The Well',
  level: 2, xp: 3500, next_level_xp: 6000,
  classes: [{ id: 4, name: 'Fighter', level: 1, archetype: 'Vanquisher' }, { id: 8, name: 'Rogue', level: 1, archetype: '' }],
  abilities: [
    { ability: 'STR', score: 18, base: 16, mod: 4 }, { ability: 'DEX', score: 12, base: 12, mod: 1 },
    { ability: 'CON', score: 14, base: 14, mod: 2 }, { ability: 'INT', score: 8, base: 8, mod: -1 },
    { ability: 'WIS', score: 10, base: 10, mod: 0 }, { ability: 'CHA', score: 13, base: 13, mod: 1 },
  ],
  skills: [
    { id: 3, name: 'Athletics', ability: 'STR', ranks: 4, max: 8, ability_mod: 4, misc: 0, total: 8, over_cap: 0 },
    { id: 5, name: 'Stealth', ability: 'DEX', ranks: 1, max: 2, ability_mod: 1, misc: 2, total: 2, over_cap: 2 },
    { id: 0, name: 'Nature', ability: 'WIS', ranks: 0, max: 0, ability_mod: 0, misc: 0, total: 0, over_cap: 0 },
  ],
  feats: [
    { id: 1176, name: 'Cleave', description: 'Strikes <c\xff\x00\x00>again</c>.' },
    { id: 2, name: 'Proficiency: Armour, Heavy', description: 'Heavy armour.' },
  ],
  combat: {
    hp: { total: 30, current: 22, breakdown: 'Base 30' },
    ac: { total: 17, breakdown: 'Base 10 + Armour 6 + DEX 1' },
    saves: [
      { name: 'Fortitude', total: 6, breakdown: 'Base 3 + CON 2 + Items 1 | vs Fear: 8' },
      { name: 'Reflex', total: 1, breakdown: 'Base 0 + DEX 1' },
      { name: 'Will', total: 0, breakdown: 'Base 0 + WIS 0' },
    ],
    attack: {
      bonus: { total: 6, breakdown: 'Base Attack Bonus: +2 | Strength: +4' },
      per_round: { total: 1, breakdown: 'Base 1' },
      critical: '19-20 / x2',
    },
    damage: {
      weapon: 'Longsword (1d8)', min: 1, max: 8,
      strength: { value: 4, note: '', shown: true },
      dexterity: { value: 1, note: '', shown: true },
      enhancement: { value: 0, note: '', shown: true },
      bonuses: [{ text: '+1d6 Fire Damage', source: 'Flame Weapon', colour: [255, 80, 0] }],
    },
    armour_check_penalty: -3,
    immunities: [{ name: 'Fire', percent: 10 }, { name: 'Cold', percent: 0 }, { name: 'Psychic', percent: -25 }],
  },
  levels: LEVELS,
}

const SAVED: CharacterSheet = {
  ...LIVE,
  source: 'saved',
  abilities: LIVE.abilities.map(a => ({ ...a, score: a.base, mod: Math.floor((a.base - 10) / 2) })),
  skills: [
    { id: 3, name: 'Athletics', ability: 'STR', ranks: 4, max: 8 },
    { id: 0, name: 'Nature', ability: 'WIS', ranks: 0, max: 0 },
  ],
  combat: null,
}

function mockSheet(sheet: CharacterSheet | { error: string }, status = 200) {
  server.use(http.get(`${API}/characters/:pcid/sheet`, () => HttpResponse.json(sheet, { status })))
}

const view = { pcid: 'pc-aldric', name: 'Aldric' }
const open = () => render(<CharacterSheetModal view={view} authToken="t" onClose={vi.fn()} />)

describe('CharacterSheetModal', () => {
  it('says when the character was created, where it is known', async () => {
    mockSheet({ ...SAVED, created: { before: '2026-09-28' } })
    const { unmount } = open()
    expect(await screen.findByText(/^Created before /)).toBeInTheDocument()
    unmount()

    mockSheet({ ...SAVED, created: null })
    open()
    expect(await screen.findByText('Aldric Vane')).toBeInTheDocument()
    expect(screen.queryByText(/^Created/)).not.toBeInTheDocument()
  })

  it('says how many times the character has Intruded', async () => {
    mockSheet({ ...SAVED, created: null, intrusions: 3 })
    open()
    expect(await screen.findByText('3 Intrusions')).toBeInTheDocument()
  })

  it('shows a live sheet: classes, abilities, and combat with breakdowns', async () => {
    mockSheet(LIVE)
    open()

    expect(await screen.findByText('Online Now')).toBeInTheDocument()
    expect(screen.getByText('Aldric Vane')).toBeInTheDocument()
    expect(screen.getByText('Human (Northman) · Male · The Well')).toBeInTheDocument()
    expect(screen.getByText('Fighter 1')).toBeInTheDocument()
    expect(screen.getByText('Vanquisher')).toBeInTheDocument()
    expect(screen.getByText(/next level at 6,000/)).toBeInTheDocument()

    // Strength raised above the character's own shows the base beside it.
    expect(screen.getByText('base 16')).toBeInTheDocument()
    expect(screen.getByText('18')).toHaveClass('char-sheet__up')

    expect(screen.getByText('22 / 30')).toBeInTheDocument()
    expect(screen.getByText('Base 10 + Armour 6 + DEX 1')).toBeInTheDocument()
    // A breakdown's " | " parts go one to a line.
    expect(screen.getByText('vs Fear: 8')).toBeInTheDocument()
    expect(screen.getByText('Strength: +4')).toBeInTheDocument()
    expect(screen.getByText('+4 Strength')).toBeInTheDocument()
    expect(screen.getByText('+1d6 Fire Damage', { exact: false })).toHaveStyle({ color: 'rgb(255, 80, 0)' })
    // Only the immunities that are not 0.
    expect(screen.getByText('Fire 10%')).toBeInTheDocument()
    expect(screen.getByText('Psychic -25%')).toHaveClass('char-sheet__down')
    expect(screen.queryByText('Cold 0%')).not.toBeInTheDocument()

    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('splits the skills into invested and not, and marks a cap passed', async () => {
    mockSheet(LIVE)
    const user = userEvent.setup()
    open()

    await user.click(await screen.findByRole('tab', { name: 'Skills' }))
    const [invested, rest] = screen.getAllByRole('table')
    expect(within(invested).getAllByRole('rowheader').map(r => r.textContent)).toEqual(['Athletics', 'Stealth'])
    expect(within(rest).getAllByRole('rowheader').map(r => r.textContent)).toEqual(['Nature'])

    const stealth = within(invested).getByRole('row', { name: /Stealth/ })
    expect(within(stealth).getByText('DEX +1')).toBeInTheDocument()
    expect(within(stealth).getByTitle(/Past this by 2/)).toHaveClass('char-sheet__down')
    const athletics = within(invested).getByRole('row', { name: /Athletics/ })
    expect(within(athletics).getByTitle('At exactly this')).toHaveClass('char-sheet__up')
  })

  it('lists the feats, filters them, and opens one to its description', async () => {
    mockSheet(LIVE)
    const user = userEvent.setup()
    open()

    const tab = await screen.findByRole('tab', { name: /Feats/ })
    expect(tab).toHaveTextContent('Feats2')
    await user.click(tab)

    await user.click(screen.getByText('Cleave'))
    expect(screen.getByText('again')).toHaveStyle({ color: 'rgb(255, 0, 0)' })

    await user.type(screen.getByRole('searchbox', { name: 'Filter feats' }), 'heavy')
    expect(screen.queryByText('Cleave')).not.toBeInTheDocument()
    expect(screen.getByText('Proficiency: Armour, Heavy')).toBeInTheDocument()

    await user.clear(screen.getByRole('searchbox'))
    await user.type(screen.getByRole('searchbox'), 'zzz')
    expect(screen.getByText('No feats match.')).toBeInTheDocument()
  })

  it('shows the level history', async () => {
    mockSheet(LIVE)
    const user = userEvent.setup()
    open()

    await user.click(await screen.findByRole('tab', { name: 'Levels' }))
    expect(screen.getByText('Proficiency: Armour, Heavy')).toBeInTheDocument()
    expect(screen.getByText('Athletics +2')).toBeInTheDocument()
    expect(screen.getByText('4 HP, +1 STR')).toBeInTheDocument()
  })

  it('moves between tabs with the arrow keys', async () => {
    mockSheet(LIVE)
    const user = userEvent.setup()
    open()

    await user.click(await screen.findByRole('tab', { name: 'Sheet' }))
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Skills' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Skills' })).toHaveFocus()
    await user.keyboard('{ArrowLeft}{ArrowLeft}')
    expect(screen.getByRole('tab', { name: 'Levels' })).toHaveAttribute('aria-selected', 'true')
  })

  it('says what a saved sheet leaves out', async () => {
    mockSheet(SAVED)
    const user = userEvent.setup()
    open()

    expect(await screen.findByText(/^Saved /)).toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent('This character is not online')
    expect(screen.queryByText('Combat')).not.toBeInTheDocument()
    expect(screen.queryByText('base 16')).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Skills' }))
    expect(screen.queryByRole('columnheader', { name: 'Total' })).not.toBeInTheDocument()
    const [invested] = screen.getAllByRole('table')
    expect(within(invested).getAllByRole('columnheader').map(h => h.textContent)).toEqual(['Skill', 'Ranks', 'Ability', 'Max'])
  })

  it('says when the game could not be asked', async () => {
    mockSheet({ ...SAVED, game_error: 'The game server is not answering.', next_level_xp: null })
    open()

    const note = await screen.findByRole('note')
    expect(note).toHaveTextContent('The game could not be asked about this character')
    expect(note).toHaveTextContent('The game server is not answering. Feats are shown by number')
    expect(screen.queryByText(/next level at/)).not.toBeInTheDocument()
  })

  it('says when there is no level history', async () => {
    mockSheet({ ...LIVE, saved_at: null, levels: null })
    const user = userEvent.setup()
    open()

    await user.click(await screen.findByRole('tab', { name: 'Levels' }))
    expect(screen.getByText(/comes from the servervault/)).toBeInTheDocument()
  })

  it('shows the error the server gives', async () => {
    mockSheet({ error: 'There is no character with this id, online or in the servervault.' }, 404)
    open()
    expect(await screen.findByRole('alert')).toHaveTextContent('Error: There is no character with this id')
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
  })

  it('closes on Escape and on Close', async () => {
    mockSheet(LIVE)
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(<CharacterSheetModal view={view} authToken="t" onClose={onClose} />)
    await screen.findByText('Online Now')
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})

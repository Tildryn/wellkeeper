import { describe, it, expect } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import MetricsPage from '@/MetricsPage'
import { server } from './msw/server'

const API = 'http://localhost:3001'
const NOW = 1790640000

const ZERO = {
  dealt: 0, overkill: 0, taken: 0, heal: 0, overheal: 0, thp: 0, dr_absorb: 0,
  kills_minion: 0, kills_normal: 0, kills_elite: 0, kills_solo: 0, deaths: 0, short_rests: 0,
  xp: 0, xp_quest: 0, gold: 0, ichor: 0, scrap: 0, seed_minor: 0, seed_medium: 0, seed_major: 0, looted: 0,
}

// The Forge completed in 30 minutes by a level 8 Vanquisher and a level 8
// Rogue with no archetype; a second Forge run given up on by a level 5
// Vanquisher after 10 minutes; and a Dog Scar run still going.
const METRICS = {
  runs: [
    { scar: 'pw_ar_scarforge', threat: 10, bonus_xp: 20, party_size: 2, started: NOW - 3000, completed: NOW - 1200, completion: 90, respawns: 1 },
    { scar: 'pw_ar_scarforge', threat: 8, bonus_xp: 0, party_size: 1, started: NOW - 10000, completed: null, completion: null, respawns: null },
    { scar: 'pw_ar_scardog', threat: 6, bonus_xp: 0, party_size: 3, started: NOW - 600, completed: null, completion: null, respawns: null },
  ],
  participants: [
    { ...ZERO, run: 0, success: true, level: 8, classes: [[4, 8, 1175]], active: 1800, dealt: 9000, xp: 600, xp_quest: 400, gold: 300, seed_minor: 3 },
    { ...ZERO, run: 0, success: true, level: 8, classes: [[8, 8, -1]], active: 1800, dealt: 3600, xp: 600, xp_quest: 400, gold: 300 },
    { ...ZERO, run: 1, success: false, level: 5, classes: [[4, 5, 1175]], active: 600, dealt: 1000, xp: 50 },
  ],
  scars: { pw_ar_scarforge: 'The Forge', pw_ar_scardog: 'Dog Scar' },
  now: NOW,
  lifespan: 7200,
  labels: {
    classes: { 4: 'Fighter', 8: 'Rogue' },
    archetypes: [
      { cls: 4, selection: 1174, options: [[1175, 'Vanquisher'], [1179, 'Juggernaut'], [1183, 'Marshal']] },
      { cls: 8, selection: 1151, options: [[1150, 'Thrillseeker'], [1227, 'Silhouette'], [1308, 'Gadgeteer']] },
    ],
  },
}

// NOW is midnight UTC on Sep 29. Seven letters in the last 30 days, three on
// Sep 26 and four on Sep 28, and five more before that, back to Aug 20; two
// are still waiting on their recipients.
const LETTERS = {
  hours: [[NOW - 3 * 86400 + 7200, 2], [NOW - 3 * 86400 + 10800, 1], [NOW - 86400 + 3600, 4]],
  total: 12,
  first: NOW - 40 * 86400,
  waiting: 2,
  now: NOW,
}

const INVADED = {
  scar: 'pw_ar_scarforge', party_size: 2, threat: 10, intruder_level: 9, intruder_hp: 240, intruders: 1,
  downs: 0, defender_deaths: 0, defenders_killed: 0, killing_blows: 0, respawns: 0,
  dealt: 0, taken: 0, xp: 0, seeds: 0, seed_value: 0,
}

// Five Intruders. One wiped a lone defender and was left on half health; one
// was killed by a pair, having killed one of them twice; one fled a pair it
// landed beside a second Intruder to fight; one outlasted a party of three
// who left the Scar; and one never ended, more than two hours ago, from
// before the game recorded which Intruder landed. The killed one was a
// Brawl; the other three were Ambushes.
const INVASIONS = {
  invasions: [
    { ...INVADED, landed: NOW - 10000, ended: null, outcome: null, hp_left: null, defenders: 1, defender_levels: [7], scar: null, party_size: null,
      intruder: null },
    { ...INVADED, landed: NOW - 5000, ended: NOW - 4800, outcome: 'defeated', hp_left: 120, defenders: 1, defender_levels: [8],
      downs: 1, defender_deaths: 1, defenders_killed: 1, killing_blows: 1, respawns: 1, dealt: 400, taken: 120, xp: 900, seeds: 2, seed_value: 3,
      intruder: 'pw_cr_invader1' },
    { ...INVADED, landed: NOW - 4000, ended: NOW - 3700, outcome: 'killed', hp_left: 1, defenders: 2, defender_levels: [8, 9],
      downs: 2, defender_deaths: 2, defenders_killed: 1, killing_blows: 2, dealt: 600, taken: 239, xp: 900, intruder: 'pw_cr_invader2' },
    { ...INVADED, scar: 'pw_ar_scardog', landed: NOW - 3000, ended: NOW - 2990, outcome: 'forfeited', hp_left: 200, defenders: 2,
      defender_levels: [4, 4], intruders: 2, intruder: 'pw_cr_invader1' },
    { ...INVADED, scar: null, party_size: null, landed: NOW - 2000, ended: NOW - 1400, outcome: 'abandoned', hp_left: 240, defenders: 3,
      defender_levels: [5, 6, 7], intruder: 'pw_cr_invader1' },
  ],
  scars: { pw_ar_scarforge: 'The Forge', pw_ar_scardog: 'Dog Scar' },
  runs: { total: 10, open: 6, invaded: 3 },
  // Twelve characters played: two at level 3, one of them never asked; ten
  // at level 8, six of them letting Intruders in.
  choices: [
    { level: 3, allow: 1, forbid: 0, unset: 1 },
    { level: 8, allow: 6, forbid: 2, unset: 2 },
  ],
  first: NOW - 10000,
  now: NOW,
  lifespan: 7200,
}

// Seven changes of choice, kept apart from INVASIONS so that its tests find
// one bar per level. At level 3, a first choice to let Intruders in, and one
// to keep them out, which changes nothing. At level 8, a switch on in a
// party's vote, then three off: one by a character that had died to an
// Intruder an hour before, one that had met one four days before and lived,
// and one that had met none in six hours. At level 9, one off from before
// the record began.
const SWITCHES = [
  { at: NOW - 9000, level: 3, allow: true, first: true, source: 'gate', held: null, met: 0, died: 0, last: null },
  { at: NOW - 8000, level: 3, allow: false, first: true, source: 'talk', held: null, met: 0, died: 0, last: null },
  { at: NOW - 7000, level: 8, allow: true, first: false, source: 'vote', held: 86400, met: 0, died: 0, last: null },
  { at: NOW - 1400, level: 8, allow: false, first: false, source: 'gate', held: 2 * 86400, met: 2, died: 1,
    last: { landed: NOW - 5000, outcome: 'defeated', intruder: 'pw_cr_invader1' } },
  { at: NOW - 1300, level: 8, allow: false, first: false, source: 'gate', held: 4 * 86400, met: 1, died: 0,
    last: { landed: NOW - 4 * 86400, outcome: 'killed', intruder: 'pw_cr_invader2' } },
  { at: NOW - 1200, level: 8, allow: false, first: false, source: 'talk', held: 6 * 3600, met: 0, died: 0, last: null },
  { at: NOW - 1100, level: 9, allow: false, first: false, source: 'gate', held: null, met: 0, died: 0, last: null },
]

function mockMetrics(requested: string[] = [], body: object = METRICS, letters: object = LETTERS, invasions: object = INVASIONS) {
  server.use(
    http.get(`${API}/metrics/scars`, ({ request }) => {
      requested.push(new URL(request.url).search)
      return HttpResponse.json(body)
    }),
    http.get(`${API}/metrics/letters`, () => HttpResponse.json(letters)),
    http.get(`${API}/metrics/invasions`, () => HttpResponse.json(invasions))
  )
}

async function renderPage() {
  render(<MetricsPage authToken="test-token" />)
  await screen.findByRole('region', { name: 'Runs' })
}

const stat = (label: string) => screen.getByText(label, { selector: '.economy__stat-label' }).parentElement!
const bars = (region: string) => within(screen.getByRole('region', { name: region }))
  .getAllByText(/./, { selector: '.demo-bar__label' })
  .map((l) => `${l.textContent} ${l.parentElement!.querySelector('.demo-bar__value')!.textContent}`)
// The bars of the card headed `title`, for a section with more than one card.
const cardBars = (title: string) => within(screen.getByRole('heading', { name: title }).closest('.economy__card') as HTMLElement)
  .getAllByText(/./, { selector: '.demo-bar__label' })
  .map((l) => `${l.textContent} ${l.parentElement!.querySelector('.demo-bar__value')!.textContent}`)

describe('MetricsPage', () => {
  it('asks for the last 30 days by default', async () => {
    const requested: string[] = []
    mockMetrics(requested)
    await renderPage()
    expect(requested).toEqual(['?days=30'])
  })

  it('counts runs and how they ended', async () => {
    mockMetrics()
    await renderPage()
    expect(within(stat('Runs Started')).getByText('3')).toBeInTheDocument()
    // One completed of the two that are over; the Dog Scar run is still going.
    expect(within(stat('Completed')).getByText('50%')).toBeInTheDocument()
    expect(within(stat('Median Time')).getByText('30m')).toBeInTheDocument()
    expect(bars('Runs')).toEqual(['The Forge 2', 'Dog Scar 1'])
  })

  it('gives rewards per player-minute, for finished runs by default', async () => {
    mockMetrics()
    await renderPage()
    expect(within(stat('XP per Minute')).getByText('20.0')).toBeInTheDocument()
    expect(within(stat('Gold per Minute')).getByText('10.0')).toBeInTheDocument()
    expect(within(stat('Seeds per Minute')).getByText('0.05')).toBeInTheDocument()
    expect(bars('Rewards')).toEqual(['The Forge 20.0'])

    await userEvent.click(screen.getByRole('button', { name: 'Every Attempt' }))
    // 1,250 XP over 70 player-minutes.
    expect(within(stat('XP per Minute')).getByText('17.9')).toBeInTheDocument()
  })

  it('ranks damage per minute by archetype, or by class', async () => {
    mockMetrics()
    await renderPage()
    expect(bars('Damage by Archetype')).toEqual(['Vanquisher 300', 'Rogue (no archetype) 120'])

    await userEvent.click(screen.getByRole('button', { name: 'Per Run' }))
    expect(bars('Damage by Archetype')).toEqual(['Vanquisher 9,000', 'Rogue (no archetype) 3,600'])

    await userEvent.click(screen.getByRole('button', { name: 'Class' }))
    expect(bars('Damage by Class')).toEqual(['Fighter 9,000', 'Rogue 3,600'])
  })

  it('narrows the players by level', async () => {
    mockMetrics()
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Every Attempt' }))
    // The level 5 Vanquisher's 1,000 damage over 10 minutes joins the level 8 one's.
    expect(bars('Damage by Archetype')).toEqual(['Vanquisher 250', 'Rogue (no archetype) 120'])

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Lowest level' }), '6')
    expect(bars('Damage by Archetype')).toEqual(['Vanquisher 300', 'Rogue (no archetype) 120'])
  })

  it('narrows the runs and the players by party size', async () => {
    mockMetrics()
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Every Attempt' }))
    // The parties run up to the largest in the data, three.
    expect(within(screen.getByRole('combobox', { name: 'Smallest party' })).getAllByRole('option').map((o) => o.textContent))
      .toEqual(['Solo', '2', '3'])

    // Solo: the level 5 Vanquisher's run alone, 1,000 damage over 10 minutes.
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Largest party' }), 'Solo')
    expect(within(stat('Runs Started')).getByText('1')).toBeInTheDocument()
    expect(bars('Runs')).toEqual(['The Forge 1'])
    expect(bars('Damage by Archetype')).toEqual(['Vanquisher 100'])

    // Raising the smallest past the largest raises the largest with it.
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Smallest party' }), '2')
    expect(screen.getByRole('combobox', { name: 'Largest party' })).toHaveValue('2')
    expect(bars('Damage by Archetype')).toEqual(['Vanquisher 300', 'Rogue (no archetype) 120'])

    // The Dog Scar's party of three has nobody out yet.
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Smallest party' }), '3')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Largest party' }), 'Any')
    expect(bars('Runs')).toEqual(['Dog Scar 1'])
    expect(screen.getByText(/No player runs match the filters/)).toBeInTheDocument()
  })

  it('says when nothing has been recorded', async () => {
    mockMetrics([], { ...METRICS, runs: [], participants: [], scars: {} })
    render(<MetricsPage authToken="test-token" />)
    expect(await screen.findByText(/No Scar runs in the last 30 days/)).toBeInTheDocument()
  })

  it('says how many players and runs were left out for bouncing', async () => {
    mockMetrics([], { ...METRICS, bounces: { runs: 1, players: 3 } })
    await renderPage()
    expect(screen.getByText(/3 players, and 1 run that was nothing else\./)).toBeInTheDocument()
  })

  it('counts the letters sent by Crow, day by day', async () => {
    mockMetrics()
    await renderPage()
    expect(within(stat('Letters Sent')).getByText('7')).toBeInTheDocument()
    expect(within(stat('Letters Sent')).getByText('12 since Aug 20')).toBeInTheDocument()
    expect(within(stat('Per Day')).getByText('0.23')).toBeInTheDocument()
    expect(within(stat('Per Day')).getByText('Average over 30 days')).toBeInTheDocument()
    expect(within(stat('Busiest Day')).getByText('4')).toBeInTheDocument()
    expect(within(stat('Busiest Day')).getByText('Sep 28 (UTC)')).toBeInTheDocument()
    expect(within(stat('Waiting for Delivery')).getByText('2')).toBeInTheDocument()

    // Every day of the range has a row, the days without a letter included.
    const rows = within(screen.getByRole('region', { name: 'Crow Letters' })).getAllByRole('row')
      .map((r) => [...r.querySelectorAll('td')].map((c) => c.textContent).join(' '))
    expect(rows.slice(1, 5)).toEqual(['Sep 29 0', 'Sep 28 4', 'Sep 27 0', 'Sep 26 3'])
    expect(rows).toHaveLength(32)
  })

  it('averages over the days the count has been kept for, when that is less than the range', async () => {
    mockMetrics([], METRICS, { ...LETTERS, hours: [[NOW - 86400 - 43200, 3]], total: 3, first: NOW - 86400 - 43200 })
    await renderPage()
    expect(within(stat('Per Day')).getByText('2.0')).toBeInTheDocument()
    expect(within(stat('Per Day')).getByText('Average over 1.5 days')).toBeInTheDocument()
  })

  it('shows the letters when no Scar has been run', async () => {
    mockMetrics([], { ...METRICS, runs: [], participants: [], scars: {} })
    render(<MetricsPage authToken="test-token" />)
    expect(await screen.findByRole('region', { name: 'Crow Letters' })).toBeInTheDocument()
    expect(screen.getByText(/No Scar runs in the last 30 days/)).toBeInTheDocument()
  })

  it('says when no letter has been counted', async () => {
    mockMetrics([], METRICS, { hours: [], total: 0, first: null, waiting: 1, now: NOW })
    await renderPage()
    expect(within(stat('Letters Sent')).getByText('0')).toBeInTheDocument()
    expect(within(stat('Waiting for Delivery')).getByText('1')).toBeInTheDocument()
    expect(screen.getByText('No letters in the last 30 days.')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: /Letters sent per day/ })).not.toBeInTheDocument()
  })

  it('still shows the Scars when the letters cannot be loaded', async () => {
    mockMetrics()
    server.use(http.get(`${API}/metrics/letters`, () => HttpResponse.json({}, { status: 500 })))
    await renderPage()
    expect(within(stat('Runs Started')).getByText('3')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Crow Letters' })).getByRole('alert'))
      .toHaveTextContent('Error: Server error (500).')
  })

  it('says how Intruders fare against the parties they find', async () => {
    mockMetrics()
    await renderPage()
    await screen.findByRole('region', { name: 'Intrusions' })
    expect(within(stat('Intrusions')).getByText('5')).toBeInTheDocument()
    expect(within(stat('Intrusions')).getByText('Into 50% of the 6 runs open to Intruders')).toBeInTheDocument()
    // The wipe and the party driven out are wins; the kill and the flight are
    // losses; the one cut short is neither.
    expect(within(stat('Intruder Win Rate')).getByText('50%')).toBeInTheDocument()
    expect(within(stat('Intruder Win Rate')).getByText('2 won, 2 lost, 1 undecided')).toBeInTheDocument()
    // Two defenders killed, one of them twice, over five intrusions.
    expect(within(stat('Defenders Killed')).getByText('0.40')).toBeInTheDocument()
    expect(within(stat('Defenders Killed')).getByText(/0\.60 counting the same one dying again/)).toBeInTheDocument()
    expect(within(stat('Intruders Killed')).getByText('20%')).toBeInTheDocument()
    expect(within(stat('Intruders Killed')).getByText('Median 4m from landing to the end')).toBeInTheDocument()
    expect(within(stat('Defenders Respawned')).getByText('0.20')).toBeInTheDocument()
    expect(within(stat('Health Left on a Win')).getByText('75%')).toBeInTheDocument()
    expect(within(stat("Intruder's Reward")).getByText('360 XP')).toBeInTheDocument()

    expect(cardBars('How Intrusions End'))
      .toEqual(['Wiped the Party 1', 'Drove the Party Out 1', 'Killed 1', 'Fled 1', 'Cut Short 1'])
  })

  it('counts an Intruder sent home by the clock as nobody\'s win', async () => {
    const timedOut = { ...INVADED, landed: NOW - 900, ended: NOW - 600, outcome: 'expired', hp_left: 150, defenders: 2,
      defender_levels: [8, 8], intruder: 'pw_cr_invader2' }
    mockMetrics([], METRICS, LETTERS, { ...INVASIONS, invasions: [...INVASIONS.invasions, timedOut] })
    await renderPage()
    await screen.findByRole('region', { name: 'Intrusions' })
    expect(within(stat('Intruder Win Rate')).getByText('2 won, 2 lost, 2 undecided')).toBeInTheDocument()
    expect(cardBars('How Intrusions End'))
      .toEqual(['Wiped the Party 1', 'Drove the Party Out 1', 'Killed 1', 'Fled 1', 'Time Ran Out 1', 'Cut Short 1'])
  })

  it('counts an Intruder sent home for not fighting as nobody\'s win', async () => {
    const idled = { ...INVADED, landed: NOW - 900, ended: NOW - 720, outcome: 'idle', hp_left: 150, defenders: 2,
      defender_levels: [8, 8], intruder: 'pw_cr_invader3' }
    mockMetrics([], METRICS, LETTERS, { ...INVASIONS, invasions: [...INVASIONS.invasions, idled] })
    await renderPage()
    await screen.findByRole('region', { name: 'Intrusions' })
    expect(within(stat('Intruder Win Rate')).getByText('2 won, 2 lost, 2 undecided')).toBeInTheDocument()
    expect(cardBars('How Intrusions End'))
      .toEqual(['Wiped the Party 1', 'Drove the Party Out 1', 'Killed 1', 'Fled 1', 'Found No Fight 1', 'Cut Short 1'])
  })

  it('breaks the Intruder win rate down by party size, Intruders, or Scar', async () => {
    mockMetrics()
    await renderPage()
    const region = within(await screen.findByRole('region', { name: 'Intrusions' }))
    expect(cardBars('Intruder Win Rate by Party Size')).toEqual(['1 defender 100%', '2 defenders 0%', '3 defenders 100%'])

    await userEvent.click(region.getByRole('button', { name: 'Intruders' }))
    expect(cardBars('Intruder Win Rate by Intruders')).toEqual(['Alone 67%', '2 at once 0%'])

    await userEvent.click(region.getByRole('button', { name: 'Scar' }))
    expect(cardBars('Intruder Win Rate by Scar')).toEqual(['Unknown Scar 100%', 'The Forge 50%', 'Dog Scar 0%'])

    // The one from before the type was recorded decided nothing either way.
    await userEvent.click(region.getByRole('button', { name: 'Type' }))
    expect(cardBars('Intruder Win Rate by Type')).toEqual(['Ambush 67%', 'Brawl 0%', 'Not recorded –'])
  })

  it('says how often each Intruder is sent, leaving out those not recorded', async () => {
    mockMetrics()
    await renderPage()
    await screen.findByRole('region', { name: 'Intrusions' })
    // Conspire, never sent, still has its row.
    expect(cardBars('Intruder Types')).toEqual(['Ambush 3 (75%)', 'Brawl 1 (25%)', 'Conspire 0 (0%)'])
    expect(screen.getByText(/1 intrusion from before the game recorded the type is left out\./)).toBeInTheDocument()
  })

  it('says when no intrusion records its Intruder', async () => {
    mockMetrics([], METRICS, LETTERS, { ...INVASIONS, invasions: INVASIONS.invasions.map((i) => ({ ...i, intruder: undefined })) })
    await renderPage()
    await screen.findByRole('region', { name: 'Intrusions' })
    expect(screen.getByText(/None of these intrusions records which Intruder landed\./)).toBeInTheDocument()
  })

  it('narrows the intrusions by the highest defender level and by the defenders', async () => {
    mockMetrics()
    await renderPage()
    await screen.findByRole('region', { name: 'Intrusions' })

    // The highest defenders are 7, 8, 9, 4, and 7: from 8 up leaves the wipe
    // and the kill.
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Lowest level' }), '8')
    expect(within(stat('Intrusions')).getByText('2')).toBeInTheDocument()
    expect(within(stat('Intrusions')).getByText('Of 5 at every level and party size')).toBeInTheDocument()
    expect(within(stat('Intruder Win Rate')).getByText('50%')).toBeInTheDocument()
    expect(cardBars('Intruder Types')).toEqual(['Ambush 1 (50%)', 'Brawl 1 (50%)', 'Conspire 0 (0%)'])

    // Level 8 alone: the pair of 8 and 9 goes by its 9.
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Highest level' }), '8')
    expect(within(stat('Intrusions')).getByText('1')).toBeInTheDocument()
    expect(within(stat('Intruder Win Rate')).getByText('100%')).toBeInTheDocument()

    // Pairs only, at level 8: none.
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Smallest party' }), '2')
    expect(screen.getByText(/No intrusion matches the levels and party sizes chosen, of 5 in this range\./)).toBeInTheDocument()

    // Pairs at any level: the kill and the flight.
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Lowest level' }), '1')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Highest level' }), 'Any')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Largest party' }), '2')
    expect(within(stat('Intrusions')).getByText('2')).toBeInTheDocument()
    expect(within(stat('Intruder Win Rate')).getByText('0%')).toBeInTheDocument()
  })

  it('says when no Intruder has landed', async () => {
    mockMetrics([], METRICS, LETTERS, { ...INVASIONS, invasions: [], scars: {}, runs: { total: 0, open: 0, invaded: 0 }, first: null })
    await renderPage()
    const region = within(await screen.findByRole('region', { name: 'Intrusions' }))
    expect(region.getByText(/None has been recorded yet\./)).toBeInTheDocument()
    expect(region.getByText('No Intruder has landed in this range.')).toBeInTheDocument()
  })

  it('says how many characters let Intruders in, and at each level', async () => {
    mockMetrics()
    await renderPage()
    await screen.findByRole('region', { name: 'Intrusions' })
    expect(cardBars('Who Lets Intruders In')).toEqual(['Every level 58% allow', 'Level 3 50% allow', 'Level 8 60% allow'])
    expect(screen.getByText(/58% of the 12 characters played in this range allow Intruders, 17% forbid them, and 25% have never chosen/))
      .toBeInTheDocument()
    expect(screen.getByText(/Of those who chose, 78% allow them\./)).toBeInTheDocument()
    // Two characters are too few to go on.
    const level3 = screen.getByText('Level 3', { selector: '.demo-bar__label' }).parentElement!
    expect(level3).toHaveClass('demo-bar--muted')
  })

  it('narrows the characters by their own level, and not by party', async () => {
    mockMetrics()
    await renderPage()
    await screen.findByRole('region', { name: 'Intrusions' })
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Lowest level' }), '8')
    // One level left, so no row for the levels together.
    expect(cardBars('Who Lets Intruders In')).toEqual(['Level 8 60% allow'])
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Smallest party' }), '3')
    expect(cardBars('Who Lets Intruders In')).toEqual(['Level 8 60% allow'])

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Lowest level' }), '9')
    expect(screen.getByText(/No character played in this range is of the levels chosen\./)).toBeInTheDocument()
  })

  it('counts the characters even when no Intruder has landed', async () => {
    mockMetrics([], METRICS, LETTERS, { ...INVASIONS, invasions: [], scars: {}, runs: { total: 0, open: 0, invaded: 0 }, first: null })
    await renderPage()
    await screen.findByRole('region', { name: 'Intrusions' })
    expect(cardBars('Who Lets Intruders In')).toEqual(['Every level 58% allow', 'Level 3 50% allow', 'Level 8 60% allow'])
  })

  it('says when the servervault cannot be read, and leaves the card out for an older wkserver', async () => {
    mockMetrics([], METRICS, LETTERS, { ...INVASIONS, choices: null })
    await renderPage()
    await screen.findByRole('region', { name: 'Intrusions' })
    expect(screen.getByText(/Wellkeeper cannot read the servervault here/)).toBeInTheDocument()
    cleanup()

    mockMetrics([], METRICS, LETTERS, { ...INVASIONS, choices: undefined })
    await renderPage()
    await screen.findByRole('region', { name: 'Intrusions' })
    expect(screen.queryByRole('heading', { name: 'Who Lets Intruders In' })).not.toBeInTheDocument()
  })

  it('counts the switches on and off at each level, and what came before each switch off', async () => {
    mockMetrics([], METRICS, LETTERS, { ...INVASIONS, switches: SWITCHES })
    await renderPage()
    await screen.findByRole('region', { name: 'Intrusions' })
    // The first choice to keep them out is no switch, and has no bar.
    expect(cardBars('Switching Intruders On and Off')).toEqual(['Level 3 1 on, 0 off', 'Level 8 1 on, 3 off', 'Level 9 0 on, 1 off'])
    expect(screen.getByText(/Characters switched Intruders on twice in this range and off 4 times, and 1 character chose to forbid them at its first choice, which changes nothing\. 50% of the switches on came in a party's vote\./))
      .toBeInTheDocument()
    expect(cardBars('Before Switching Intruders Off'))
      .toEqual(['Died to an Intruder 1 (25%)', 'Met Them and Lived 1 (25%)', 'Met None 1 (25%)', 'Not Known 1 (25%)'])
    expect(screen.getByText(/1 of the 4 switches off came within a day of the character's latest invasion\. Characters had let them in for a median of 2 days before switching them off, of the 3 whose switch on was recorded\./))
      .toBeInTheDocument()
  })

  it('narrows the switches by the character\'s level as it switched', async () => {
    mockMetrics([], METRICS, LETTERS, { ...INVASIONS, switches: SWITCHES })
    await renderPage()
    await screen.findByRole('region', { name: 'Intrusions' })
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Lowest level' }), '9')
    expect(cardBars('Switching Intruders On and Off')).toEqual(['Level 9 0 on, 1 off'])
    expect(cardBars('Before Switching Intruders Off')).toEqual(['Died to an Intruder 0 (0%)', 'Met Them and Lived 0 (0%)', 'Met None 0 (0%)', 'Not Known 1 (100%)'])
    expect(screen.getByText(/The one switch off did not come within a day/)).toBeInTheDocument()

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Lowest level' }), '10')
    expect(screen.getByText(/No character of the levels chosen switched in this range\./)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Before Switching Intruders Off' })).not.toBeInTheDocument()
  })

  it('says when no switch is recorded, and leaves the card out for an older wkserver', async () => {
    mockMetrics([], METRICS, LETTERS, { ...INVASIONS, switches: null })
    await renderPage()
    await screen.findByRole('region', { name: 'Intrusions' })
    expect(screen.getByText('The game is not recording switches here yet.')).toBeInTheDocument()
    cleanup()

    mockMetrics([], METRICS, LETTERS, { ...INVASIONS, switches: [] })
    await renderPage()
    await screen.findByRole('region', { name: 'Intrusions' })
    expect(screen.getByText('No character switched in this range.')).toBeInTheDocument()
    cleanup()

    mockMetrics()
    await renderPage()
    await screen.findByRole('region', { name: 'Intrusions' })
    expect(screen.queryByRole('heading', { name: 'Switching Intruders On and Off' })).not.toBeInTheDocument()
  })

  it('still shows the Scars when the intrusions cannot be loaded', async () => {
    mockMetrics()
    server.use(http.get(`${API}/metrics/invasions`, () => HttpResponse.json({}, { status: 500 })))
    await renderPage()
    expect(within(stat('Runs Started')).getByText('3')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Intrusions' })).getByRole('alert'))
      .toHaveTextContent('Error: Server error (500).')
  })

  it('says nothing about bounces when there were none', async () => {
    mockMetrics([], { ...METRICS, bounces: { runs: 0, players: 0 } })
    await renderPage()
    expect(screen.queryByText(/walked straight back out/)).not.toBeInTheDocument()
  })
})

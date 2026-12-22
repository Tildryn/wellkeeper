import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { useState } from 'react'
import ChatLogPage from '@/ChatLogPage'
import type { ChatLogView } from '@/types'
import { server } from './msw/server'

const API = 'http://localhost:3001'

const ADA = { pcid: 'ada-id', name: 'Ada Fenn', accounts: ['adap'], cd_keys: ['KEY00001'], latest: 1797000500 }
const BRAM = { pcid: 'bram-id', name: 'Bram Holt', accounts: ['holtplayer'], cd_keys: ['KEY00002'], latest: 1796000000 }
const STATE = { characters: [ADA, BRAM], first: 1795000000, keep_days: 30 }

const line = (id: number, at: number, text: string, more: object = {}) => ({
  id, at, pcid: ADA.pcid, speaker: 'Ada Fenn', shown_as: '', dm: false, how: 'talk', area: 'Risenholm, Town', text, own: true, ...more,
})
const T = 1797000000
const LATEST = {
  lines: [
    line(10, T, '"Well met." <c\u20ac\u00f0\u20ac>Ada bows.</c>'),
    line(11, T + 5, '"Hello yourself."', { pcid: BRAM.pcid, speaker: 'Bram Holt', own: false }),
    line(12, T + 9, '"Move along."', { pcid: null, speaker: 'Guard', dm: true, own: false }),
    line(13, T + 20, 'Psst.', { how: 'whisper', shown_as: 'Hooded Stranger', area: 'Old Mill' }),
    line(14, T + 30, 'Ready?', { how: 'party', area: 'Somewhere Else' }),
  ],
  earlier: { at: T, id: 10 },
}
const EARLIER = {
  // The last is on the page after as well.
  lines: [line(8, T - 60, '"Is anyone here?"'), line(11, T + 5, '"Hello yourself."', { pcid: BRAM.pcid, speaker: 'Bram Holt', own: false })],
  earlier: null,
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const day = (s: number) => { const d = new Date(s * 1000); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}` }

let asked: { pcid: string, query: Record<string, string> }[]
let answer: (query: Record<string, string>) => { status?: number, body: object }

beforeEach(() => {
  asked = []
  answer = (query) => ({ body: query.before ? EARLIER : LATEST })
  server.use(
    http.get(`${API}/chat_log/characters`, () => HttpResponse.json(STATE)),
    http.get(`${API}/characters/:pcid/chat`, ({ params, request }) => {
      const query = Object.fromEntries(new URL(request.url).searchParams)
      asked.push({ pcid: String(params.pcid), query })
      const { status = 200, body } = answer(query)
      return HttpResponse.json(body, { status })
    }),
  )
})

// As the app holds it, which keeps the character chosen.
function Page({ start = null, onSheet }: { start?: ChatLogView | null, onSheet?: (view: { pcid: string, name: string }) => void }) {
  const [view, setView] = useState<ChatLogView | null>(start)
  return <ChatLogPage authToken="t" view={view} onPick={setView} onSheet={onSheet} />
}

const last = () => asked[asked.length - 1].query
const log = () => screen.findByRole('region', { name: /^What .* said$/ })
const spoken = (region: HTMLElement) => [...region.querySelectorAll('p')].map((p) => p.textContent!.replace(/^\d\d:\d\d/, ''))

describe('ChatLogPage', () => {
  it('lists who has spoken, and asks for nothing until one is chosen', async () => {
    render(<Page />)
    const list = await screen.findByRole('complementary', { name: 'Characters' })
    expect(within(list).getAllByRole('button').map((b) => b.textContent)).toEqual([
      `Ada Fennadap, last spoke ${day(ADA.latest)}`, `Bram Holtholtplayer, last spoke ${day(BRAM.latest)}`,
    ])
    expect(screen.getByText(/Tells are not included/)).toHaveTextContent(`On record since ${day(STATE.first)}, and kept for 30 days.`)
    expect(screen.getByText('Choose a character to read what they have said.')).toBeInTheDocument()
    expect(asked).toEqual([])
  })

  it('finds a character by name, player, or CD key', async () => {
    const user = userEvent.setup()
    render(<Page />)
    const filter = await screen.findByRole('searchbox', { name: 'Filter characters' })
    for (const words of ['holtpl', 'KEY00002', 'bram']) {
      await user.clear(filter)
      await user.type(filter, words)
      expect(within(screen.getByRole('complementary')).getAllByRole('button')[0]).toHaveTextContent('Bram Holt')
    }
  })

  it("shows the character's lines and those around them, saying who, how, when, and where", async () => {
    const user = userEvent.setup()
    render(<Page />)
    await user.click(await screen.findByRole('button', { name: /Ada Fenn/ }))

    const region = await log()
    expect(asked).toEqual([{ pcid: 'ada-id', query: { nearby: '1' } }])
    expect(spoken(region)).toEqual([
      'Ada Fenn: "Well met." Ada bows.',
      'Bram Holt: "Hello yourself."',
      'Guard (DM): "Move along."',
      'Ada Fenn (as Hooded Stranger) (Whisper): Psst.',
      'Ada Fenn (Party): Ready?',
    ])
    expect(within(region).getByText('Ada bows.')).toHaveStyle({ color: 'rgb(128, 240, 128)' })
    expect(within(region).getAllByRole('heading').map((h) => h.textContent)).toEqual([`${day(T)}, Risenholm, Town`, 'Old Mill'])
    expect(region.querySelectorAll('.chat-log__line--own')).toHaveLength(3)
    expect(screen.getByRole('status')).toHaveTextContent('3 lines by Ada Fenn, with more before them')
  })

  it('shows what DMs said on the DM channel, without taking it to be said where the character was', async () => {
    answer = () => ({ body: { earlier: null, lines: [
      line(20, T, 'Is the mill shut?', { how: 'dms' }),
      line(21, T + 30, 'I will look.', { pcid: null, speaker: 'The Narrator', dm: true, how: 'dms', area: 'DM Lounge', own: false }),
      line(22, T + 60, 'Thank you.', { how: 'dms' }),
    ] } })
    render(<Page start={{ pcid: 'ada-id', name: 'Ada Fenn' }} />)

    const region = await log()
    expect(spoken(region)).toEqual([
      'Ada Fenn (To the DMs): Is the mill shut?', 'The Narrator (DM) (To the DMs): I will look.', 'Ada Fenn (To the DMs): Thank you.',
    ])
    expect(within(region).getAllByRole('heading').map((h) => h.textContent)).toEqual([`${day(T)}, Risenholm, Town`])
  })

  it('goes back through earlier lines, without repeating one that both pages hold', async () => {
    const user = userEvent.setup()
    render(<Page start={{ pcid: 'ada-id', name: 'Ada Fenn' }} />)
    await user.click(await screen.findByRole('button', { name: 'Show Earlier Lines' }))

    await waitFor(async () => expect(spoken(await log())).toHaveLength(6))
    expect(asked[1].query).toEqual({ nearby: '1', before: `${T}-10` })
    expect(spoken(await log())[0]).toBe('Ada Fenn: "Is anyone here?"')
    expect(screen.queryByRole('button', { name: 'Show Earlier Lines' })).not.toBeInTheDocument()
  })

  it('searches by words and by days in the DM\'s own time zone, and can leave the others out', async () => {
    const user = userEvent.setup()
    render(<Page start={{ pcid: 'ada-id', name: 'Ada Fenn' }} />)
    await log()

    await user.type(screen.getByRole('searchbox', { name: 'Words They Said' }), ' well met {Enter}')
    await waitFor(() => expect(last()).toEqual({ nearby: '1', text: 'well met' }))

    await user.type(screen.getByLabelText('From'), '2026-12-10')
    await user.type(screen.getByLabelText('To'), '2026-12-11')
    await waitFor(() => expect(last()).toEqual({
      nearby: '1', text: 'well met',
      from: String(new Date(2026, 11, 10).getTime() / 1000), to: String(new Date(2026, 11, 12).getTime() / 1000),
    }))

    answer = () => ({ body: { lines: [], earlier: null } })
    await user.click(screen.getByRole('button', { name: 'Show Others Nearby', pressed: true }))
    await waitFor(() => expect(last()).not.toHaveProperty('nearby'))
    expect(await screen.findByText('Nothing Ada Fenn said fits this search.')).toBeInTheDocument()
  })

  it('says so when lines came from an old server log', async () => {
    answer = () => ({ body: { lines: [line(1, T, 'From the log.', { area: null })], earlier: null } })
    render(<Page start={{ pcid: 'ada-id', name: 'Ada Fenn' }} />)
    expect(await screen.findByText(/come from old server logs/)).toBeInTheDocument()
    expect(within(await log()).getByRole('heading')).toHaveTextContent(new RegExp(`^${day(T)}$`))
  })

  it("opens the character's sheet, and shows a character who has said nothing", async () => {
    const user = userEvent.setup()
    const onSheet = vi.fn()
    answer = () => ({ body: { lines: [], earlier: null } })
    render(<Page start={{ pcid: 'cole-id', name: 'Cole' }} onSheet={onSheet} />)
    expect(await screen.findByText('Nothing Cole has said is on record.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Sheet' }))
    expect(onSheet).toHaveBeenCalledWith({ pcid: 'cole-id', name: 'Cole' })
  })

  it('says why when the server cannot answer', async () => {
    server.use(http.get(`${API}/chat_log/characters`, () => HttpResponse.json({ error: 'This server does not record chat yet.' }, { status: 404 })))
    render(<Page />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Error: This server does not record chat yet.')
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
  })
})

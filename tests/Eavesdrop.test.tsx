import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import App from '@/App'
import ChatPanel from '@/ChatPanel'
import type { DMChannel } from '@/useDMChannel'
import { useEavesdrop, type Eavesdrop } from '@/useEavesdrop'
import type { HeardLine } from '@/types'
import { server } from './msw/server'

const API = 'http://localhost:3001'
const RUN = 'run-1'

const line = (id: number, over: object = {}) => ({
  id, at: 1797899971 + id, speaker: 'Brom', through: 'Ada', area: 'Risenholm, Town', how: 'talk', text: `<cððð>Line ${id}.</c>`, ...over,
})

// A stand-in for wkserver and the game behind it: who is listened to, and the
// lines waiting. `asked` is every read's run and after, and `changes` every
// start and stop.
let game: { run: string, listening: { pcid: string, name: string, online: boolean }[], lines: ReturnType<typeof line>[] }
let asked: { run: string | null, after: string | null }[]
let changes: string[]

const NAMES: Record<string, string> = { 'pc-1': 'Ada', 'pc-2': 'Cara' }

function mockGame() {
  const state = (lines: unknown[] = []) => HttpResponse.json({ run: game.run, listening: game.listening, lines })
  server.use(
    http.get(`${API}/online_players`, () => HttpResponse.json([
      { pcid: 'pc-1', public_cd_key: 'KEY1', online_player_name: 'P One', character_name: 'Ada', ip_address: '10.0.0.1', logged_on_at: '2026-12-22 10:00:00' },
      { pcid: 'pc-2', public_cd_key: 'KEY2', online_player_name: 'P Two', character_name: 'Cara', ip_address: '10.0.0.2', logged_on_at: '2026-12-22 10:00:00' },
    ])),
    http.get(`${API}/eavesdrop`, ({ request }) => {
      const query = new URL(request.url).searchParams
      asked.push({ run: query.get('run'), after: query.get('after') })
      const after = query.get('run') === game.run ? Number(query.get('after')) : 0
      return state(game.lines.filter(l => l.id > after))
    }),
    http.post(`${API}/characters/:pcid/eavesdrop`, ({ params }) => {
      const pcid = params.pcid as string
      changes.push(`start ${pcid}`)
      game.listening = [...game.listening, { pcid, name: NAMES[pcid], online: true }]
      return state()
    }),
    http.delete(`${API}/characters/:pcid/eavesdrop`, ({ params }) => {
      changes.push(`stop ${params.pcid}`)
      game.listening = game.listening.filter(who => who.pcid !== params.pcid)
      return state()
    }),
    http.delete(`${API}/eavesdrop`, () => {
      changes.push('stop all')
      game.listening = []
      return state()
    }),
  )
}

beforeEach(() => {
  game = { run: RUN, listening: [], lines: [] }
  asked = []
  changes = []
})

afterEach(() => { vi.useRealTimers() })

async function logIn() {
  const user = userEvent.setup()
  render(<App />)
  await user.type(screen.getByLabelText(/^email$/i), 'dm@example.com')
  await user.type(screen.getByLabelText(/^password$/i), 'password123')
  await user.click(screen.getByRole('button', { name: /sign in/i }))
  await screen.findByText('Ada')
  return user
}

const panel = () => screen.getByRole('region', { name: 'Chat' })

describe('Eavesdropping from the player list', () => {
  it('starts on a click, shows what is overheard, and stops on another', async () => {
    mockGame()
    const user = await logIn()

    const [ada] = await screen.findAllByRole('button', { name: 'Eavesdrop' })
    expect(ada).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('region', { name: 'Chat' })).not.toBeInTheDocument()

    game.lines = [line(1)]
    await user.click(ada)

    expect(await within(await screen.findByRole('log')).findByText('Line 1.')).toBeInTheDocument()
    expect(changes).toEqual(['start pc-1'])
    expect(ada).toHaveAttribute('aria-pressed', 'true')
    expect(ada).toHaveAttribute('title', 'Stop eavesdropping on Ada')

    // What was said between the last read and the stop is still fetched.
    game.lines = [line(1), line(2)]
    await user.click(ada)

    expect(await screen.findByText('Line 2.')).toBeInTheDocument()
    expect(changes).toEqual(['start pc-1', 'stop pc-1'])
    expect(ada).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getAllByText(/^Line \d\.$/)).toHaveLength(2)

    await user.click(within(panel()).getByRole('button', { name: 'Clear' }))
    expect(screen.queryByRole('region', { name: 'Chat' })).not.toBeInTheDocument()
  })

  it('goes on across pages, and picks up an eavesdrop left running', async () => {
    mockGame()
    game.listening = [{ pcid: 'pc-1', name: 'Ada', online: false }]
    game.lines = [line(4)]
    const user = await logIn()

    expect(await screen.findByText('Line 4.')).toBeInTheDocument()
    expect(within(panel()).getByText(/Ada \(Offline\)/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /^settings$/i }))
    expect(screen.getByText('Line 4.')).toBeInTheDocument()
  })

  it('leaves the button out for a server that cannot eavesdrop', async () => {
    mockGame()
    server.use(http.get(`${API}/eavesdrop`, () => new HttpResponse(null, { status: 404 })))
    await logIn()

    expect(await screen.findAllByRole('button', { name: 'Location' })).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Eavesdrop' })).not.toBeInTheDocument()
  })

  it('says why it could not start', async () => {
    mockGame()
    server.use(http.post(`${API}/characters/:pcid/eavesdrop`, () =>
      HttpResponse.json({ error: 'That character is not online.' }, { status: 409 })))
    const user = await logIn()

    await user.click((await screen.findAllByRole('button', { name: 'Eavesdrop' }))[0])

    expect(await within(await screen.findByRole('region', { name: 'Chat' })).findByRole('alert'))
      .toHaveTextContent('That character is not online.')
  })
})

describe('useEavesdrop', () => {
  const listenTo = (...pcids: string[]) => { game.listening = pcids.map(pcid => ({ pcid, name: NAMES[pcid], online: true })) }

  it('asks again every couple of seconds, for only what came after the last line', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    mockGame()
    listenTo('pc-1')
    game.lines = [line(1), line(2)]
    const { result } = renderHook(() => useEavesdrop('t', true))

    await waitFor(() => expect(result.current.lines).toHaveLength(2))
    game.lines = [...game.lines, line(3)]
    await act(() => vi.advanceTimersByTimeAsync(2100))

    await waitFor(() => expect(result.current.lines.map(l => l.id)).toEqual([1, 2, 3]))
    expect(asked[0]).toEqual({ run: '', after: '0' })
    expect(asked[asked.length - 1]).toEqual({ run: RUN, after: '2' })
    expect(result.current.received).toBe(3)
  })

  it('asks once and no more while listening to nobody, and does not show what an earlier one heard', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    mockGame()
    game.lines = [line(1)]
    const { result } = renderHook(() => useEavesdrop('t', true))

    await waitFor(() => expect(result.current.available).toBe(true))
    await act(() => vi.advanceTimersByTimeAsync(7000))

    expect(asked).toHaveLength(1)
    expect(result.current.lines).toEqual([])
  })

  it('says when a restart of the game has ended them, and keeps what was heard before it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    mockGame()
    listenTo('pc-1', 'pc-2')
    game.lines = [line(9)]
    const { result } = renderHook(() => useEavesdrop('t', true))
    await waitFor(() => expect(result.current.lines).toHaveLength(1))

    game = { run: 'run-2', listening: [], lines: [] }
    await act(() => vi.advanceTimersByTimeAsync(2100))
    await waitFor(() => expect(result.current.ended).toBe(true))
    expect(result.current.listening).toEqual([])
    expect(result.current.lines).toHaveLength(1)

    // Ids begin again, below the last one seen.
    game.lines = [line(1)]
    act(() => result.current.start('pc-1'))
    await waitFor(() => expect(result.current.lines.map(l => l.key)).toEqual(['run-1:9', 'run-2:1']))
    expect(result.current.ended).toBe(false)
  })

  it('goes on listening through an ask that fails, and says so meanwhile', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    mockGame()
    listenTo('pc-1')
    const { result } = renderHook(() => useEavesdrop('t', true))
    await waitFor(() => expect(result.current.listening).toHaveLength(1))

    server.use(http.get(`${API}/eavesdrop`, () =>
      HttpResponse.json({ error: 'The game server is not answering.' }, { status: 503 }), { once: true }))
    await act(() => vi.advanceTimersByTimeAsync(2100))
    await waitFor(() => expect(result.current.readError).toBe('The game server is not answering.'))
    expect(result.current.listening).toHaveLength(1)

    game.lines = [line(1)]
    await act(() => vi.advanceTimersByTimeAsync(10100))
    await waitFor(() => expect(result.current.lines).toHaveLength(1))
    expect(result.current.readError).toBeNull()
  })

  it('keeps nothing of one DM\'s for the next to log in', async () => {
    mockGame()
    listenTo('pc-1')
    game.lines = [line(1)]
    const { result, rerender } = renderHook(({ token }) => useEavesdrop(token, token !== null), { initialProps: { token: 'a' as string | null } })
    await waitFor(() => expect(result.current.lines).toHaveLength(1))

    rerender({ token: null })
    expect(result.current.lines).toEqual([])
    expect(result.current.listening).toEqual([])

    rerender({ token: 'b' })
    await waitFor(() => expect(result.current.lines).toHaveLength(1))
    // Asked from the start again, once for each of them.
    expect(asked.filter(q => q.run === '' && q.after === '0')).toHaveLength(2)
  })
})

describe('ChatPanel, with a server that has no DM channel', () => {
  const heard = (id: number, over: object = {}) => ({ ...line(id, over), key: `${RUN}:${id}` }) as HeardLine
  const props = (over: Partial<Eavesdrop> = {}): Eavesdrop => ({
    available: true, listening: [{ pcid: 'pc-1', name: 'Ada', online: true }], lines: [], received: 0, ended: false,
    readError: null, changeError: null, start: vi.fn(), stop: vi.fn(), stopAll: vi.fn(), clear: vi.fn(), ...over,
  })
  const none: DMChannel = { available: false, lines: [], received: 0, told: [], error: null, tell: vi.fn(), shout: vi.fn() }
  const panelOf = (eavesdrop: Eavesdrop) => <ChatPanel eavesdrop={eavesdrop} dmChannel={none} writeTo={null} onWriteTo={vi.fn()} />

  it('draws a line in the game\'s colours, and its text as text', () => {
    render(panelOf(props({ lines: [
      heard(1, { how: 'whisper', text: '<còâþ>Come here. </c><c€ð€>*beckons*</c><còâþ> <b>Now</b>.</c>' }),
    ] })))

    expect(screen.getByText('*beckons*')).toHaveStyle({ color: 'rgb(128, 240, 128)' })
    expect(screen.getByText('Come here.')).toHaveStyle({ color: 'rgb(242, 226, 254)' })
    expect(screen.getByText('<b>Now</b>.')).toBeInTheDocument()
    expect(screen.getByText('(Whisper)')).toBeInTheDocument()
  })

  it('says whom lines were overheard through, and where, only when that changes', () => {
    render(panelOf(props({ lines: [
      heard(1), heard(2), heard(3, { through: 'Ada, Cara' }), heard(4, { through: 'Ada, Cara', area: 'The Mill' }),
    ] })))

    expect(screen.getAllByText(/^Through /).map(p => p.textContent)).toEqual([
      'Through Ada in Risenholm, Town', 'Through Ada, Cara in Risenholm, Town', 'Through Ada, Cara in The Mill',
    ])
  })

  it('counts what arrives while it is minimised', async () => {
    const user = userEvent.setup()
    const { rerender } = render(panelOf(props({ lines: [heard(1)], received: 1 })))

    await user.click(screen.getByRole('button', { name: 'Minimise' }))
    expect(screen.queryByRole('log')).not.toBeInTheDocument()
    expect(screen.queryByText(/ overheard$/)).not.toBeInTheDocument()

    rerender(panelOf(props({ lines: [heard(1), heard(2), heard(3)], received: 3 })))
    expect(screen.getByText('2 overheard')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Expand' }))
    expect(screen.getByRole('log')).toBeInTheDocument()
    expect(screen.queryByText(/ overheard$/)).not.toBeInTheDocument()
  })

  it('stops one, or everyone when there are several', async () => {
    const user = userEvent.setup()
    const one = props()
    const { rerender } = render(panelOf(one))
    expect(screen.queryByRole('button', { name: 'Stop All' })).not.toBeInTheDocument()

    const both = props({ listening: [{ pcid: 'pc-1', name: 'Ada', online: true }, { pcid: 'pc-2', name: 'Cara', online: true }] })
    rerender(panelOf(both))
    await user.click(screen.getByRole('button', { name: 'Stop eavesdropping on Cara' }))
    await user.click(screen.getByRole('button', { name: 'Stop All' }))

    expect(both.stop).toHaveBeenCalledWith('pc-2')
    expect(both.stopAll).toHaveBeenCalled()
  })
})

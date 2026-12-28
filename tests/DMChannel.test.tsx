import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import App from '@/App'
import ChatPanel from '@/ChatPanel'
import { useDMChannel, type DMChannel } from '@/useDMChannel'
import type { Eavesdrop } from '@/useEavesdrop'
import type { DMChannelLine, HeardLine } from '@/types'
import { server } from './msw/server'

const API = 'http://localhost:3001'
const AT = 1797899971

const line = (id: number, over: Partial<DMChannelLine> = {}): DMChannelLine => ({
  id, at: AT + id, to: 'dms', pcid: 'pc-1', speaker: 'Ada', shown_as: '', dm: false, area: 'Risenholm, Town', text: `Line ${id}.`, ...over,
})

// A stand-in for wkserver and the game behind it. `asked` is every read's after,
// and `sent` every tell and shout.
let lines: DMChannelLine[]
let asked: (string | null)[]
let sent: { to: string, text: string }[]
let refusal: string | null

function mockGame() {
  const answer = async (request: Request, to: string, body: object, shout = false) => {
    if (refusal) return HttpResponse.json({ error: refusal }, { status: 409 })
    const { text } = await request.json() as { text: string }
    sent.push({ to, text })
    const at = AT + 50 + sent.length
    if (shout) lines = [...lines, line(100 + sent.length, { at, to: 'everyone', pcid: null, speaker: 'Test User (DM)', dm: true, area: '', text })]
    return HttpResponse.json({ ok: true, at, ...body })
  }
  server.use(
    http.get(`${API}/online_players`, () => HttpResponse.json([
      { pcid: 'pc-1', public_cd_key: 'KEY1', online_player_name: 'P One', character_name: 'Ada', ip_address: '10.0.0.1', logged_on_at: '2026-12-22 10:00:00' },
      { pcid: 'pc-2', public_cd_key: 'KEY2', online_player_name: 'P Two', character_name: 'Cara', ip_address: '10.0.0.2', logged_on_at: '2026-12-22 10:00:00' },
    ])),
    http.get(`${API}/dm_channel`, ({ request }) => {
      const after = new URL(request.url).searchParams.get('after')
      asked.push(after)
      return HttpResponse.json({
        lines: lines.filter(l => l.id > Number(after ?? 0)),
        upto: Math.max(Number(after ?? 0), ...lines.map(l => l.id)),
      })
    }),
    http.post(`${API}/characters/:pcid/tell`, ({ params, request }) =>
      answer(request, params.pcid as string, { name: params.pcid === 'pc-1' ? 'Ada' : 'Cara' })),
    http.post(`${API}/shout`, ({ request }) => answer(request, 'everyone', {}, true)),
  )
}

beforeEach(() => {
  lines = []
  asked = []
  sent = []
  refusal = null
})

afterEach(() => { vi.useRealTimers() })

async function logIn() {
  const user = userEvent.setup()
  render(<App />)
  await user.type(screen.getByLabelText(/^email$/i), 'dm@example.com')
  await user.type(screen.getByLabelText(/^password$/i), 'password123')
  await user.click(screen.getByRole('button', { name: /sign in/i }))
  await screen.findByText('Cara')
  return user
}

const panel = () => screen.getByRole('region', { name: 'Chat' })
const log = () => within(screen.getByRole('log'))

describe('The DM channel, tells, and shouts, in the app', () => {
  it('has the channel on every page, minimised, for a DM who is eavesdropping on nobody', async () => {
    mockGame()
    lines = [line(1)]
    const user = await logIn()

    await screen.findByRole('region', { name: 'Chat' })
    expect(screen.queryByRole('log')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /^settings$/i }))
    await user.click(within(panel()).getByRole('button', { name: 'Expand' }))
    expect(log().getByText('Line 1.', { exact: false })).toBeInTheDocument()
    expect(log().getByText('DM Channel')).toBeInTheDocument()
  })

  it('sends a tell from the player list, and keeps the box for another', async () => {
    mockGame()
    const user = await logIn()

    await user.click((await screen.findAllByRole('button', { name: 'Tell' }))[1])
    const box = screen.getByRole('textbox', { name: 'Tell to Cara' })
    expect(box).toHaveFocus()
    await user.keyboard('Are you free?{Enter}')

    expect(await log().findByText('Your Tell to Cara')).toBeInTheDocument()
    expect(log().getByText('Are you free?')).toBeInTheDocument()
    await waitFor(() => expect(box).toHaveValue(''))
    expect(box).toHaveFocus()
    await user.keyboard('No hurry.{Enter}')
    await waitFor(() => expect(sent).toEqual([{ to: 'pc-2', text: 'Are you free?' }, { to: 'pc-2', text: 'No hurry.' }]))
  })

  it('answers a player who wrote to the DMs with a tell', async () => {
    mockGame()
    lines = [line(1, { text: 'Help, I am stuck.' }), line(2, { pcid: null, speaker: 'Rook', dm: true, text: 'On my way.' })]
    const user = await logIn()
    await user.click(await screen.findByRole('button', { name: 'Expand' }))

    // Not on a DM's line: they are no character to send one to.
    expect(log().getAllByRole('button')).toHaveLength(1)
    await user.click(log().getByRole('button', { name: 'Reply to Ada with a tell' }))
    await user.keyboard('Coming.{Enter}')

    expect(await log().findByText('Your Tell to Ada')).toBeInTheDocument()
    expect(sent).toEqual([{ to: 'pc-1', text: 'Coming.' }])
  })

  it('shouts, shows it, and closes the box so that the next thing typed is not one', async () => {
    mockGame()
    const user = await logIn()

    await user.click(await screen.findByRole('button', { name: 'Shout' }))
    await user.type(screen.getByRole('textbox', { name: 'Shout to everyone in the game' }), 'Restarting soon.{Enter}')

    expect(await log().findByText('Shout to Everyone')).toBeInTheDocument()
    expect(log().getByText('Restarting soon.', { exact: false })).toBeInTheDocument()
    // The name says it already.
    expect(log().queryByText(/^ \(DM\)$/)).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /Shout/ })).not.toBeInTheDocument()
    expect(sent).toEqual([{ to: 'everyone', text: 'Restarting soon.' }])
  })

  it('keeps a line the game refused, and what was half written to each', async () => {
    mockGame()
    refusal = 'That character is not online.'
    const user = await logIn()

    const [ada, cara] = await screen.findAllByRole('button', { name: 'Tell' })
    await user.click(ada)
    await user.keyboard('Hello.{Enter}')
    expect(await within(panel()).findByRole('alert')).toHaveTextContent('That character is not online.')

    await user.click(cara)
    expect(screen.getByRole('textbox', { name: 'Tell to Cara' })).toHaveValue('')
    expect(within(panel()).queryByRole('alert')).not.toBeInTheDocument()
    await user.click(ada)
    expect(screen.getByRole('textbox', { name: 'Tell to Ada' })).toHaveValue('Hello.')
  })

  it('does not close a tell begun while a shout was on its way', async () => {
    mockGame()
    let answer = () => {}
    server.use(http.post(`${API}/shout`, async () => {
      await new Promise<void>(done => { answer = done })
      return HttpResponse.json({ ok: true, at: AT })
    }))
    const user = await logIn()
    await user.click(await screen.findByRole('button', { name: 'Shout' }))
    await user.keyboard('Restarting.{Enter}')
    await user.click(screen.getAllByRole('button', { name: 'Tell' })[0])
    const before = asked.length

    await act(async () => { answer() })

    // It asks for the shout at once, so by then it has been dealt with.
    await waitFor(() => expect(asked.length).toBeGreaterThan(before))
    expect(screen.getByRole('textbox', { name: 'Tell to Ada' })).toBeInTheDocument()
  })

  it('leaves it all out for a server too old to have it', async () => {
    mockGame()
    server.use(http.get(`${API}/dm_channel`, () => new HttpResponse(null, { status: 404 })))
    await logIn()

    expect(await screen.findAllByRole('button', { name: 'Location' })).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Tell' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Chat' })).not.toBeInTheDocument()
  })
})

describe('useDMChannel', () => {
  it('asks again every few seconds for only what is new, and counts only that', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    mockGame()
    lines = [line(1), line(2)]
    const { result } = renderHook(() => useDMChannel('t', true))
    await waitFor(() => expect(result.current.lines).toHaveLength(2))
    expect(result.current.received).toBe(0)

    lines = [...lines, line(3)]
    await act(() => vi.advanceTimersByTimeAsync(3100))

    await waitFor(() => expect(result.current.lines.map(l => l.id)).toEqual([1, 2, 3]))
    expect(result.current.received).toBe(1)
    expect(asked.slice(0, 2)).toEqual([null, '2'])
  })

  it('goes on after an ask that fails, and says so meanwhile', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    mockGame()
    lines = [line(1)]
    const { result } = renderHook(() => useDMChannel('t', true))
    await waitFor(() => expect(result.current.lines).toHaveLength(1))

    server.use(http.get(`${API}/dm_channel`, () => HttpResponse.json({ error: 'No database.' }, { status: 500 }), { once: true }))
    await act(() => vi.advanceTimersByTimeAsync(3100))
    await waitFor(() => expect(result.current.error).toBe('No database.'))
    expect(result.current.available).toBe(true)

    lines = [...lines, line(2)]
    await act(() => vi.advanceTimersByTimeAsync(10100))
    await waitFor(() => expect(result.current.lines).toHaveLength(2))
    expect(result.current.error).toBeNull()
  })

  it('does not ask again of a server that has no such thing', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let asks = 0
    server.use(http.get(`${API}/dm_channel`, () => { asks++; return new HttpResponse(null, { status: 404 }) }))
    const { result } = renderHook(() => useDMChannel('t', true))
    await waitFor(() => expect(asks).toBe(1))
    await act(() => vi.advanceTimersByTimeAsync(30000))

    expect(asks).toBe(1)
    expect(result.current.available).toBe(false)
    expect(result.current.error).toBeNull()
  })

  it('keeps nothing of one DM\'s for the next to log in', async () => {
    mockGame()
    lines = [line(1)]
    const { result, rerender } = renderHook(({ token }) => useDMChannel(token, token !== null), { initialProps: { token: 'a' as string | null } })
    await waitFor(() => expect(result.current.lines).toHaveLength(1))
    await act(() => result.current.tell('pc-1', 'Ada', 'Hello.'))
    expect(result.current.told).toHaveLength(1)

    rerender({ token: null })
    expect(result.current.lines).toEqual([])
    expect(result.current.told).toEqual([])
    expect(result.current.available).toBe(false)

    rerender({ token: 'b' })
    await waitFor(() => expect(result.current.lines).toHaveLength(1))
    expect(asked.filter(after => after === null)).toHaveLength(2)
  })
})

describe('ChatPanel', () => {
  const heard = (id: number, over: Partial<HeardLine> = {}): HeardLine => ({
    id, at: AT + id, speaker: 'Brom', through: 'Ada', area: 'The Mill', how: 'talk', text: `Heard ${id}.`, key: `run:${id}`, ...over,
  })
  const eavesdrop = (over: Partial<Eavesdrop> = {}): Eavesdrop => ({
    available: true, listening: [{ pcid: 'pc-1', name: 'Ada', online: true }], lines: [], received: 0, ended: false,
    readError: null, changeError: null, start: vi.fn(), stop: vi.fn(), stopAll: vi.fn(), clear: vi.fn(), ...over,
  })
  const channel = (over: Partial<DMChannel> = {}): DMChannel => ({
    available: true, lines: [], received: 0, told: [], error: null, tell: vi.fn(), shout: vi.fn(), ...over,
  })
  const panelOf = (e: Eavesdrop, d: DMChannel) => <ChatPanel eavesdrop={e} dmChannel={d} writeTo={null} onWriteTo={vi.fn()} />

  it('weaves everything together by when it was said, without repeating whom it was overheard through', () => {
    render(panelOf(
      eavesdrop({ lines: [heard(1), heard(4), heard(6)] }),
      channel({
        lines: [line(2, { shown_as: 'A Stranger', text: 'Asked.' }), line(5, { pcid: null, speaker: 'Rook', dm: true, text: 'Answered.' })],
        told: [{ key: 'told:1', at: AT + 3, pcid: 'pc-1', name: 'Ada', text: 'Told.' }],
      })))

    const texts = [...screen.getByRole('log').querySelectorAll('p')].map(p => p.textContent!.replace(/^\d\d:\d\d/, ''))
    expect(texts).toEqual([
      'Through Ada in The Mill',
      'Brom: Heard 1.',
      'DM ChannelAda (as A Stranger) in Risenholm, Town: Asked.Reply',
      'Your Tell to AdaTold.',
      'Brom: Heard 4.',
      'DM ChannelRook (DM): Answered.',
      'Brom: Heard 6.',
    ])
  })

  it('counts each apart while it is minimised', async () => {
    const user = userEvent.setup()
    const { rerender } = render(panelOf(eavesdrop({ lines: [heard(1)], received: 1 }), channel({ lines: [line(1)] })))
    await user.click(screen.getByRole('button', { name: 'Minimise' }))

    rerender(panelOf(eavesdrop({ lines: [heard(1), heard(2)], received: 2 }), channel({ lines: [line(1), line(2), line(3)], received: 2 })))
    expect(screen.getByText('1 overheard')).toBeInTheDocument()
    expect(screen.getByText('2 new on the DM channel')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Expand' }))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('opens when an eavesdrop starts, however it was left', async () => {
    const user = userEvent.setup()
    const { rerender } = render(panelOf(eavesdrop({ listening: [] }), channel()))
    await user.click(screen.getByRole('button', { name: 'Expand' }))
    await user.click(screen.getByRole('button', { name: 'Minimise' }))
    expect(screen.queryByRole('log')).not.toBeInTheDocument()

    rerender(panelOf(eavesdrop(), channel()))
    expect(screen.getByRole('log')).toBeInTheDocument()
  })

  it('stays, with the DM channel, once what was overheard is cleared', async () => {
    const user = userEvent.setup()
    const over = eavesdrop({ listening: [], lines: [heard(1)] })
    const { rerender } = render(panelOf(over, channel({ lines: [line(1)] })))
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(over.clear).toHaveBeenCalled()

    rerender(panelOf(eavesdrop({ listening: [] }), channel({ lines: [line(1)] })))
    expect(panel()).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument()
  })
})

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import NoticeboardsPage from '@/NoticeboardsPage'
import { server } from './msw/server'

const API = 'http://localhost:3001'

const TOWN = {
  key: 'PW_PL_NOTICEBOARD', name: 'Noticeboard', area: 'Risenholm, Town', player: false, standing: true, placer: '',
  posts: 2, latest: 1797000500,
}
const MARKET = { ...TOWN, key: 'PW_PL_MARKETBOARD', posts: 0, latest: 0 }
const SHOP = { ...TOWN, key: '11111111-2222-3333-4444-555555555555', name: 'Shop Board', player: true, placer: 'Odo Fenn', posts: 0, latest: 0 }
const PACKED = {
  key: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', name: '', area: '', player: true, standing: false, placer: '', posts: 1, latest: 1796000000,
}
const STATE = { boards: [TOWN, MARKET, SHOP, PACKED], limits: { title: 256, body: 8000 } }

const MIRA = '115714fd-13dc-46a1-aeef-9346142a1528'
const COOPER = {
  id: 12, title: 'Wanted: a cooper', body: 'Ask at the mill.\nGood pay.', created: 1797000500,
  by: { id: MIRA, name: 'Mira Holt', kind: 'character' },
}
const CLOSED = { id: 9, title: 'Market closed', body: '', created: 1797000000, by: { id: 'Wellkeeper:DMKEY001', name: 'Ada [DMKEY001]', kind: 'dm' } }
const OLD = { id: 3, title: '', body: 'Who took my hat?', created: 1796000000, by: { id: 'e0c1d2', name: '', kind: '' } }
const POSTS: Record<string, object[]> = { [TOWN.key]: [COOPER, CLOSED], [MARKET.key]: [], [SHOP.key]: [], [PACKED.key]: [OLD] }

// As the page writes them, in whatever time zone the tests run in.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const day = (s: number) => { const d = new Date(s * 1000); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}` }

// Every change the page sent, and how the stand-in game answers the rest.
let changes: { method: string, path: string, body: unknown }[]
let answer: () => { status?: number, body: object }

function serve(list: object = STATE, status = 200) {
  changes = []
  answer = () => ({ body: { ...STATE, key: TOWN.key, posts: POSTS[TOWN.key], message: 'Done.' } })
  const change = async ({ request }: { request: Request }) => {
    changes.push({ method: request.method, path: decodeURIComponent(new URL(request.url).pathname), body: await request.json().catch(() => null) })
    const { status = 200, body } = answer()
    return HttpResponse.json(body, { status })
  }
  server.use(
    http.get(`${API}/noticeboards`, () => HttpResponse.json(list, { status })),
    http.get(`${API}/noticeboards/:key/posts`, ({ params }) => {
      const key = String(params.key)
      return HttpResponse.json({ key, posts: POSTS[key] ?? [] })
    }),
    http.post(`${API}/noticeboards/:key/posts`, change),
    http.delete(`${API}/noticeboards/:key/posts/:id`, change),
  )
}

const open = async (onSheet?: (view: { pcid: string, name: string }) => void) => {
  render(<NoticeboardsPage authToken="t" onSheet={onSheet} />)
  await screen.findByRole('heading', { name: 'Wanted: a cooper' })
}

const card = (title: string) => screen.getByRole('heading', { name: title }).closest('section') as HTMLElement
const list = () => screen.getByRole('complementary', { name: 'Noticeboards' })

beforeEach(() => { serve() })

describe('NoticeboardsPage', () => {
  it('lists the boards as sent, telling two of a name apart, and opens the first with its posts', async () => {
    await open()

    const rows = within(list()).getAllByRole('button')
    expect(rows.map((r) => r.textContent)).toEqual([
      `Noticeboard (PW_PL_NOTICEBOARD)Risenholm, Town, 2 posts, newest ${day(TOWN.latest)}`,
      'Noticeboard (PW_PL_MARKETBOARD)Risenholm, Town, 0 posts',
      'Shop BoardRisenholm, Town, 0 posts',
      `Packed Board1 post, newest ${day(PACKED.latest)}`,
    ])
    expect(rows[0]).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Built into Risenholm, Town (PW_PL_NOTICEBOARD).')).toBeInTheDocument()

    const posts = card('Posts (2)')
    const items = within(posts).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent(`Posted ${day(COOPER.created)}`)
    expect(items[0]).toHaveTextContent('by Mira Holt')
    expect(within(items[0]).getByText(/Ask at the mill/)).toHaveTextContent('Ask at the mill. Good pay.')
    expect(items[1]).toHaveTextContent('by Ada [DMKEY001], from Wellkeeper')
    expect(within(items[1]).getByText('No text.')).toBeInTheDocument()
  })

  it('filters the list, and opens a packed board, which takes no new post', async () => {
    const user = userEvent.setup()
    await open()

    await user.type(screen.getByLabelText('Filter noticeboards'), 'packed')
    expect(within(list()).getAllByRole('button').map((r) => r.textContent)).toEqual([`Packed Board1 post, newest ${day(PACKED.latest)}`])
    expect(within(list()).getByText(/of/)).toHaveTextContent('1 of 4 noticeboards')

    await user.click(within(list()).getByRole('button', { name: /Packed Board/ }))
    expect(await screen.findByRole('heading', { name: 'Packed Board' })).toBeInTheDocument()
    expect(screen.getByText(/Packed back into its crate/)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'New Post' })).not.toBeInTheDocument()

    const item = within(card('Posts (1)')).getByRole('listitem')
    expect(within(item).getByRole('heading', { name: 'Untitled' })).toBeInTheDocument()
    expect(item).toHaveTextContent('by someone the game has no name for')
  })

  it('says who set a player\'s board down', async () => {
    const user = userEvent.setup()
    await open()

    await user.click(within(list()).getByRole('button', { name: /Shop Board/ }))
    expect(await screen.findByText('Set down in Risenholm, Town by Odo Fenn.')).toBeInTheDocument()
    expect(within(card('Posts (0)')).getByText('Nothing is pinned to this board.')).toBeInTheDocument()
  })

  it('posts what was typed, and empties New Post once it is up', async () => {
    const user = userEvent.setup()
    await open()

    const post = screen.getByRole('button', { name: 'Post' })
    expect(post).toBeDisabled()

    await user.type(screen.getByLabelText('Title'), 'Lost: a hat')
    await user.type(screen.getByLabelText('Text'), 'Brown.{Enter}Reward.')
    answer = () => ({ status: 201, body: { ...STATE, key: TOWN.key, posts: POSTS[TOWN.key], message: 'Posted "Lost: a hat".' } })
    await user.click(post)

    expect(await screen.findByRole('status')).toHaveTextContent('Posted "Lost: a hat".')
    expect(changes).toEqual([{ method: 'POST', path: `/noticeboards/${TOWN.key}/posts`, body: { title: 'Lost: a hat', body: 'Brown.\nReward.' } }])
    expect(screen.getByLabelText('Title')).toHaveValue('')
    expect(screen.getByLabelText('Text')).toHaveValue('')
  })

  it('removes a post only once asked to confirm', async () => {
    const user = userEvent.setup()
    await open()

    await user.click(screen.getByRole('button', { name: 'Remove Wanted: a cooper' }))
    expect(changes).toEqual([])
    const confirm = screen.getByRole('group', { name: 'Confirm' })
    expect(confirm).toHaveTextContent('Remove Wanted: a cooper? It comes down from the board in game.')

    answer = () => ({ body: { ...STATE, key: TOWN.key, posts: [CLOSED], message: 'Removed "Wanted: a cooper".' } })
    await user.click(within(confirm).getByRole('button', { name: 'Remove Post' }))

    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Wanted: a cooper' })).not.toBeInTheDocument())
    expect(changes).toEqual([{ method: 'DELETE', path: `/noticeboards/${TOWN.key}/posts/12`, body: null }])
    expect(screen.getByRole('status')).toHaveTextContent('Removed "Wanted: a cooper".')
  })

  it('files a player board\'s posts under its key, escaped in the route', async () => {
    const user = userEvent.setup()
    await open()

    await user.click(within(list()).getByRole('button', { name: /Shop Board/ }))
    await screen.findByText('Set down in Risenholm, Town by Odo Fenn.')
    await user.type(screen.getByLabelText('Title'), 'Open late')
    answer = () => ({ status: 201, body: { ...STATE, key: SHOP.key, posts: [], message: 'Posted "Open late".' } })
    await user.click(screen.getByRole('button', { name: 'Post' }))

    await waitFor(() => expect(changes).toHaveLength(1))
    expect(changes[0]).toEqual({ method: 'POST', path: `/noticeboards/${SHOP.key}/posts`, body: { title: 'Open late', body: '' } })
    expect(screen.getByRole('heading', { name: 'Shop Board' })).toBeInTheDocument()
  })

  it('opens a poster\'s Character Sheet', async () => {
    const user = userEvent.setup()
    const onSheet = vi.fn()
    await open(onSheet)

    await user.click(screen.getByRole('button', { name: 'Character Sheet for Mira Holt' }))
    expect(onSheet).toHaveBeenCalledWith({ pcid: MIRA, name: 'Mira Holt' })
  })

  it('shows what the game refused in its own words', async () => {
    const user = userEvent.setup()
    await open()

    answer = () => ({ status: 409, body: { error: 'That post is no longer there. Someone has taken it down.' } })
    await user.click(screen.getByRole('button', { name: 'Remove Market closed' }))
    await user.click(within(screen.getByRole('group', { name: 'Confirm' })).getByRole('button', { name: 'Remove Post' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('That post is no longer there. Someone has taken it down.')
    expect(screen.queryByRole('group', { name: 'Confirm' })).not.toBeInTheDocument()
  })

  it('says why when the game cannot be asked', async () => {
    serve({ error: 'The game is running a module without the Noticeboards script yet.' }, 503)
    render(<NoticeboardsPage authToken="t" />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Error: The game is running a module without the Noticeboards script yet.')
    expect(screen.queryByRole('complementary', { name: 'Noticeboards' })).not.toBeInTheDocument()
  })
})

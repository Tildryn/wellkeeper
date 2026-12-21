import { describe, it, expect, beforeEach, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import EventsPage from '@/EventsPage'
import { server } from './msw/server'

const API = 'http://localhost:3001'

const BELL = {
  id: 7, name: 'The Drowned Bell', day: 14, month: 12, year: 2026, date: '14/12/2026', by: 'Ada [DMKEY001]', members: 2,
  dm_desc: 'Run from the lighthouse.', pc_desc: 'The bell rang under the water.',
}
const FAIR = {
  id: 3, name: 'Harvest Fair', day: 2, month: 10, year: 2026, date: '02/10/2026', by: 'Bea [DMKEY002]', members: 0,
  dm_desc: 'Stalls by the mill.', pc_desc: '',
}
const MIRA = { uuid: '115714fd-13dc-46a1-aeef-9346142a1528', name: 'Mira Holt', note: 'You saw the lantern go out.', online: true }
const ODO = { uuid: '20a3b778-fdd8-4b0a-b449-9fc2a3fa706f', name: 'Odo Fenn', note: '', online: false }
const STATE = { events: [BELL, FAIR], limits: { name: 100, text: 2048 } }
const DETAILS: Record<number, object> = {
  7: { ...BELL, participants: [MIRA, ODO] },
  3: { ...FAIR, participants: [] },
}

// Every change the page sent, and how the stand-in game answers the rest.
let changes: { method: string, path: string, body: unknown }[]
let answer: () => { status?: number, body: object }
let searches: string[]

function serve(list: object = STATE, status = 200) {
  changes = []
  searches = []
  answer = () => ({ body: { ...STATE, event: DETAILS[7], message: 'Done.' } })
  const change = async ({ request }: { request: Request }) => {
    changes.push({ method: request.method, path: new URL(request.url).pathname, body: await request.json().catch(() => null) })
    const { status = 200, body } = answer()
    return HttpResponse.json(body, { status })
  }
  server.use(
    http.get(`${API}/dm_events`, () => HttpResponse.json(list, { status })),
    http.get(`${API}/dm_events/:id`, ({ params }) => {
      const event = DETAILS[Number(params.id)]
      return event ? HttpResponse.json({ event }) : HttpResponse.json({ error: 'Gone.' }, { status: 404 })
    }),
    http.get(`${API}/dm_events/:id/candidates`, ({ request }) => {
      const name = new URL(request.url).searchParams.get('name') ?? ''
      searches.push(name)
      return HttpResponse.json({
        characters: [
          { uuid: MIRA.uuid, name: 'Mira Holt', member: true },
          { uuid: 'aaaa1111-0000-0000-0000-000000000000', name: 'Miro Vale', member: false },
          { uuid: 'bbbb2222-0000-0000-0000-000000000000', name: 'Miro Vale', member: false },
        ],
        more: 4,
      })
    }),
    http.post(`${API}/dm_events`, change),
    http.patch(`${API}/dm_events/:id`, change),
    http.delete(`${API}/dm_events/:id`, change),
    http.post(`${API}/dm_events/:id/participants`, change),
    http.patch(`${API}/dm_events/:id/participants/:pcid`, change),
    http.delete(`${API}/dm_events/:id/participants/:pcid`, change),
  )
}

const open = async (onSheet?: (view: { pcid: string, name: string }) => void) => {
  render(<EventsPage authToken="t" onSheet={onSheet} />)
  await screen.findByRole('heading', { name: 'The Drowned Bell' })
}

const card = (title: string) => screen.getByRole('heading', { name: title }).closest('section') as HTMLElement

beforeEach(() => { serve() })

describe('EventsPage', () => {
  it('lists the events, newest first, and opens the newest with who took part', async () => {
    await open()

    const list = screen.getByRole('complementary', { name: 'Events' })
    const rows = within(list).getAllByRole('button')
    expect(rows.map((r) => r.textContent)).toEqual(['The Drowned Bell14 Dec 2026, 2 participants', 'Harvest Fair2 Oct 2026, 0 participants'])
    expect(rows[0]).toHaveAttribute('aria-pressed', 'true')
    expect(rows[0]).toHaveAttribute('title', 'Created By: Ada [DMKEY001]\nRun from the lighthouse.')

    expect(screen.getByLabelText('Name')).toHaveValue('The Drowned Bell')
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-14')
    expect(screen.getByLabelText('PC Description')).toHaveValue('The bell rang under the water.')
    expect(screen.getByRole('button', { name: 'Saved' })).toBeDisabled()

    const people = card('Participants (2)')
    expect(within(people).getByText('Online')).toBeInTheDocument()
    expect(within(people).getByText('Offline')).toBeInTheDocument()
    expect(within(people).getByText('You saw the lantern go out.')).toBeInTheDocument()
    expect(within(people).getByText('No private note yet.')).toBeInTheDocument()
  })

  it('filters the list by any of its text, and opens another', async () => {
    const user = userEvent.setup()
    await open()

    await user.type(screen.getByLabelText('Filter events'), 'mill')
    const list = screen.getByRole('complementary', { name: 'Events' })
    expect(within(list).getAllByRole('button').map((r) => r.textContent)).toEqual(['Harvest Fair2 Oct 2026, 0 participants'])
    expect(within(list).getByText(/of/)).toHaveTextContent('1 of 2 events')

    await user.click(within(list).getByRole('button', { name: /Harvest Fair/ }))
    expect(await screen.findByRole('heading', { name: 'Harvest Fair' })).toBeInTheDocument()
    expect(within(card('Participants (0)')).getByText(/Nobody takes part yet/)).toBeInTheDocument()
  })

  it('saves what was typed, date and all, and keeps it until then', async () => {
    const user = userEvent.setup()
    await open()

    const name = screen.getByLabelText('Name')
    await user.clear(name)
    await user.type(name, 'The Sunken Bell')
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-30' } })
    await user.type(screen.getByLabelText('DM Description'), ' Twice.')

    answer = () => ({ body: { ...STATE, event: { ...DETAILS[7], name: 'The Sunken Bell', day: 30, month: 11 }, message: 'Saved.' } })
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Saved.')
    expect(changes).toEqual([{
      method: 'PATCH', path: '/dm_events/7',
      body: {
        name: 'The Sunken Bell', day: 30, month: 11, year: 2026,
        dm_desc: 'Run from the lighthouse. Twice.', pc_desc: 'The bell rang under the water.',
      },
    }])
  })

  it('will not save without a name', async () => {
    const user = userEvent.setup()
    await open()

    await user.clear(screen.getByLabelText('Name'))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Give the event a name first.')
    expect(changes).toEqual([])
  })

  it('creates a new event and opens it', async () => {
    const user = userEvent.setup()
    await open()

    const fresh = { ...BELL, id: 9, name: 'New Event', members: 0, dm_desc: '', pc_desc: '' }
    DETAILS[9] = { ...fresh, participants: [] }
    answer = () => ({
      status: 201,
      body: { ...STATE, events: [fresh, BELL, FAIR], event: DETAILS[9], message: 'Created a new event. Give it a name and a date, then add who took part.' },
    })
    await user.click(screen.getByRole('button', { name: 'New Event' }))

    expect(await screen.findByRole('heading', { name: 'New Event' })).toBeInTheDocument()
    expect(changes).toEqual([{ method: 'POST', path: '/dm_events', body: null }])
    delete DETAILS[9]
  })

  it('deletes an event only once asked to confirm', async () => {
    const user = userEvent.setup()
    await open()

    await user.click(screen.getByRole('button', { name: 'Delete Event' }))
    expect(changes).toEqual([])
    const confirm = screen.getByRole('group', { name: 'Confirm' })
    expect(confirm).toHaveTextContent('Delete The Drowned Bell? It comes off the Timeline of every participant.')

    answer = () => ({ body: { ...STATE, events: [FAIR], event: null, message: 'Deleted The Drowned Bell.' } })
    await user.click(within(confirm).getByRole('button', { name: 'Delete Event' }))

    expect(await screen.findByRole('heading', { name: 'Harvest Fair' })).toBeInTheDocument()
    expect(changes).toEqual([{ method: 'DELETE', path: '/dm_events/7', body: null }])
  })

  it('writes a private note in place, and removes a participant', async () => {
    const user = userEvent.setup()
    await open()

    await user.click(screen.getByRole('button', { name: 'Add Note for Odo Fenn' }))
    await user.type(screen.getByLabelText('Private Note for Odo Fenn'), 'You lost your hat.')
    await user.click(screen.getByRole('button', { name: 'Save Note' }))
    await waitFor(() => expect(screen.queryByLabelText('Private Note for Odo Fenn')).not.toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'Remove Mira Holt' }))
    await waitFor(() => expect(changes).toHaveLength(2))
    expect(changes).toEqual([
      { method: 'PATCH', path: `/dm_events/7/participants/${ODO.uuid}`, body: { note: 'You lost your hat.' } },
      { method: 'DELETE', path: `/dm_events/7/participants/${MIRA.uuid}`, body: null },
    ])
  })

  it('finds characters by name, says who takes part already, and adds one', async () => {
    const user = userEvent.setup()
    await open()

    await user.type(screen.getByLabelText('Character name'), 'Mir')
    const found = await screen.findByRole('list', { name: 'Characters Found' })
    expect(searches[searches.length - 1]).toBe('Mir')
    expect(within(found).getByText('Taking Part')).toBeInTheDocument()
    // Two of one name, told apart.
    expect(within(found).getByText('(aaaa1111)')).toBeInTheDocument()
    expect(within(found).getByText('(bbbb2222)')).toBeInTheDocument()
    expect(screen.getByText('4 more. Type more of the name to find them.')).toBeInTheDocument()

    answer = () => ({ body: { ...STATE, event: DETAILS[7], message: 'Added Miro Vale.' } })
    await user.click(within(found).getAllByRole('button', { name: 'Add Miro Vale' })[0])

    expect(await screen.findByRole('status')).toHaveTextContent('Added Miro Vale.')
    expect(changes).toEqual([
      { method: 'POST', path: '/dm_events/7/participants', body: { uuid: 'aaaa1111-0000-0000-0000-000000000000' } },
    ])
  })

  it('opens a participant\'s Character Sheet', async () => {
    const user = userEvent.setup()
    const onSheet = vi.fn()
    await open(onSheet)

    await user.click(screen.getByRole('button', { name: 'Character Sheet for Mira Holt' }))
    expect(onSheet).toHaveBeenCalledWith({ pcid: MIRA.uuid, name: 'Mira Holt' })
  })

  it('shows what the game refused in its own words', async () => {
    const user = userEvent.setup()
    await open()

    answer = () => ({ status: 409, body: { error: 'That character no longer takes part. Another DM has removed them.' } })
    await user.click(screen.getByRole('button', { name: 'Remove Odo Fenn' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('That character no longer takes part. Another DM has removed them.')
  })

  it('says why when the game cannot be asked', async () => {
    serve({ error: 'The game is running a module without the Events script yet.' }, 503)
    render(<EventsPage authToken="t" />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Error: The game is running a module without the Events script yet.')
    expect(screen.queryByRole('complementary', { name: 'Events' })).not.toBeInTheDocument()
  })
})

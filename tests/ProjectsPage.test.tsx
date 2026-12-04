import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import ProjectsPage from '@/ProjectsPage'
import { server } from './msw/server'

const API = 'http://localhost:3001'

const kind = (place: string, over: Partial<Record<string, unknown>> = {}) => ({
  place, slots: 0, hours: 0, done: 0, fraction: 1, eta: 'No hours', tip: 'No hours of work are set for these places.',
  workers: [0, 0, 0, 0], detail: ['none', 'none', 'none', 'none'], ...over,
})
const material = (over: Partial<Record<string, unknown>> = {}) => ({
  need: 0, delivered: 0, used: 0, dm: 0, given: [0, 0, 0, 0], withdrawable: [0, 0, 0, 0], ...over,
})

// The Aqueduct, open, for the Council and the Millers, half its Lumber in,
// and a draft nobody has touched yet.
const AQUEDUCT = {
  id: 1, name: 'Aqueduct', named: 'Aqueduct', desc: 'Water to the square.', training: false, status: 1,
  by: 'Tildryn (Ada)', created: 1796371331, summary: 'Open, 25% done', supply: 'Materials 40% in. Work stops there until more arrive.',
  pace: 'About 2d 4h of work left at this pace.', progress: 0.25, owners: [true, false, true, false],
  kinds: [
    kind('Labourers', { slots: 5, hours: 200, done: 50, fraction: 0.25, eta: '2d 4h left', tip: '50 of 200 hours of work done.',
      workers: [2, 0, 1, 0], detail: ['2 Labourers', 'none', '1 Labourer', 'none'] }),
    kind('Tradespeople'),
    kind('Skilled Workers'),
  ],
  materials: [material({ need: 100, delivered: 40, used: 10, dm: 10, given: [30, 0, 0, 0], withdrawable: [22, 0, 0, 0] }),
    material(), material(), material()],
}
const DRAFT = {
  ...AQUEDUCT, id: 3, name: 'Project 3', named: '', desc: '', status: 0, summary: 'Draft, nothing set yet',
  supply: 'No materials needed.', pace: 'Draft. Only DMs can see it.', progress: 0, owners: [false, false, false, false],
  kinds: [kind('Labourers'), kind('Tradespeople'), kind('Skilled Workers')], materials: [material(), material(), material(), material()],
}
const STATE = {
  projects: [AQUEDUCT, DRAFT],
  done: [{ id: 2, name: 'Skiff', training: false, outcome: 'completed', ended: 1796000000, endedby: '', by: 'Tildryn (Ada)',
    created: 1795000000, trained: 0 }],
  free: [[47, 2, 1], [10, 3, 0], [6, 0, 0], [0, 0, 0]],
  owners: [{ name: 'the Council', short: 'Council' }, { name: 'the Dredgers', short: 'Dredgers' },
           { name: 'the Millers', short: 'Millers' }, { name: 'the Reeves', short: 'Reeves' }],
  kinds: [{ name: 'Labourers', singular: 'Labourer' }, { name: 'Tradespeople', singular: 'Tradesperson' },
          { name: 'Skilled Workers', singular: 'Skilled Worker' }],
  materials: ['Lumber', 'Building Stone', 'Pitch', 'Timber'],
  statuses: ['Draft', 'Open', 'Paused'],
  limits: { slots: 200, hours: 100000, need: 100000, name: 60, desc: 1000 },
}

// Every change the page sent, and what the stand-in answers it with.
let changes: { path: string, body: unknown }[]
let answer: (path: string) => { status?: number, body: object }

function serve(list: object = STATE, status = 200) {
  changes = []
  answer = (path) => ({ body: { ...STATE, message: `Did ${path}.` } })
  server.use(
    http.get(`${API}/projects`, () => HttpResponse.json(list, { status })),
    http.post(`${API}/projects*`, async ({ request }) => {
      const path = new URL(request.url).pathname
      changes.push({ path, body: await request.json().catch(() => null) })
      const { status = 200, body } = answer(path)
      return HttpResponse.json(body, { status })
    }),
  )
}

const open = async () => {
  render(<ProjectsPage authToken="t" />)
  await screen.findByRole('heading', { name: 'Aqueduct' })
}

const card = (title: string) => screen.getByRole('heading', { name: title }).closest('section') as HTMLElement

// Every button waits while a change is on its way, as a second click then
// would act on what the first has not yet shown.
const settled = () => waitFor(() => expect(screen.getByRole('button', { name: 'New Project' })).toBeEnabled())

beforeEach(() => { serve() })

describe('ProjectsPage', () => {
  it('lists the Projects in hand and shows the first in full, in the game\'s words', async () => {
    await open()

    const list = screen.getByRole('complementary', { name: 'Projects' })
    expect(within(list).getByText(/in hand/)).toHaveTextContent('2 in hand, 1 finished or called off')
    expect(within(list).getByRole('button', { name: /Aqueduct/ })).toHaveAttribute('aria-pressed', 'true')
    expect(within(list).getByRole('button', { name: /Project 3/ })).toHaveAttribute('aria-pressed', 'false')
    expect(within(list).getByText('Skiff')).toBeInTheDocument()

    expect(screen.getByText(/Started by Tildryn \(Ada\) on .*\. For Council, Millers\./)).toBeInTheDocument()
    expect(screen.getByText(/Materials 40% in/)).toBeInTheDocument()

    const workers = card('Workers')
    expect(within(workers).getByLabelText('Places for Labourers')).toHaveValue(5)
    expect(within(workers).getByLabelText('Hours for Labourers')).toHaveValue(200)
    expect(within(workers).getByText('25%, 2d 4h left')).toBeInTheDocument()
    expect(within(workers).getByText('3 of 5, from Council 2, Millers 1.')).toBeInTheDocument()
    // A kind with no hours shows the game's word for it and no field value.
    expect(within(workers).getByLabelText('Places for Tradespeople')).toHaveValue(null)

    const materials = card('Materials')
    expect(within(materials).getByText('40 of 100')).toBeInTheDocument()
    expect(within(materials).getByText('From Council 30, DMs 10. 10 used so far.')).toBeInTheDocument()
    expect(within(materials).getAllByText('Not needed')).toHaveLength(3)
  })

  it('shows another Project when its row is chosen', async () => {
    const user = userEvent.setup()
    await open()

    await user.click(screen.getByRole('button', { name: /Project 3/ }))

    expect(screen.getByRole('heading', { name: 'Project 3' })).toBeInTheDocument()
    expect(screen.getByText('Draft. Only DMs can see it.')).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('')
  })

  it('starts a new draft and opens it', async () => {
    const user = userEvent.setup()
    await open()
    const NEW = { ...DRAFT, id: 9, name: 'Project 9' }
    answer = () => ({ status: 201, body: { ...STATE, projects: [AQUEDUCT, DRAFT, NEW], id: 9, message: 'New draft created.' } })

    await user.click(screen.getByRole('button', { name: 'New Project' }))

    expect(await screen.findByRole('heading', { name: 'Project 9' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('New draft created.')
    expect(changes).toEqual([{ path: '/projects', body: {} }])
  })

  it('saves the name and description together, once something has been typed', async () => {
    const user = userEvent.setup()
    await open()

    expect(screen.getByRole('button', { name: 'Name and Text Saved' })).toBeDisabled()
    await user.type(screen.getByLabelText('Name'), ' Arch')
    await user.click(screen.getByRole('button', { name: 'Save Name and Text' }))

    await waitFor(() => expect(changes).toEqual([
      { path: '/projects/1/text', body: { name: 'Aqueduct Arch', desc: 'Water to the square.' } },
    ]))
    expect(await screen.findByRole('status')).toHaveTextContent('Did /projects/1/text.')
  })

  it('sets the status, and assigns or removes a faction', async () => {
    const user = userEvent.setup()
    await open()

    await user.click(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'Paused' }))
    await settled()
    await user.click(within(screen.getByRole('group', { name: 'For' })).getByRole('button', { name: 'Millers' }))
    await settled()
    await user.click(within(screen.getByRole('group', { name: 'For' })).getByRole('button', { name: 'Reeves' }))

    await waitFor(() => expect(changes).toEqual([
      { path: '/projects/1/status', body: { status: 2 } },
      { path: '/projects/1/owner', body: { owner: 2, assigned: false } },
      { path: '/projects/1/owner', body: { owner: 3, assigned: true } },
    ]))
  })

  it('sets a kind\'s places and hours together', async () => {
    const user = userEvent.setup()
    await open()

    const places = screen.getByLabelText('Places for Labourers')
    await user.clear(places)
    await user.type(places, '8')
    await user.click(screen.getByRole('button', { name: 'Set Labourers' }))

    await waitFor(() => expect(changes).toEqual([
      { path: '/projects/1/kind', body: { kind: 0, slots: 8, hours: 200 } },
    ]))
  })

  it('takes one amount for a material\'s changes, and asks for it first', async () => {
    const user = userEvent.setup()
    await open()

    await user.click(screen.getByRole('button', { name: 'Add Timber' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter how many first.')
    expect(changes).toEqual([])

    const amount = screen.getByLabelText('Amount of Timber')
    await user.type(amount, '5')
    await user.click(screen.getByRole('button', { name: 'Add Timber' }))
    await waitFor(() => expect(amount).toHaveValue(null))
    await user.type(amount, '3')
    await user.click(screen.getByRole('button', { name: 'Remove Timber' }))
    await waitFor(() => expect(amount).toHaveValue(null))
    await user.type(amount, '0')
    await user.click(screen.getByRole('button', { name: 'Set Timber Needed' }))

    await waitFor(() => expect(changes).toEqual([
      { path: '/projects/1/adjust', body: { material: 3, change: 5 } },
      { path: '/projects/1/adjust', body: { material: 3, change: -3 } },
      { path: '/projects/1/need', body: { material: 3, need: 0 } },
    ]))
  })

  it('moves one faction\'s materials and people', async () => {
    const user = userEvent.setup()
    await open()
    const byFaction = card('By Faction')

    expect(within(byFaction).getByText('Assigned')).toBeInTheDocument()
    expect(within(byFaction).getByTitle('22 of the 30 they gave has not been used yet.')).toHaveTextContent('30')

    await user.click(within(within(byFaction).getByRole('group', { name: 'Faction' })).getByRole('button', { name: 'Dredgers' }))
    expect(within(byFaction).getByText('Not assigned, so they cannot see it')).toBeInTheDocument()
    expect(within(byFaction).getByTitle(/Assign then uses Free Tradespeople \(3\) and Skilled Workers \(0\)\./)).toHaveTextContent('0 [Free: 10]')

    await user.type(within(byFaction).getByLabelText('Labourers to move for the Dredgers'), '2')
    await user.click(within(byFaction).getByRole('button', { name: 'Assign Labourers' }))
    await settled()
    await user.type(within(byFaction).getByLabelText('Lumber to move for the Dredgers'), '4')
    await user.click(within(byFaction).getByRole('button', { name: 'Return Lumber' }))

    await waitFor(() => expect(changes).toEqual([
      { path: '/projects/1/put', body: { owner: 1, kind: 0, count: 2 } },
      { path: '/projects/1/return', body: { owner: 1, material: 0, amount: 4 } },
    ]))
  })

  it('asks before cancelling, and gives back what was typed', async () => {
    const user = userEvent.setup()
    await open()
    answer = () => ({ body: { ...STATE, projects: [DRAFT], message: 'Cancelled Aqueduct, giving back 50% of what was given.' } })
    const ending = card('Ending It')

    const give = within(ending).getByLabelText('Give Back percentage')
    await user.clear(give)
    await user.type(give, '50')
    await user.click(within(ending).getByRole('button', { name: 'Cancel Project' }))
    expect(within(ending).getByText(/Cancel Aqueduct, giving each faction back 50% of what it gave\?/)).toBeInTheDocument()
    await user.click(within(ending).getByRole('button', { name: 'Back' }))
    expect(changes).toEqual([])

    await user.click(within(ending).getByRole('button', { name: 'Cancel Project' }))
    await user.click(within(ending).getByRole('button', { name: 'Cancel Project' }))

    expect(await screen.findByRole('heading', { name: 'Project 3' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Cancelled Aqueduct, giving back 50% of what was given.')
    expect(changes).toEqual([{ path: '/projects/1/cancel', body: { percent: 50 } }])
  })

  it('shows what the game refused, in its own words', async () => {
    const user = userEvent.setup()
    await open()
    answer = () => ({ status: 409, body: { error: 'That Project is no longer in hand: it has been finished or called off.' } })

    await user.click(within(card('Ending It')).getByRole('button', { name: 'Complete Now' }))
    await user.click(within(card('Ending It')).getByRole('button', { name: 'Complete Now' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('That Project is no longer in hand: it has been finished or called off.')
  })

  it('says why when the game cannot be asked', async () => {
    serve({ error: 'The game server is not answering.' }, 503)
    render(<ProjectsPage authToken="t" />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Error: The game server is not answering.')
    expect(screen.queryByRole('button', { name: 'New Project' })).toBeDisabled()
  })
})

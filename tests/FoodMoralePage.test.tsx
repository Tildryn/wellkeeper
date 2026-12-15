import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import FoodMoralePage from '@/FoodMoralePage'
import { server } from './msw/server'

const API = 'http://localhost:3001'

const MURDERS = {
  id: 4, target: 'morale', amount: '-15', shape: 0, duration: '3d', fadeover: '', reason: 'Murders at the docks',
  morale: true, now: -15, line: "Everyone's Morale -15 (Murders at the docks), for 2d 4h",
  full: "[4] Everyone's Morale -15 (Murders at the docks), for 2d 4h. Set at -15, flat for 3d, by Ada (Wellkeeper, DMKEY001).",
  by: 'Ada (Wellkeeper, DMKEY001)', set: Math.floor(Date.now() / 1000) - 7200, editedby: '', edited: 0,
}
const STORM = {
  id: 5, target: 'fishing', amount: '-50', shape: 2, duration: '1d', fadeover: '2d', reason: 'Storm damage to the nets',
  morale: false, now: -50, line: 'Fishing -50% (Storm damage to the nets), for 1d, then easing off over 2d', full: '[5] ...',
  by: 'Tildryn (Ada)', set: Math.floor(Date.now() / 1000) - 300, editedby: 'Bea (Bea)', edited: Math.floor(Date.now() / 1000) - 60,
}
const STATE = {
  modifiers: [MURDERS, STORM],
  targets: [
    { target: 'fishing', name: 'Fishing', morale: false }, { target: 'farming', name: 'Farming', morale: false },
    { target: 'all', name: 'All production', morale: false }, { target: 'morale', name: "Everyone's Morale", morale: true },
    { target: 'morale_elders', name: "Elders' Morale", morale: true },
  ],
  fishing: 0.5, farming: 1,
  groups: [
    { name: 'Elders', feeder: -1, people: 80, morale: 78.4, target: 65, food: 100, events: -15 },
    { name: "Dredgers' Labourers", feeder: 0, people: 22, morale: 90, target: 85, food: 100, events: -15 },
    { name: "Millers' Labourers", feeder: 1, people: 30, morale: 90, target: 85, food: 100, events: 0 },
  ],
  limits: { amount: 5, duration: 10, reason: 80 },
}

// Every change the page sent, and how the stand-in game answers the rest.
let changes: { method: string, path: string, body: unknown }[]
let answer: () => { status?: number, body: object }
let preview: (fields: Record<string, unknown>) => object

function serve(list: object = STATE, status = 200) {
  changes = []
  answer = () => ({ body: { ...STATE, message: 'Done.' } })
  preview = (f) => ({ line: `${f.target} ${f.amount} for ${f.duration || 'good'}` })
  const change = async ({ request }: { request: Request }) => {
    changes.push({ method: request.method, path: new URL(request.url).pathname, body: await request.json().catch(() => null) })
    const { status = 200, body } = answer()
    return HttpResponse.json(body, { status })
  }
  server.use(
    http.get(`${API}/food/modifiers`, () => HttpResponse.json(list, { status })),
    http.post(`${API}/food/modifiers/preview`, async ({ request }) =>
      HttpResponse.json(preview(await request.json() as Record<string, unknown>))),
    http.post(`${API}/food/modifiers`, change),
    http.patch(`${API}/food/modifiers/:id`, change),
    http.delete(`${API}/food/modifiers/:id`, change),
  )
}

const open = async () => {
  render(<FoodMoralePage authToken="t" />)
  await screen.findByRole('heading', { name: 'Food Production' })
}

const card = (title: string) => screen.getByRole('heading', { name: title }).closest('section') as HTMLElement

beforeEach(() => { serve() })

describe('FoodMoralePage', () => {
  it('lists what is in effect in the game\'s words, food and Morale apart, with who set each', async () => {
    await open()

    const food = card('Food Production')
    expect(within(food).getByText(STORM.line)).toBeInTheDocument()
    expect(within(food).queryByText(MURDERS.line)).not.toBeInTheDocument()
    expect(within(food).getByText('Fishing ×0.50, farming ×1.00')).toBeInTheDocument()
    expect(within(food).getByText('Set by Tildryn (Ada) 5m ago, edited by Bea (Bea) 1m ago.')).toBeInTheDocument()

    const morale = card('Morale')
    expect(within(morale).getByText(MURDERS.line)).toBeInTheDocument()
    expect(within(morale).getByText('Set by Ada (Wellkeeper, DMKEY001) 2h ago.')).toBeInTheDocument()
  })

  it('shows each group\'s Morale, where it is going, and what the modifiers add', async () => {
    await open()

    const row = within(card('Morale Now')).getByRole('row', { name: /^Elders/ })
    expect(within(row).getAllByRole('cell').map((c) => c.textContent)).toEqual(['80', '78', '65', '100', '-15'])
    expect(within(card('Morale Now')).getByRole('row', { name: /^Millers' Labourers/ })).toHaveTextContent(/0$/)
  })

  it('adds one once the game has said how it will read', async () => {
    const user = userEvent.setup()
    await open()
    const form = screen.getByRole('form', { name: 'New Modifier' })
    const add = within(form).getByRole('button', { name: 'Add Modifier' })

    expect(add).toBeDisabled()
    await user.selectOptions(within(form).getByLabelText('Acts On'), "Elders' Morale")
    await user.type(within(form).getByLabelText('Points'), '-10')
    await user.type(within(form).getByLabelText('Duration'), '2d')
    await user.type(within(form).getByLabelText(/^Reason/), 'A hard winter')
    expect(await within(form).findByText('morale_elders -10 for 2d')).toBeInTheDocument()

    answer = () => ({ status: 201, body: { ...STATE, message: "Added: Elders' Morale -10 (A hard winter), for 2d." } })
    await user.click(add)

    expect(await screen.findByRole('status')).toHaveTextContent("Added: Elders' Morale -10 (A hard winter), for 2d.")
    expect(changes).toEqual([{
      method: 'POST', path: '/food/modifiers',
      body: { target: 'morale_elders', amount: '-10', shape: 0, duration: '2d', fadeover: '', reason: 'A hard winter' },
    }])
    // Ready for another like it.
    expect(within(form).getByLabelText('Acts On')).toHaveValue('morale_elders')
    expect(within(form).getByLabelText('Points')).toHaveValue('')
  })

  it('says what is wrong with one, and will not add it', async () => {
    const user = userEvent.setup()
    await open()
    preview = () => ({ problem: 'This shape needs a duration.' })
    const form = screen.getByRole('form', { name: 'New Modifier' })

    await user.selectOptions(within(form).getByLabelText('Acts On'), 'Fishing')
    await user.click(within(form).getByRole('button', { name: 'Fade' }))
    await user.type(within(form).getByLabelText('Percent'), '-50')

    expect(await within(form).findByText('This shape needs a duration.')).toBeInTheDocument()
    expect(within(form).getByRole('button', { name: 'Add Modifier' })).toBeDisabled()
  })

  it('loads one into the form as it was set, and saves over it', async () => {
    const user = userEvent.setup()
    await open()

    await user.click(screen.getByRole('button', { name: `Edit ${STORM.line}` }))
    const form = screen.getByRole('form', { name: 'Edit Modifier 5' })
    expect(within(form).getByLabelText('Then Fade Over')).toHaveValue('2d')
    expect(within(form).getByRole('button', { name: 'Hold & Fade' })).toHaveAttribute('aria-pressed', 'true')

    const amount = within(form).getByLabelText('Percent')
    await user.clear(amount)
    await user.type(amount, '-25')
    await within(form).findByText('fishing -25 for 1d')
    await user.click(within(form).getByRole('button', { name: 'Save Changes' }))

    await waitFor(() => expect(changes).toEqual([{
      method: 'PATCH', path: '/food/modifiers/5',
      body: { target: 'fishing', amount: '-25', shape: 2, duration: '1d', fadeover: '2d', reason: 'Storm damage to the nets' },
    }]))
    expect(await screen.findByRole('form', { name: 'New Modifier' })).toBeInTheDocument()
  })

  it('removes one, and shows what the game refused in its own words', async () => {
    const user = userEvent.setup()
    await open()

    answer = () => ({ body: { ...STATE, modifiers: [STORM], message: `Removed: ${MURDERS.line}.` } })
    await user.click(screen.getByRole('button', { name: `Remove ${MURDERS.line}` }))
    expect(await screen.findByRole('status')).toHaveTextContent('Removed: ')
    expect(within(card('Morale')).getByText('No modifiers are in effect.')).toBeInTheDocument()
    expect(changes).toEqual([{ method: 'DELETE', path: '/food/modifiers/4', body: null }])

    answer = () => ({ status: 409, body: { error: 'That modifier is no longer in effect: it has run its course or been removed.' } })
    await user.click(screen.getByRole('button', { name: `Remove ${STORM.line}` }))
    expect(await screen.findByRole('alert')).toHaveTextContent('That modifier is no longer in effect')
  })

  it('says why when the game cannot be asked', async () => {
    serve({ error: 'The game is running a module without the Food & Morale script yet.' }, 503)
    render(<FoodMoralePage authToken="t" />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Error: The game is running a module without the Food & Morale script yet.')
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
  })
})

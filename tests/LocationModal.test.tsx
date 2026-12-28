import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import LocationModal from '@/LocationModal'
import type { DMChannelLine } from '@/types'
import { server } from './msw/server'

const API = 'http://localhost:3001'

const TOWN  = { id: '2',  resref: 'pw_ar_town',   name: 'Risenholm, Town', tag: 'PW_AR_TOWN',   width: 20, height: 15, instance: 0, players: 2, map: 'pw_ar_town.webp' }
const LAKE  = { id: 'a7', resref: 'pw_ar_lake',   name: 'West Lake',       tag: 'PW_AR_LAKE',   width: 10, height: 10, instance: 0, players: 0, map: 'pw_ar_lake.webp' }
const SCAR3 = { id: 'f1', resref: 'pw_ar_scar',   name: 'Scar: Mine',      tag: 'PW_AR_SCAR_3', width: 8,  height: 8,  instance: 3, players: 1, map: null }

const HERE = { online: true, name: 'Ada', dead: false, driving: null, area: TOWN, x: 100, y: 75, z: 0, facing: 90,
  others: [{ name: 'Brom', dm: false, x: 50, y: 30 }] }

const ADA   = { pcid: 'pc-1', name: 'Ada',  dm: false, driving: null, x: 100, y: 75 }
const BROM  = { pcid: 'pc-2', name: 'Brom', dm: false, driving: null, x: 50,  y: 30 }
const WREN  = { pcid: '',     name: 'Wren', dm: true,  driving: null, x: 150, y: 30 }
const GUARD = { id: 'c1', resref: 'pw_cr_guard', name: 'Town Guard',      possessed: false, x: 20,  y: 75 }
const SMITH = { id: 'c2', resref: 'pw_cr_smith', name: 'Hild the Smith', possessed: false, x: 110, y: 75 }

// What each test's server has been asked, in order.
let mapsAsked: { file: string, auth: string | null }[]
let teleports: unknown[]
let peopleAsked: string[]

function mockGame({ location = HERE as unknown, teleport = { ok: true, walkable: true } as unknown, teleportStatus = 200,
  people = { '2': { pcs: [ADA, BROM, WREN], npcs: [GUARD, SMITH] } } as Record<string, { pcs: object[], npcs: object[] }> } = {}) {
  server.use(
    http.get(`${API}/characters/:pcid/location`, () => HttpResponse.json(location as object)),
    http.get(`${API}/areas`, () => HttpResponse.json({ areas: [TOWN, LAKE, SCAR3] })),
    http.get(`${API}/maps/:file`, ({ params, request }) => {
      mapsAsked.push({ file: params.file as string, auth: request.headers.get('authorization') })
      return new HttpResponse('img', { headers: { 'Content-Type': 'image/webp' } })
    }),
    http.post(`${API}/characters/:pcid/teleport`, async ({ request }) => {
      teleports.push(await request.json())
      return HttpResponse.json(teleport as object, { status: teleportStatus })
    }),
    // As the server does, with the NPCs only when they are asked for.
    http.get(`${API}/areas/:id/people`, ({ params, request }) => {
      const query = new URL(request.url).searchParams
      peopleAsked.push(`${params.id} ${query.get('resref')} ${query.get('npcs')}`)
      const here = people[params.id as string] ?? { pcs: [], npcs: [] }
      return HttpResponse.json(query.get('npcs') === '1' ? here : { ...here, npcs: [] })
    }),
  )
}

const open = (onClose = vi.fn()) =>
  render(<LocationModal view={{ pcid: 'pc-1', name: 'Ada' }} authToken="t" onClose={onClose} />)

const map = () => screen.getByRole('application')

// Someone's dot on the map, by the name it holds.
const dot = (name: string) => within(map()).getByText(name).parentElement!
const isOnMap = (name: string) => within(map()).queryByText(name) !== null

beforeEach(() => {
  mapsAsked = []
  teleports = []
  peopleAsked = []
  localStorage.clear()
  // jsdom has neither: an object URL per map, and a map 200 by 150 on screen,
  // so that the town's 200m by 150m come out at a metre a pixel.
  let n = 0
  URL.createObjectURL = vi.fn(() => `blob:map-${++n}`)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    { left: 0, top: 0, width: 200, height: 150, right: 200, bottom: 150, x: 0, y: 0, toJSON: () => ({}) })
})

afterEach(() => { vi.restoreAllMocks() })

describe('LocationModal', () => {
  it('shows where the character is, on the map of their area', async () => {
    mockGame()
    open()

    expect(await screen.findByText(/Risenholm, Town · 100\.0, 75\.0/)).toBeInTheDocument()

    // Half way across and half way up.
    const pin = screen.getByAltText('Ada is here')
    expect(pin).toHaveStyle({ left: '50%', top: '50%' })
    // 50m east and 30m north of the south-west corner: y is from the bottom.
    expect(dot('Brom')).toHaveStyle({ left: '25%', top: '80%' })

    await waitFor(() => expect(mapsAsked).toEqual([{ file: 'pw_ar_town.webp', auth: 'Bearer t' }]))
  })

  it('says so when the character is offline, or between areas', async () => {
    mockGame({ location: { online: false } })
    const { unmount } = open()
    expect(await screen.findByText('Ada is not online.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Teleport Here' })).toBeDisabled()
    unmount()

    mockGame({ location: { ...HERE, area: null } })
    open()
    expect(await screen.findByText('Ada is between areas.')).toBeInTheDocument()
  })

  it('teleports the character to a point clicked on the map, once confirmed', async () => {
    mockGame()
    const user = userEvent.setup()
    open()
    await screen.findByAltText('Ada is here')

    expect(screen.getByRole('button', { name: 'Teleport Here' })).toBeDisabled()

    // 50px across and half way down a 200 by 150 map of 200m by 150m: y is
    // counted from the bottom, so half way down is 75m north.
    fireEvent.click(map(), { clientX: 50, clientY: 75 })
    expect(screen.getByAltText('Teleport target')).toHaveStyle({ left: '25%', top: '50%' })
    expect(screen.getByText(/Target: Risenholm, Town · 50\.0, 75\.0/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Teleport Here' }))
    expect(teleports).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Confirm teleport' }))

    expect(await screen.findByText('Sent Ada to Risenholm, Town.')).toBeInTheDocument()
    expect(teleports).toEqual([{ area: '2', resref: 'pw_ar_town', x: 50, y: 75 }])
    expect(screen.queryByAltText('Teleport target')).not.toBeInTheDocument()
  })

  it('does not teleport when the confirmation is declined', async () => {
    mockGame()
    const user = userEvent.setup()
    open()
    await screen.findByAltText('Ada is here')

    fireEvent.click(map(), { clientX: 40, clientY: 30 })
    await user.click(screen.getByRole('button', { name: 'Teleport Here' }))
    await user.click(screen.getByRole('button', { name: 'Cancel teleport' }))

    expect(teleports).toEqual([])
    expect(screen.getByAltText('Teleport target')).toBeInTheDocument()
  })

  it('says when the spot could not be stood on', async () => {
    mockGame({ teleport: { ok: true, walkable: false } })
    const user = userEvent.setup()
    open()
    await screen.findByAltText('Ada is here')

    fireEvent.click(map(), { clientX: 40, clientY: 30 })
    await user.click(screen.getByRole('button', { name: 'Teleport Here' }))
    await user.click(screen.getByRole('button', { name: 'Confirm teleport' }))

    expect(await screen.findByText(/cannot be stood on/)).toBeInTheDocument()
  })

  it("shows the game's reason when it refuses", async () => {
    mockGame({ teleport: { error: 'That area no longer exists. Reload the area list and pick again.' }, teleportStatus: 409 })
    const user = userEvent.setup()
    open()
    await screen.findByAltText('Ada is here')

    fireEvent.click(map(), { clientX: 40, clientY: 30 })
    await user.click(screen.getByRole('button', { name: 'Teleport Here' }))
    await user.click(screen.getByRole('button', { name: 'Confirm teleport' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('That area no longer exists.')
    // The pin stays, so the DM can try again.
    expect(screen.getByAltText('Teleport target')).toBeInTheDocument()
  })

  it('moves the target with the arrow keys, starting from the character', async () => {
    mockGame()
    const user = userEvent.setup()
    open()
    await screen.findByAltText('Ada is here')

    map().focus()
    await user.keyboard('{ArrowRight}{Shift>}{ArrowUp}{/Shift}')

    expect(screen.getByText(/Target: Risenholm, Town · 101\.0, 85\.0/)).toBeInTheDocument()
  })

  it('finds another area by a fuzzy search and teleports into it', async () => {
    mockGame()
    const user = userEvent.setup()
    open()
    await screen.findByAltText('Ada is here')

    await user.type(screen.getByRole('combobox', { name: 'Show Another Area' }), 'wstlk')
    const options = await screen.findAllByRole('option')
    expect(options).toHaveLength(1)
    expect(options[0]).toHaveTextContent('West Lake')

    await user.keyboard('{Enter}')

    expect(await screen.findByText(/Showing West Lake\. Ada is not here\./)).toBeInTheDocument()
    expect(screen.queryByAltText('Ada is here')).not.toBeInTheDocument()
    await waitFor(() => expect(mapsAsked.map((m) => m.file)).toContain('pw_ar_lake.webp'))

    // The lake is 100m square on the same 200 by 150 box.
    fireEvent.click(map(), { clientX: 100, clientY: 75 })
    await user.click(screen.getByRole('button', { name: 'Teleport Here' }))
    await user.click(screen.getByRole('button', { name: 'Confirm teleport' }))

    await waitFor(() => expect(teleports).toEqual([{ area: 'a7', resref: 'pw_ar_lake', x: 50, y: 50 }]))
  })

  it('lists instances apart, with who is in them, and falls back to a grid with no map', async () => {
    mockGame()
    const user = userEvent.setup()
    open()
    await screen.findByAltText('Ada is here')

    await user.type(screen.getByRole('combobox', { name: 'Show Another Area' }), 'scar')
    const option = await screen.findByRole('option')
    expect(option).toHaveTextContent('Scar: Mine #3')
    expect(option).toHaveTextContent('1 player')

    await user.click(option)

    expect(await screen.findByText(/no map of this area/)).toBeInTheDocument()
    expect(map()).toHaveAccessibleName(/Map of Scar: Mine #3/)
  })

  it('goes back to following the character', async () => {
    mockGame()
    const user = userEvent.setup()
    open()
    await screen.findByAltText('Ada is here')

    await user.type(screen.getByRole('combobox', { name: 'Show Another Area' }), 'west')
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('button', { name: 'Back to Ada' }))

    expect(screen.getByAltText('Ada is here')).toBeInTheDocument()
  })

  it('will not move a character who is possessing a creature', async () => {
    mockGame({ location: { ...HERE, driving: 'Shadow Intruder' } })
    open()

    expect(await screen.findByText('Possessing Shadow Intruder')).toBeInTheDocument()
    fireEvent.click(map(), { clientX: 40, clientY: 30 })
    expect(screen.getByRole('button', { name: 'Teleport Here' })).toBeDisabled()
  })

  it('reports a failed lookup', async () => {
    server.use(http.get(`${API}/characters/:pcid/location`, () =>
      HttpResponse.json({ error: 'The game server is not answering.' }, { status: 503 })))
    open()
    expect(await screen.findByRole('alert')).toHaveTextContent('The game server is not answering.')
  })

  it('closes on Escape and on Close, but Escape in the open picker only closes the list', async () => {
    mockGame()
    const onClose = vi.fn()
    const user = userEvent.setup()
    open(onClose)
    await screen.findByAltText('Ada is here')

    await user.click(screen.getByRole('combobox', { name: 'Show Another Area' }))
    expect(await screen.findAllByRole('option')).toHaveLength(3)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('option')).not.toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()

    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})

describe('who is on the map', () => {
  const chip = (name: RegExp) => screen.getByRole('button', { name })

  it('has the other players and DMs on it, and the NPCs once they are asked for', async () => {
    mockGame()
    const user = userEvent.setup()
    open()

    expect(await screen.findByRole('button', { name: 'Players 1' })).toHaveAttribute('aria-pressed', 'true')
    await screen.findByRole('button', { name: 'DMs 1' })
    expect(dot('Wren')).toHaveClass('location-dot--dm')
    // The character has their pin, and no dot as well.
    expect(isOnMap('Ada')).toBe(false)

    expect(chip(/^NPCs/)).toHaveAttribute('aria-pressed', 'false')
    expect(isOnMap('Town Guard')).toBe(false)
    expect(peopleAsked).toEqual(['2 pw_ar_town null'])

    await user.click(chip(/^NPCs/))
    expect(await screen.findByRole('button', { name: 'NPCs 2' })).toHaveAttribute('aria-pressed', 'true')
    expect(dot('Town Guard')).toHaveStyle({ left: '10%', top: '50%' })
    expect(peopleAsked).toEqual(['2 pw_ar_town null', '2 pw_ar_town 1'])
  })

  it('leaves out whichever are switched off, and remembers it', async () => {
    mockGame()
    const user = userEvent.setup()
    const { unmount } = open()
    await screen.findByRole('button', { name: 'DMs 1' })

    await user.click(chip(/^Players/))
    await user.click(chip(/^NPCs/))
    await screen.findByRole('button', { name: 'NPCs 2' })
    expect(isOnMap('Brom')).toBe(false)
    expect(isOnMap('Wren')).toBe(true)
    unmount()

    open()
    await screen.findByRole('button', { name: 'NPCs 2' })
    expect(isOnMap('Brom')).toBe(false)
  })

  it('shows who is in another area too', async () => {
    mockGame({ people: { a7: { pcs: [{ ...BROM, driving: 'Shadow Intruder' }], npcs: [] } } })
    const user = userEvent.setup()
    open()
    await screen.findByAltText('Ada is here')

    await user.type(screen.getByRole('combobox', { name: 'Show Another Area' }), 'west')
    await screen.findByRole('option')
    await user.keyboard('{Enter}')

    await waitFor(() => expect(isOnMap('Brom, possessing Shadow Intruder')).toBe(true))
    expect(peopleAsked).toContain('a7 pw_ar_lake null')
  })

  it('goes by the character\'s own answer with a server too old to say, and offers no NPCs', async () => {
    mockGame()
    server.use(http.get(`${API}/areas/:id/people`, () => new HttpResponse('Cannot GET', { status: 404 })))
    open()

    await waitFor(() => expect(screen.queryByRole('button', { name: /^NPCs/ })).not.toBeInTheDocument())
    expect(isOnMap('Brom')).toBe(true)
  })

  it('says why the NPCs cannot be had', async () => {
    mockGame()
    server.use(http.get(`${API}/areas/:id/people`, () =>
      HttpResponse.json({ error: 'The game is running a module without the NPCs script yet.' }, { status: 503 })))
    const user = userEvent.setup()
    open()
    await screen.findByAltText('Ada is here')

    await user.click(chip(/^NPCs/))
    await user.click(screen.getByRole('combobox', { name: 'Speak Through an NPC' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('without the NPCs script yet')
    expect(isOnMap('Brom')).toBe(true)
  })
})

describe('speaking through an NPC', () => {
  const RUN = 'run-1'
  const line = (id: number, speaker: string, text: string, how = 'talk') =>
    ({ id, at: 1797899971, speaker, through: 'Town Guard', area: 'Risenholm, Town', how, text })

  let said: unknown[]
  let heardAsked: string[]
  // What the game has for the NPC, added to by the tests as it is said.
  let lines: ReturnType<typeof line>[]

  function mockVoice({ now = {}, refusal = null as string | null } = {}) {
    said = []
    heardAsked = []
    lines = [line(1, 'Ada', 'Is the gate open?')]
    server.use(
      http.get(`${API}/npcs/:id/heard`, ({ params, request }) => {
        const query = new URL(request.url).searchParams
        heardAsked.push(`${params.id} ${query.get('resref')} ${query.get('run')} ${query.get('after')}`)
        return HttpResponse.json({
          run: RUN, name: params.id === 'c1' ? 'Town Guard' : 'Hild the Smith', area: '2', area_name: 'Risenholm, Town',
          possessed: false, hidden: false, ...now, lines: lines.filter((l) => l.id > Number(query.get('after'))),
        })
      }),
      http.post(`${API}/npcs/:id/say`, async ({ params, request }) => {
        const body = await request.json() as { text: string, how: string }
        if (refusal) return HttpResponse.json({ error: refusal }, { status: 409 })
        said.push({ id: params.id, ...body })
        lines.push(line(lines.length + 1, 'Town Guard', body.text, body.how))
        return HttpResponse.json({ ok: true })
      }),
    )
  }

  // The window open with the NPCs on, as this DM last had it.
  async function openWithNPCs(onClose = vi.fn()) {
    localStorage.setItem('wellkeeper.location-filters', '{"npcs":true}')
    open(onClose)
    await screen.findByRole('button', { name: 'NPCs 2' })
  }

  const input = () => screen.getByRole('textbox', { name: 'Say as Town Guard' })

  it('picks one by clicking it, without putting a teleport pin there', async () => {
    mockGame()
    mockVoice()
    const user = userEvent.setup()
    await openWithNPCs()

    await user.click(dot('Town Guard'))

    expect(screen.getByRole('heading', { name: 'Speaking as Town Guard' })).toBeInTheDocument()
    expect(input()).toHaveFocus()
    expect(dot('Town Guard')).toHaveClass('location-map__dot--chosen')
    expect(screen.queryByAltText('Teleport target')).not.toBeInTheDocument()

    expect(await within(screen.getByRole('log')).findByText('Is the gate open?', { exact: false })).toBeInTheDocument()
    expect(heardAsked).toEqual(['c1 pw_cr_guard  0'])
  })

  it('picks one from the list, nearest to the character first', async () => {
    mockGame()
    mockVoice()
    const user = userEvent.setup()
    await openWithNPCs()

    await user.click(screen.getByRole('combobox', { name: 'Speak Through an NPC' }))
    const options = await screen.findAllByRole('option')
    expect(options.map((o) => o.textContent)).toEqual(['Hild the Smith10 m away', 'Town Guard80 m away'])

    await user.keyboard('guard{Enter}')
    expect(await screen.findByRole('heading', { name: 'Speaking as Town Guard' })).toBeInTheDocument()
  })

  it('says a line on Enter, and shows it as it was heard', async () => {
    mockGame()
    mockVoice()
    const user = userEvent.setup()
    await openWithNPCs()
    await user.click(dot('Town Guard'))
    await screen.findByText('Is the gate open?', { exact: false })

    await user.keyboard('*nods* It is.{Enter}')

    expect(await within(screen.getByRole('log')).findByText('*nods* It is.', { exact: false })).toBeInTheDocument()
    expect(said).toEqual([{ id: 'c1', resref: 'pw_cr_guard', how: 'talk', text: '*nods* It is.' }])
    await waitFor(() => expect(input()).toHaveValue(''))
    // Asked again at once, for only what came after the line it had.
    expect(heardAsked).toEqual(['c1 pw_cr_guard  0', `c1 pw_cr_guard ${RUN} 1`])

    await user.click(screen.getByRole('button', { name: 'Whisper' }))
    expect(input()).toHaveFocus()
    await user.keyboard('Go now.')
    await user.click(screen.getByRole('button', { name: 'Say' }))
    await waitFor(() => expect(said[1]).toEqual({ id: 'c1', resref: 'pw_cr_guard', how: 'whisper', text: 'Go now.' }))
  })

  it('shows what is written to the DMs meanwhile, and not what was before', async () => {
    mockGame()
    mockVoice()
    const user = userEvent.setup()
    const written = (id: number, text: string): DMChannelLine =>
      ({ id, at: 1797900100 + id, to: 'dms', pcid: 'pc-2', speaker: 'Brom', shown_as: '', dm: false, area: 'West Lake', text })
    const modal = (channel: DMChannelLine[]) =>
      <LocationModal view={{ pcid: 'pc-1', name: 'Ada' }} authToken="t" channel={channel} onClose={vi.fn()} />

    localStorage.setItem('wellkeeper.location-filters', '{"npcs":true}')
    const { rerender } = render(modal([written(1, 'Earlier.')]))
    await screen.findByRole('button', { name: 'NPCs 2' })
    await user.click(dot('Town Guard'))
    await screen.findByText('Is the gate open?', { exact: false })
    rerender(modal([written(1, 'Earlier.'), written(2, 'Is a DM on?')]))

    const log = within(screen.getByRole('log'))
    expect(log.getByText('Is a DM on?', { exact: false })).toBeInTheDocument()
    expect(log.getByText('DM Channel')).toBeInTheDocument()
    expect(log.queryByText('Earlier.', { exact: false })).not.toBeInTheDocument()
    // There is nowhere here to write one.
    expect(log.queryByRole('button')).not.toBeInTheDocument()
  })

  it('keeps the line when the game refuses it, and says why', async () => {
    mockGame()
    mockVoice({ refusal: 'That NPC is no longer there.' })
    const user = userEvent.setup()
    await openWithNPCs()
    await user.click(dot('Town Guard'))

    await user.keyboard('Halt!{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent('That NPC is no longer there.')
    expect(input()).toHaveValue('Halt!')
  })

  it('will not speak through one a DM in game is in, and says when players cannot hear it', async () => {
    mockGame()
    mockVoice({ now: { possessed: true, hidden: true } })
    const user = userEvent.setup()
    await openWithNPCs()
    await user.click(dot('Town Guard'))

    expect(await screen.findByText(/A DM in game is possessing Town Guard/)).toBeInTheDocument()
    expect(screen.getByText('Players cannot see or hear Town Guard.')).toBeInTheDocument()
    await user.keyboard('Halt!{Enter}')
    expect(screen.getByRole('button', { name: 'Say' })).toBeDisabled()
    expect(said).toEqual([])
  })

  it('says when it is somewhere the map is not showing, and goes there', async () => {
    mockGame({ people: { '2': { pcs: [], npcs: [GUARD, SMITH] }, a7: { pcs: [], npcs: [GUARD] } } })
    mockVoice({ now: { area: 'a7', area_name: 'West Lake' } })
    const user = userEvent.setup()
    await openWithNPCs()
    await user.click(dot('Town Guard'))

    await user.click(await screen.findByRole('button', { name: 'Show on Map' }))
    expect(await screen.findByText(/Showing West Lake/)).toBeInTheDocument()
    await waitFor(() => expect(dot('Town Guard')).toHaveClass('location-map__dot--chosen'))
    expect(screen.queryByRole('button', { name: 'Show on Map' })).not.toBeInTheDocument()
  })

  it('leaves the talk on Escape before the window, and neither with a line half written', async () => {
    mockGame()
    mockVoice()
    const onClose = vi.fn()
    const user = userEvent.setup()
    await openWithNPCs(onClose)
    await user.click(dot('Town Guard'))

    await user.keyboard('Hal{Escape}')
    expect(input()).toHaveValue('Hal')
    await user.click(document.querySelector('.ban-modal__overlay')!)
    expect(onClose).not.toHaveBeenCalled()

    await user.clear(input())
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('heading', { name: /Speaking as/ })).not.toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()

    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

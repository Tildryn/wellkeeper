import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Navbar from '@/Navbar'
import { PAGES, PAGE_TITLES } from '@/pages'

const defaultProps = {
  activePage: PAGES.ONLINE_PLAYERS,
  onNavigate: vi.fn(),
  onLogout: vi.fn(),
  isDM: true,
  displayName: 'TestDM',
}

describe('Navbar', () => {
  it('renders the brand title', () => {
    render(<Navbar {...defaultProps} />)
    expect(screen.getByText(/wellkeeper/i)).toBeInTheDocument()
  })

  it('shows the displayName when provided', () => {
    render(<Navbar {...defaultProps} displayName="HeroName" />)
    expect(screen.getByText('HeroName')).toBeInTheDocument()
  })

  it('omits the displayName section when null', () => {
    const { container } = render(<Navbar {...defaultProps} displayName={null} />)
    expect(container.querySelector('.navbar__display-name')).toBeNull()
  })

  it('shows DM nav items when isDM is true', () => {
    render(<Navbar {...defaultProps} isDM={true} />)
    expect(screen.getByRole('button', { name: /online players/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /all players/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^bans$/i })).toBeInTheDocument()
  })

  it('hides DM nav items when isDM is false', () => {
    render(<Navbar {...defaultProps} isDM={false} />)
    expect(screen.queryByRole('button', { name: /online players/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /all players/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^bans$/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'DM Tools' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Data' })).not.toBeInTheDocument()
  })

  it('offers every page to a DM, on the bar or in a menu', async () => {
    const user = userEvent.setup()
    render(<Navbar {...defaultProps} />)
    const shown = new Set<string>()
    const collect = () => screen.getAllByRole('button').forEach((b) => shown.add(b.getAttribute('aria-label') ?? b.textContent!.trim()))
    collect()
    for (const label of ['DM Tools', 'Data']) {
      await user.click(screen.getByRole('button', { name: label }))
      collect()
    }
    for (const title of Object.values(PAGE_TITLES)) expect(shown).toContain(title)
  })

  it('keeps a menu shut until its button is clicked, and shuts it on a second click', async () => {
    const user = userEvent.setup()
    render(<Navbar {...defaultProps} />)
    const toggle = screen.getByRole('button', { name: 'DM Tools' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: 'Events' })).not.toBeInTheDocument()

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(within(screen.getByRole('list', { name: 'DM Tools' })).getByRole('button', { name: 'Events' })).toBeInTheDocument()

    await user.click(toggle)
    expect(screen.queryByRole('button', { name: 'Events' })).not.toBeInTheDocument()
  })

  it('goes to a page picked from a menu, shuts it, and leaves focus on its button', async () => {
    const onNavigate = vi.fn()
    const user = userEvent.setup()
    render(<Navbar {...defaultProps} onNavigate={onNavigate} />)
    await user.click(screen.getByRole('button', { name: 'Data' }))
    await user.click(screen.getByRole('button', { name: 'Economy' }))
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith(PAGES.ECONOMY)
    expect(screen.queryByRole('list', { name: 'Data' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Data' })).toHaveFocus()
  })

  it('shuts an open menu when the other is opened, on a click elsewhere, and when focus moves on', async () => {
    const user = userEvent.setup()
    render(<><Navbar {...defaultProps} /><p>Elsewhere</p></>)
    await user.click(screen.getByRole('button', { name: 'DM Tools' }))
    await user.click(screen.getByRole('button', { name: 'Data' }))
    expect(screen.queryByRole('list', { name: 'DM Tools' })).not.toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Data' })).toBeInTheDocument()

    await user.click(screen.getByText('Elsewhere'))
    expect(screen.queryByRole('list', { name: 'Data' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Data' }))
    for (let i = 0; i < 4; i++) await user.tab()
    expect(screen.getByRole('button', { name: 'Rune Index' })).toHaveFocus()
    await user.tab()
    expect(screen.queryByRole('list', { name: 'Data' })).not.toBeInTheDocument()
  })

  it('shuts a menu on Escape without the page seeing the key', async () => {
    const onKey = vi.fn()
    window.addEventListener('keydown', onKey)
    const user = userEvent.setup()
    render(<Navbar {...defaultProps} />)
    await user.click(screen.getByRole('button', { name: 'Data' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('list', { name: 'Data' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Data' })).toHaveFocus()
    expect(onKey).not.toHaveBeenCalled()

    await user.keyboard('{Escape}')
    expect(onKey).toHaveBeenCalledOnce()
    window.removeEventListener('keydown', onKey)
  })

  it('lights the menu that holds the active page, and marks the page inside it', async () => {
    const user = userEvent.setup()
    render(<Navbar {...defaultProps} activePage={PAGES.METRICS} />)
    expect(screen.getByRole('button', { name: 'Data' })).toHaveClass('navbar__link--active')
    expect(screen.getByRole('button', { name: 'DM Tools' })).not.toHaveClass('navbar__link--active')
    await user.click(screen.getByRole('button', { name: 'Data' }))
    expect(screen.getByRole('button', { name: 'Metrics' })).toHaveAttribute('aria-current', 'page')
  })

  it('marks the active page button with aria-current="page"', () => {
    render(<Navbar {...defaultProps} activePage={PAGES.ALL_PLAYERS} />)
    expect(screen.getByRole('button', { name: /all players/i })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('button', { name: /online players/i })).not.toHaveAttribute('aria-current')
  })

  it('calls onNavigate with the correct page when a nav item is clicked', async () => {
    const onNavigate = vi.fn()
    const user = userEvent.setup()
    render(<Navbar {...defaultProps} onNavigate={onNavigate} />)
    await user.click(screen.getByRole('button', { name: /all players/i }))
    expect(onNavigate).toHaveBeenCalledWith(PAGES.ALL_PLAYERS)
  })

  it('calls onLogout when the Logout button is clicked', async () => {
    const onLogout = vi.fn()
    const user = userEvent.setup()
    render(<Navbar {...defaultProps} onLogout={onLogout} />)
    await user.click(screen.getByRole('button', { name: /logout/i }))
    expect(onLogout).toHaveBeenCalled()
  })

  it('always shows the My CD Keys button regardless of isDM', () => {
    render(<Navbar {...defaultProps} isDM={false} />)
    expect(screen.getByRole('button', { name: /my cd keys/i })).toBeInTheDocument()
  })

  it('always shows the Settings button regardless of isDM', () => {
    render(<Navbar {...defaultProps} isDM={false} />)
    expect(screen.getByRole('button', { name: /settings/i })).toBeInTheDocument()
  })

  it('calls onNavigate with MY_CD_KEYS when My CD Keys is clicked', async () => {
    const onNavigate = vi.fn()
    const user = userEvent.setup()
    render(<Navbar {...defaultProps} onNavigate={onNavigate} />)
    await user.click(screen.getByRole('button', { name: /my cd keys/i }))
    expect(onNavigate).toHaveBeenCalledWith(PAGES.MY_CD_KEYS)
  })

  it('calls onNavigate with SETTINGS when the Settings button is clicked', async () => {
    const onNavigate = vi.fn()
    const user = userEvent.setup()
    render(<Navbar {...defaultProps} onNavigate={onNavigate} />)
    await user.click(screen.getByRole('button', { name: /settings/i }))
    expect(onNavigate).toHaveBeenCalledWith(PAGES.SETTINGS)
  })

  it('marks My CD Keys as active when activePage is MY_CD_KEYS', () => {
    render(<Navbar {...defaultProps} activePage={PAGES.MY_CD_KEYS} />)
    expect(screen.getByRole('button', { name: /my cd keys/i })).toHaveAttribute('aria-current', 'page')
  })

  it('marks Settings as active when activePage is SETTINGS', () => {
    render(<Navbar {...defaultProps} activePage={PAGES.SETTINGS} />)
    expect(screen.getByRole('button', { name: /settings/i })).toHaveAttribute('aria-current', 'page')
  })
})

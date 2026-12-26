import { useEffect, useId, useRef, useState } from "react";
import "./Navbar.css";
import { PAGES, PAGE_TITLES, type Page } from "./pages";
import { IconWell, IconCog, IconChevronDown } from "./Icons";

interface NavbarProps {
  activePage: Page;
  onNavigate: (page: Page) => void;
  onLogout: () => void;
  isDM: boolean;
  displayName: string | null;
}

// The player pages, which DMs open most, stay on the bar itself. The rest are
// in two menus: DM Tools for running the game, Data for what is only looked up.
const PLAYER_PAGES: Page[] = [PAGES.ONLINE_PLAYERS, PAGES.ALL_PLAYERS, PAGES.BANS];

const NAV_GROUPS: { label: string; pages: Page[] }[] = [
  { label: "DM Tools", pages: [PAGES.CHAT_LOG, PAGES.EVENTS, PAGES.NOTICEBOARDS, PAGES.PROJECTS, PAGES.FOOD_MORALE] },
  { label: "Data",     pages: [PAGES.ECONOMY, PAGES.DEMOGRAPHICS, PAGES.METRICS, PAGES.RUNES] },
];

interface NavLinkProps {
  page: Page;
  activePage: Page;
  onNavigate: (page: Page) => void;
}

function NavLink({ page, activePage, onNavigate }: NavLinkProps) {
  const active = activePage === page;
  return (
    <button
      className={`navbar__link${active ? " navbar__link--active" : ""}`}
      onClick={() => onNavigate(page)}
      aria-current={active ? "page" : undefined}
    >
      {PAGE_TITLES[page]}
    </button>
  );
}

interface NavGroupProps {
  label: string;
  pages: Page[];
  activePage: Page;
  onNavigate: (page: Page) => void;
}

// A button that opens a list of pages under it. It is lit while one of its
// pages is the one shown, since that page's own link is out of sight.
function NavGroup({ label, pages, activePage, onNavigate }: NavGroupProps) {
  const [open, setOpen] = useState(false);
  const itemRef = useRef<HTMLLIElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const active = pages.includes(activePage);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!itemRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  // Focus goes back to the button: the link that had it is about to go.
  const close = () => {
    setOpen(false);
    toggleRef.current?.focus();
  };

  return (
    <li
      ref={itemRef}
      className="navbar__group"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        // The Rune Index closes its open rune on an Escape that reaches the window.
        e.stopPropagation();
        close();
      }}
      // Only when focus lands somewhere else. Safari does not focus a button it
      // clicks, so there focus goes nowhere just before a click on a link here,
      // and closing then would take the link away before the click reached it.
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={toggleRef}
        className={`navbar__link navbar__toggle${active ? " navbar__link--active" : ""}`}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
      >
        {label} <IconChevronDown />
      </button>
      {open && (
        <ul id={menuId} className="navbar__menu" aria-label={label}>
          {pages.map((page) => (
            <li key={page}>
              <NavLink page={page} activePage={activePage} onNavigate={(p) => { close(); onNavigate(p); }} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Navbar({ activePage, onNavigate, onLogout, isDM, displayName }: NavbarProps) {
  return (
    <nav className="navbar" aria-label="Main navigation">
      <span className="navbar__title">
        <IconWell /> Wellkeeper
        {displayName && <span className="navbar__display-name"><span className="navbar__display-name-prefix">as </span>{displayName}</span>}
      </span>
      {isDM && (
        <ul className="navbar__links">
          {PLAYER_PAGES.map((page) => (
            <li key={page}>
              <NavLink page={page} activePage={activePage} onNavigate={onNavigate} />
            </li>
          ))}
          {NAV_GROUPS.map((group) => (
            <NavGroup key={group.label} {...group} activePage={activePage} onNavigate={onNavigate} />
          ))}
        </ul>
      )}
      <div className="navbar__user-row">
        <NavLink page={PAGES.MY_CD_KEYS} activePage={activePage} onNavigate={onNavigate} />
      </div>
      <div className="navbar__controls">
        <button
          className={`navbar__link navbar__link--icon${activePage === PAGES.SETTINGS ? " navbar__link--active" : ""}`}
          onClick={() => onNavigate(PAGES.SETTINGS)}
          aria-label={PAGE_TITLES[PAGES.SETTINGS]}
          aria-current={activePage === PAGES.SETTINGS ? "page" : undefined}
        >
          <IconCog />
        </button>
        <button className="navbar__logout" onClick={onLogout}>Logout</button>
      </div>
    </nav>
  );
}

export default Navbar;

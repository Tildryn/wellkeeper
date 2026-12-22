import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fuzzyRank } from "./fuzzy";
import { IconRefresh, IconSheet } from "./Icons";
import NwnText from "./NwnText";
import type { ChatLogView, SheetView } from "./types";
import "./EconomyPage.css";
import "./ProjectsPage.css";
import "./ChatLogPage.css";

// What a character has said in game, and what was said around them, from
// wkserver's /chat_log and /characters/:pcid/chat. The game records every
// line as it is said (pw_inc_chatlog in the module). Tells are recorded too,
// but apart, and wkserver has no route that reads them.
//
// Read-only, and nobody in game is told. Lines are in the game's colours, as
// the Eavesdropping panel's are, and in the DM's own time zone.

const API = import.meta.env.VITE_API_URL;
const auth = (token: string | null) => ({ Authorization: `Bearer ${token ?? ""}` });

type Character = { pcid: string; name: string; accounts: string[]; cd_keys: string[]; latest: number };
type Characters = { characters: Character[]; first: number | null; keep_days: number };
type Line = {
  id: number; at: number; pcid: string | null; speaker: string; shown_as: string; dm: boolean;
  how: "talk" | "whisper" | "shout" | "party" | "dms"; area: string | null; text: string; own: boolean;
};
type Place = { at: number; id: number };
type Page = { lines: Line[]; earlier: Place | null };

// What the lines shown were asked for with.
type Query = { pcid: string; text: string; from: string; to: string; nearby: boolean };

// The list is every character who has spoken, which can be hundreds: this many
// are drawn, and the filter finds the rest.
const LISTED = 60;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");
const day = (seconds: number) => {
  const d = new Date(seconds * 1000);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};
const clock = (seconds: number) => {
  const d = new Date(seconds * 1000);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// Midnight at the start of a date box's day, in the DM's time zone, or of the
// day after it.
const midnight = (date: string, after = 0) => {
  const [y, m, d] = date.split("-").map(Number);
  return Math.floor(new Date(y, m - 1, d + after).getTime() / 1000);
};

const HOW = { talk: "", whisper: "Whisper", shout: "Shout", party: "Party", dms: "To the DMs" } as const;

function pathOf(q: Query, before: Place | null): string {
  const params = new URLSearchParams();
  if (q.text) params.set("text", q.text);
  if (q.from) params.set("from", String(midnight(q.from)));
  if (q.to) params.set("to", String(midnight(q.to, 1)));
  if (q.nearby) params.set("nearby", "1");
  if (before) params.set("before", `${before.at}-${before.id}`);
  const query = params.toString();
  return `/characters/${encodeURIComponent(q.pcid)}/chat${query ? `?${query}` : ""}`;
}

// What was said around the last line of one page and the first of the next is
// in both, so a line already there is not added again.
function joined(earlier: Line[], later: Line[]): Line[] {
  const have = new Set(later.map((l) => l.id));
  return [...earlier.filter((l) => !have.has(l.id)), ...later].sort((a, b) => a.at - b.at || a.id - b.id);
}

async function getJson<T>(path: string, token: string | null, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${API}${path}`, { cache: "no-store", headers: auth(token), signal });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(typeof body?.error === "string" ? body.error : `Server error (${res.status}).`);
  return body as T;
}

function CharacterList({ characters, current, filter, onFilter, onPick }: {
  characters: Character[]; current: string | null; filter: string; onFilter: (text: string) => void; onPick: (c: Character) => void;
}) {
  const found = useMemo(() => fuzzyRank(filter.trim(), characters, (c) => [c.name, ...c.accounts, ...c.cd_keys].join(" ")), [filter, characters]);
  const shown = found.slice(0, LISTED);

  return (
    <aside className="projects__list" aria-label="Characters">
      <input className="search-input chat-log__filter" type="search" aria-label="Filter characters"
        placeholder="Character, player, or CD key" value={filter} onChange={(e) => onFilter(e.target.value)} />
      <p className="projects__tally">
        <b>{shown.length}</b> of <b>{characters.length}</b> characters, {filter.trim() ? "closest match" : "latest to speak"} first
      </p>
      <ul className="chat-log__characters">
        {shown.map((c) => (
          <li key={c.pcid}>
            <button type="button" className="projects__row" aria-pressed={c.pcid === current} onClick={() => onPick(c)}>
              <span className="projects__row-name">{c.name || "Unknown"}</span>
              <span className="projects__row-summary">{c.accounts.length > 0 && `${c.accounts.join(", ")}, `}last spoke {day(c.latest)}</span>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}

function LogLine({ line: l }: { line: Line }) {
  return (
    <p className={`chat-log__line${l.own ? " chat-log__line--own" : ""}`}>
      <time className="chat-log__time" dateTime={new Date(l.at * 1000).toISOString()} title={new Date(l.at * 1000).toLocaleString()}>{clock(l.at)}</time>
      <span>
        <b className="chat-log__speaker">{l.speaker}</b>
        {l.shown_as && <span className="chat-log__how"> (as {l.shown_as})</span>}
        {l.dm && <span className="chat-log__how"> (DM)</span>}
        {HOW[l.how] && <span className="chat-log__how"> ({HOW[l.how]})</span>}
        {": "}<NwnText text={l.text} />
      </span>
    </p>
  );
}

// Each line with the heading that goes above it, if any: one for each day and
// each area. Party chat is not said in an area, so it stays under whichever
// heading it falls.
function withHeadings(lines: Line[]): { line: Line; heading: string }[] {
  let today = "";
  let area: string | null = null;
  return lines.map((line) => {
    const newDay = day(line.at) !== today;
    const newArea = line.how !== "party" && (line.own || line.how !== "dms") && line.area !== null && line.area !== area;
    if (newDay) today = day(line.at);
    if (newArea) area = line.area;
    return { line, heading: newDay || newArea ? [newDay && today, area].filter(Boolean).join(", ") : "" };
  });
}

function LogLines({ lines }: { lines: Line[] }) {
  return withHeadings(lines).map(({ line, heading }) => (
    <Fragment key={line.id}>
      {heading && <h4 className="chat-log__heading">{heading}</h4>}
      <LogLine line={line} />
    </Fragment>
  ));
}

function Log({ query, name, authToken }: { query: Query; name: string; authToken: string | null }) {
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Opened at the latest line. Earlier ones go in above, so the log is moved
  // down by their height to keep what the DM was reading where it was.
  const logRef = useRef<HTMLDivElement>(null);
  const fromBottom = useRef(0);
  useLayoutEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight - fromBottom.current;
  }, [page]);

  useEffect(() => {
    const asked = new AbortController();
    getJson<Page>(pathOf(query, null), authToken, asked.signal)
      .then(setPage, (e: Error) => { if (!asked.signal.aborted) setError(e.message); });
    return () => asked.abort();
  }, [query, authToken]);

  async function loadEarlier() {
    if (!page?.earlier) return;
    setBusy(true);
    setError(null);
    try {
      const next = await getJson<Page>(pathOf(query, page.earlier), authToken);
      const log = logRef.current;
      fromBottom.current = log ? log.scrollHeight - log.scrollTop : 0;
      setPage({ lines: joined(next.lines, page.lines), earlier: next.earlier });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const own = page?.lines.filter((l) => l.own).length ?? 0;
  const fromOldLog = query.nearby && (page?.lines.some((l) => l.area === null) ?? false);

  return (
    <>
      {error && <p role="alert" className="projects__notice projects__notice--error">{error}</p>}
      {!page && !error && <p role="status">Loading what {name} has said...</p>}
      {page && own === 0 && (
        <p className="economy__empty">
          {query.text || query.from || query.to ? `Nothing ${name} said fits this search.` : `Nothing ${name} has said is on record.`}
        </p>
      )}
      {page && own > 0 && (
        <section className="economy__card projects__card" aria-label="Chat">
          <div className="projects__card-head">
            <span className="projects__muted" role="status">
              {own} line{own === 1 ? "" : "s"} by {name}{page.earlier ? ", with more before them" : ""}
            </span>
            {page.earlier && (
              <button type="button" className="refresh-btn" disabled={busy} onClick={loadEarlier}>
                {busy ? "Loading..." : "Show Earlier Lines"}
              </button>
            )}
          </div>
          {fromOldLog && (
            <p className="projects__hint">
              Lines without a place come from old server logs, which do not say where they were said or what was said around them.
            </p>
          )}
          {/* Focusable, so that it can be scrolled from the keyboard. */}
          <div className="chat-log__log" role="region" aria-label={`What ${name} said`} tabIndex={0} ref={logRef}>
            <LogLines lines={page.lines} />
          </div>
        </section>
      )}
    </>
  );
}

function ChatLogPage({ authToken, view, onPick, onSheet }: {
  authToken: string | null;
  // The character shown, held by the app, as the player lists open this page
  // on one.
  view: ChatLogView | null;
  onPick: (view: ChatLogView) => void;
  onSheet?: (view: SheetView) => void;
}) {
  const [state, setState] = useState<Characters | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");

  const [nearby, setNearby] = useState(true);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  // The search box as typed, and as last searched for.
  const [typed, setTyped] = useState("");
  const [text, setText] = useState("");
  // Counts presses of Refresh, each of which loads the lines afresh.
  const [refreshed, setRefreshed] = useState(0);

  const load = useCallback(() => {
    getJson<Characters>("/chat_log/characters", authToken)
      .then((next) => { setState(next); setError(null); }, (e: Error) => setError(e.message));
  }, [authToken]);
  useEffect(load, [load]);

  const pcid = view?.pcid ?? null;
  const query = useMemo<Query | null>(() => (pcid ? { pcid, text, from, to, nearby } : null), [pcid, text, from, to, nearby]);
  const picked = state?.characters.find((c) => c.pcid === pcid);
  const name = picked?.name || view?.name || "this character";

  return (
    <div className="economy projects chat-log">
      <h2 className="sr-only">Chat Log</h2>
      <div className="list-toolbar">
        <p className="projects__tally">
          What characters have said in game. Tells are not included.
          {state?.first != null && <> On record since {day(state.first)}{state.keep_days > 0 && `, and kept for ${state.keep_days} days`}.</>}
        </p>
        <div className="projects__buttons">
          <button className="refresh-btn refresh-btn--refresh" aria-label="Refresh" onClick={() => { load(); setRefreshed((n) => n + 1); }}>
            <IconRefresh /><span className="refresh-btn__label" aria-hidden="true"> Refresh</span>
          </button>
        </div>
      </div>

      {!state && !error && <p role="status">Loading...</p>}
      {error && <p role="alert" style={{ color: "#c0323a" }}>Error: {error}</p>}

      {state && (
        <div className="projects__layout">
          <CharacterList characters={state.characters} current={pcid} filter={filter} onFilter={setFilter}
            onPick={(c) => onPick({ pcid: c.pcid, name: c.name })} />

          <div className="projects__main">
            {!query && <p className="economy__empty">{state.characters.length === 0 ? "No chat has been recorded yet." : "Choose a character to read what they have said."}</p>}
            {query && (
              <>
                <div className="projects__head">
                  <div>
                    <h3>{name}</h3>
                    {picked && picked.accounts.length > 0 && <p className="projects__muted">Played by {picked.accounts.join(", ")}</p>}
                  </div>
                  {onSheet && (
                    <button type="button" className="refresh-btn" title="See this character's sheet" onClick={() => onSheet({ pcid: query.pcid, name })}>
                      <IconSheet /> Sheet
                    </button>
                  )}
                </div>

                <form className="chat-log__search" role="search" aria-label="Search their chat" onSubmit={(e) => { e.preventDefault(); setText(typed.trim()); }}>
                  <label className="projects__field chat-log__words">
                    <span>Words They Said</span>
                    <input type="search" value={typed} maxLength={200}
                      onChange={(e) => { setTyped(e.target.value); if (e.target.value === "") setText(""); }} />
                  </label>
                  <label className="projects__field"><span>From</span><input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
                  <label className="projects__field"><span>To</span><input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
                  {/* Without a submit button, Enter in a form of several fields does nothing. */}
                  <button type="submit" className="refresh-btn chat-log__button">Search</button>
                  <button type="button" className="refresh-btn chat-log__button chat-log__nearby" aria-pressed={nearby}
                    title="Also show what others said within ten minutes of each line, near enough to hear or in the same party, and what DMs said on the DM channel around a message to them"
                    onClick={() => setNearby((on) => !on)}>
                    Show Others Nearby
                  </button>
                </form>

                <Log key={`${JSON.stringify(query)} ${refreshed}`} query={query} name={name} authToken={authToken} />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default ChatLogPage;

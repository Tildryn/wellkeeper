import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { IconRefresh, IconSheet } from "./Icons";
import type { SheetView } from "./types";
import "./EconomyPage.css";
import "./ProjectsPage.css";
import "./EventsPage.css";

// The DMs' record of the events they run (a plot beat, a festival, a battle),
// each with a name, a real-world date, a write-up for the DMs, one that every
// participant reads on their Timeline, and a private note for each of them,
// from wkserver's /dm_events. The same events, and the same changes, as the
// Event Manager in game (/events), but for Summon All, Add Target, and Add
// Selected, which need a DM standing in the world. The game keeps them and
// answers for them itself (pw_rpc_dmevents in the module), so a change is on
// each participant's Timeline in game at once, and in the DMs' windows there.
//
// The page asks again every few seconds while in view, so a change made in
// game, or a participant logging in or out, turns up on its own. A field holds
// what this DM typed until it is saved, as the in-game window's do, so an
// update never wipes it.

const API = import.meta.env.VITE_API_URL;
const auth = (token: string | null) => ({ Authorization: `Bearer ${token ?? ""}` });

const POLL_MS = 5000;
const SEARCH_MS = 300;

type DMEvent = {
  id: number; name: string; day: number; month: number; year: number; date: string; by: string; members: number;
  dm_desc: string; pc_desc: string;
};
type Participant = { uuid: string; name: string; note: string; online: boolean };
type Detail = DMEvent & { participants: Participant[] };
type State = { events: DMEvent[]; limits: { name: number; text: number } };
type Change = State & { event: Detail | null; message: string };
type Found = { characters: { uuid: string; name: string; member: boolean }[]; more: number };

type Notice = { text: string; error: boolean } | null;
type Act = (method: "POST" | "PATCH" | "DELETE", path: string, body?: object) => Promise<boolean>;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number, width = 2) => String(n).padStart(width, "0");

// "14 Dec 2026", as the Projects page writes a day. An event's date is a day
// in the calendar, not a moment, so it is written from its parts and no time
// zone can move it.
const longDate = (e: DMEvent) => `${e.day} ${MONTHS[e.month - 1] ?? "?"} ${e.year}`;
// As an <input type="date"> holds it.
const isoDate = (e: DMEvent) => `${pad(e.year, 4)}-${pad(e.month)}-${pad(e.day)}`;
const participants = (n: number) => `${n} participant${n === 1 ? "" : "s"}`;

// The reply's JSON, or an Error carrying the reason the server gave: the
// game's own refusals come back in `error` and are written to be shown as
// they are.
async function readJson<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(typeof body?.error === "string" ? body.error : `Server error (${res.status}).`);
  return body as T;
}

function Card({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="economy__card projects__card">
      <div className="projects__card-head">
        <h4>{title}</h4>
        {note && <span className="projects__muted">{note}</span>}
      </div>
      {children}
    </section>
  );
}

function EventList({ events, current, filter, onFilter, onPick }: {
  events: DMEvent[]; current: number | null; filter: string; onFilter: (text: string) => void; onPick: (id: number) => void;
}) {
  // By any of what the in-game list's rows and tooltips show, and the PC
  // Description, which they do not.
  const wanted = filter.trim().toLowerCase();
  const shown = wanted === "" ? events : events.filter((e) =>
    [e.name, e.date, longDate(e), e.by, e.dm_desc, e.pc_desc].some((text) => text.toLowerCase().includes(wanted)));

  return (
    <aside className="projects__list" aria-label="Events">
      {events.length > 0 && (
        <input className="search-input dmevents__filter" type="search" aria-label="Filter events"
          placeholder="Filter by name, date, or text" value={filter} onChange={(e) => onFilter(e.target.value)} />
      )}
      <p className="projects__tally">
        {wanted === "" ? <><b>{events.length}</b> event{events.length === 1 ? "" : "s"}, newest first</>
          : <><b>{shown.length}</b> of <b>{events.length}</b> events</>}
      </p>
      {events.length === 0 && <p className="economy__empty">No events yet. Click New Event to record the first.</p>}
      <ul>
        {shown.map((e) => (
          <li key={e.id}>
            <button type="button" className="projects__row" aria-pressed={e.id === current}
              title={`Created By: ${e.by}${e.dm_desc ? `\n${e.dm_desc.slice(0, 200)}${e.dm_desc.length > 200 ? "..." : ""}` : ""}`}
              onClick={() => onPick(e.id)}>
              <span className="projects__row-name">{e.name}</span>
              <span className="projects__row-summary">{longDate(e)}, {participants(e.members)}</span>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}

// One participant, with their private note, which opens for editing in place.
function ParticipantRow({ eventId, person: p, limit, busy, act, onSheet }: {
  eventId: number; person: Participant; limit: number; busy: boolean; act: Act; onSheet?: (view: SheetView) => void;
}) {
  // What is typed in the note while it is open; null while it is closed.
  const [note, setNote] = useState<string | null>(null);
  const path = `/dm_events/${eventId}/participants/${encodeURIComponent(p.uuid)}`;

  const save = async () => {
    if (note !== null && await act("PATCH", path, { note })) setNote(null);
  };

  return (
    <li className="dmevents__person">
      <div className="dmevents__person-head">
        <span className="dmevents__person-name">{p.name}</span>
        <span className={`dmevents__online${p.online ? " dmevents__online--on" : ""}`}>{p.online ? "Online" : "Offline"}</span>
        <div className="projects__buttons">
          {onSheet && (
            <button type="button" className="refresh-btn" aria-label={`Character Sheet for ${p.name}`}
              title="See this character's sheet" onClick={() => onSheet({ pcid: p.uuid, name: p.name })}>
              <IconSheet /> Sheet
            </button>
          )}
          {note === null && (
            <button type="button" className="refresh-btn" disabled={busy} aria-label={`${p.note ? "Edit" : "Add"} Note for ${p.name}`}
              title="Write what this character alone should know" onClick={() => setNote(p.note)}>
              {p.note ? "Edit Note" : "Add Note"}
            </button>
          )}
          <button type="button" className="refresh-btn projects__btn--danger" disabled={busy} aria-label={`Remove ${p.name}`}
            title="Take the event off this character's Timeline" onClick={() => act("DELETE", path)}>Remove</button>
        </div>
      </div>
      {note !== null ? (
        <div className="dmevents__note-edit">
          <textarea value={note} maxLength={limit} rows={3} aria-label={`Private Note for ${p.name}`}
            placeholder="What this character alone saw, lost, or learned." onChange={(e) => setNote(e.target.value)} />
          <div className="projects__actions">
            <button type="button" className="refresh-btn" onClick={() => setNote(null)}>Cancel</button>
            <button type="button" className="refresh-btn projects__btn--go" disabled={busy || note === p.note} onClick={save}>
              Save Note
            </button>
          </div>
        </div>
      ) : (
        <p className={`dmevents__note${p.note ? "" : " dmevents__note--none"}`}>{p.note || "No private note yet."}</p>
      )}
    </li>
  );
}

// Finding characters to add by any part of their name, as the in-game
// window's search does, asked once the typing pauses.
function AddParticipants({ event: e, authToken, busy, act }: { event: Detail; authToken: string | null; busy: boolean; act: Act }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; result: Found } | null>(null);
  const [problem, setProblem] = useState<{ query: string; text: string } | null>(null);
  const wanted = query.trim();

  useEffect(() => {
    if (wanted === "") return;
    const abort = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`${API}/dm_events/${e.id}/candidates?name=${encodeURIComponent(wanted)}`, {
          cache: "no-store", signal: abort.signal, headers: auth(authToken),
        });
        setFound({ query: wanted, result: await readJson<Found>(res) });
        setProblem(null);
      } catch (err) {
        if (!abort.signal.aborted) setProblem({ query: wanted, text: (err as Error).message });
      }
    }, SEARCH_MS);
    return () => { clearTimeout(t); abort.abort(); };
  }, [authToken, e.id, wanted]);

  // Answers for what is typed now only, so a click cannot add someone the
  // list no longer stands for. Who takes part is the event's as it is now,
  // which the page keeps current, rather than as it was when the search ran.
  const result = wanted !== "" && found?.query === wanted ? found.result : null;
  const failed = wanted !== "" && problem?.query === wanted ? problem.text : null;
  const taking = new Set(e.participants.map((p) => p.uuid));

  // Two characters can share a name: the start of each one's UUID tells them apart.
  const names = new Map<string, number>();
  result?.characters.forEach((c) => names.set(c.name, (names.get(c.name) ?? 0) + 1));

  return (
    <Card title="Add Participants" note="Any character who has logged in, online or not">
      <input className="search-input dmevents__search" type="search" aria-label="Character name" placeholder="Character name"
        autoComplete="off" value={query} onChange={(ev) => setQuery(ev.target.value)} />
      {failed && <p role="alert" className="projects__notice projects__notice--error">{failed}</p>}
      {result && result.characters.length === 0 && <p className="economy__empty">No character's name holds "{wanted}".</p>}
      {result && result.characters.length > 0 && (
        <ul className="dmevents__found" aria-label="Characters Found">
          {result.characters.map((c) => (
            <li key={c.uuid}>
              <span className="dmevents__person-name">
                {c.name}
                {(names.get(c.name) ?? 0) > 1 && <span className="projects__muted"> ({c.uuid.slice(0, 8)})</span>}
              </span>
              {taking.has(c.uuid) ? <span className="projects__muted">Taking Part</span> : (
                <button type="button" className="refresh-btn projects__btn--go" disabled={busy} aria-label={`Add ${c.name}`}
                  onClick={() => act("POST", `/dm_events/${e.id}/participants`, { uuid: c.uuid })}>Add</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {result && result.more > 0 && <p className="projects__hint">{result.more} more. Type more of the name to find them.</p>}
      <p className="projects__hint">
        To add someone you can see, or bring every participant who is online to you, use the Event Manager in game (/events).
      </p>
    </Card>
  );
}

function EventDetail({ state, event: e, busy, act, say, authToken, onSheet }: {
  state: State; event: Detail; busy: boolean; act: Act; say: (text: string) => void; authToken: string | null;
  onSheet?: (view: SheetView) => void;
}) {
  const { limits } = state;

  // Each field shows the event's own value until something is typed in it.
  const [name, setName] = useState<string | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [dmDesc, setDmDesc] = useState<string | null>(null);
  const [pcDesc, setPcDesc] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const nameShown = name ?? e.name;
  const dateShown = date ?? isoDate(e);
  const dmShown = dmDesc ?? e.dm_desc;
  const pcShown = pcDesc ?? e.pc_desc;
  const dirty = nameShown !== e.name || dateShown !== isoDate(e) || dmShown !== e.dm_desc || pcShown !== e.pc_desc;

  const save = async () => {
    // "" while what is typed is not yet a whole date.
    const parts = /^(\d+)-(\d{2})-(\d{2})$/.exec(dateShown);
    if (nameShown.trim() === "") { say("Give the event a name first."); return; }
    if (!parts) { say("Choose a date first."); return; }

    const fields = {
      name: nameShown, day: Number(parts[3]), month: Number(parts[2]), year: Number(parts[1]), dm_desc: dmShown, pc_desc: pcShown,
    };
    if (await act("PATCH", `/dm_events/${e.id}`, fields)) {
      setName(null); setDate(null); setDmDesc(null); setPcDesc(null);
    }
  };

  const remove = async () => {
    await act("DELETE", `/dm_events/${e.id}`);
    setConfirming(false);
  };

  return (
    <div className="projects__detail">
      <div className="projects__head">
        <div>
          <h3>{e.name}</h3>
          <p className="projects__muted">Created by {e.by || "nobody known"}.</p>
        </div>
        <span className="projects__state">{longDate(e)}, {participants(e.participants.length)}</span>
      </div>

      <Card title="Details">
        <div className="dmevents__row">
          <label className="projects__field dmevents__name">
            <span>Name</span>
            <input value={nameShown} maxLength={limits.name} placeholder="What is the event called?"
              title="Shown on every participant's Timeline" onChange={(ev) => setName(ev.target.value)} />
          </label>
          <label className="projects__field">
            <span>Date</span>
            <input type="date" className="dmevents__date" value={dateShown} min="0001-01-01" max="9999-12-31"
              title="The real-world date the event relates to. It decides where the event first lands on a participant's Timeline."
              onChange={(ev) => setDate(ev.target.value)} />
          </label>
        </div>
        <label className="projects__field">
          <span>DM Description</span>
          <textarea value={dmShown} maxLength={limits.text} rows={4} placeholder="Notes for DMs. Players never see this."
            onChange={(ev) => setDmDesc(ev.target.value)} />
        </label>
        <label className="projects__field">
          <span>PC Description</span>
          <textarea value={pcShown} maxLength={limits.text} rows={4} placeholder="What every participant reads on their Timeline."
            onChange={(ev) => setPcDesc(ev.target.value)} />
        </label>
        <p className="projects__hint">
          Participants read the name, date, and PC Description on their Timeline. A change to any of them marks the event
          unread there. Use a private note for what only one of them should know.
        </p>
        {confirming ? (
          <div className="projects__confirm" role="group" aria-label="Confirm">
            <p>Delete {e.name}? It comes off the Timeline of every participant.</p>
            <div className="projects__actions projects__actions--left">
              <button type="button" className="refresh-btn projects__btn--danger" disabled={busy} onClick={remove}>Delete Event</button>
              <button type="button" className="refresh-btn" onClick={() => setConfirming(false)}>Back</button>
            </div>
          </div>
        ) : (
          <div className="projects__actions">
            <button type="button" className="refresh-btn projects__btn--danger" disabled={busy}
              title="Remove the event from every participant's Timeline" onClick={() => setConfirming(true)}>Delete Event</button>
            <button type="button" className={`refresh-btn${dirty ? " projects__btn--go" : ""}`} disabled={busy || !dirty} onClick={save}>
              {dirty ? "Save" : "Saved"}
            </button>
          </div>
        )}
      </Card>

      <Card title={`Participants (${e.participants.length})`} note="Each reads their own private note under the PC Description">
        {e.participants.length === 0
          ? <p className="economy__empty">Nobody takes part yet. Find characters below to add them.</p>
          : (
            <ul className="dmevents__people">
              {e.participants.map((p) => (
                <ParticipantRow key={p.uuid} eventId={e.id} person={p} limit={limits.text} busy={busy} act={act} onSheet={onSheet} />
              ))}
            </ul>
          )}
      </Card>

      <AddParticipants event={e} authToken={authToken} busy={busy} act={act} />
    </div>
  );
}

function EventsPage({ authToken, onSheet }: { authToken: string | null; onSheet?: (view: SheetView) => void }) {
  const [state, setState] = useState<State | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [filter, setFilter] = useState("");

  // A list or an event fetched before a change can arrive after the change's
  // answer, which is newer: each request is numbered, as the Projects page's
  // are, and only a later one replaces what is shown.
  const asked = useRef(0);
  const listShown = useRef(0);
  const detailShown = useRef(0);
  const showList = useCallback((seq: number, next: State) => {
    if (seq < listShown.current) return;
    listShown.current = seq;
    setState(next);
  }, []);
  const showDetail = useCallback((seq: number, next: Detail | null) => {
    if (seq < detailShown.current) return;
    detailShown.current = seq;
    setDetail(next);
  }, []);

  const load = useCallback(async () => {
    const seq = ++asked.current;
    try {
      const res = await fetch(`${API}/dm_events`, { cache: "no-store", headers: auth(authToken) });
      showList(seq, await readJson<State>(res));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [authToken, showList]);

  const loadDetail = useCallback(async (id: number) => {
    const seq = ++asked.current;
    try {
      const res = await fetch(`${API}/dm_events/${id}`, { cache: "no-store", headers: auth(authToken) });
      // Deleted by another DM meanwhile: the list will lose it too.
      if (res.status === 404) { showDetail(seq, null); load(); return; }
      showDetail(seq, (await readJson<{ event: Detail }>(res)).event);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [authToken, load, showDetail]);

  // The newest event until another is picked, and the newest again when the
  // one picked has gone.
  const current = state?.events.find((e) => e.id === selected) ?? state?.events[0] ?? null;
  const currentId = current?.id ?? null;
  const currentRef = useRef<number | null>(null);
  useEffect(() => { currentRef.current = currentId; }, [currentId]);

  useEffect(() => {
    load();
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      load();
      if (currentRef.current !== null) loadDetail(currentRef.current);
    }, POLL_MS);
    return () => clearInterval(t);
  }, [load, loadDetail]);

  useEffect(() => { if (currentId !== null) loadDetail(currentId); }, [currentId, loadDetail]);

  const act: Act = useCallback(async (method, path, body) => {
    const seq = ++asked.current;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`${API}${path}`, {
        method,
        headers: { ...auth(authToken), ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      const result = await readJson<Change>(res);
      showList(seq, { events: result.events, limits: result.limits });
      showDetail(seq, result.event);
      setSelected(result.event?.id ?? null);
      setNotice({ text: result.message, error: false });
      return true;
    } catch (e) {
      setNotice({ text: (e as Error).message, error: true });
      // A refusal can mean the event has moved on: another DM removed that
      // participant meanwhile, say.
      load();
      if (currentRef.current !== null) loadDetail(currentRef.current);
      return false;
    } finally {
      setBusy(false);
    }
  }, [authToken, load, loadDetail, showDetail, showList]);

  const shownDetail = detail && detail.id === currentId ? detail : null;

  return (
    <div className="economy projects dmevents">
      <h2 className="sr-only">Events</h2>
      <div className="list-toolbar">
        <p className="projects__tally">The events DMs have run, and who took part in each.</p>
        <div className="projects__buttons">
          <button type="button" className="refresh-btn projects__btn--go" disabled={busy || !state}
            title="Start a new event dated today, as New Event in game does" onClick={() => act("POST", "/dm_events")}>
            New Event
          </button>
          <button className="refresh-btn refresh-btn--refresh" aria-label="Refresh"
            onClick={() => { load(); if (currentId !== null) loadDetail(currentId); }}>
            <IconRefresh /><span className="refresh-btn__label" aria-hidden="true"> Refresh</span>
          </button>
        </div>
      </div>

      {loading && <p role="status">Loading...</p>}
      {error && !state && <p role="alert" style={{ color: "#c0323a" }}>Error: {error}</p>}
      {error && state && (
        <p role="alert" className="projects__stale">The game is not answering ({error}). These are the events as they last stood.</p>
      )}

      {state && (
        <div className="projects__layout">
          <EventList events={state.events} current={currentId} filter={filter} onFilter={setFilter}
            onPick={(id) => { setSelected(id); setNotice(null); }} />

          <div className="projects__main">
            {notice && (
              <p role={notice.error ? "alert" : "status"} className={`projects__notice${notice.error ? " projects__notice--error" : ""}`}>
                {notice.text}
              </p>
            )}
            {current && !shownDetail && <p role="status">Loading {current.name}...</p>}
            {shownDetail && (
              <EventDetail key={shownDetail.id} state={state} event={shownDetail} busy={busy} act={act} authToken={authToken}
                onSheet={onSheet} say={(text) => setNotice({ text, error: true })} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default EventsPage;

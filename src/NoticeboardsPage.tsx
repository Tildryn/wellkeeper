import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { IconRefresh, IconSheet } from "./Icons";
import type { SheetView } from "./types";
import "./EconomyPage.css";
import "./ProjectsPage.css";
import "./NoticeboardsPage.css";

// The noticeboards in game, from wkserver's /noticeboards: every board built
// into an area or set down by a player, what is pinned to each and who pinned
// it, and putting a post up or taking one down, as a player at the board can.
// The game answers for them itself (pw_rpc_noteboard in the module), so a
// post put up here is on the board in game at once, and a player with that
// board open there sees its list redrawn.
//
// The page asks again every few seconds while in view, so a post put up or
// torn down in game turns up on its own. What is typed in New Post stays until
// it is posted, so an update never wipes it.

const API = import.meta.env.VITE_API_URL;
const auth = (token: string | null) => ({ Authorization: `Bearer ${token ?? ""}` });

const POLL_MS = 5000;

type Board = {
  key: string; name: string; area: string; player: boolean; standing: boolean; placer: string; posts: number; latest: number;
};
type Post = { id: number; title: string; body: string; created: number; by: { id: string; name: string; kind: "character" | "dm" | "" } };
type State = { boards: Board[]; limits: { title: number; body: number } };
type Posts = { key: string; posts: Post[] };
type Change = State & Posts & { message: string };

type Notice = { text: string; error: boolean } | null;
type Act = (method: "POST" | "DELETE", path: string, body?: object) => Promise<boolean>;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");

// "14 Dec 2026", as the Events page writes a day, and with the time, both in
// the DM's own time zone. The game sends Unix seconds.
const day = (seconds: number) => {
  const d = new Date(seconds * 1000);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};
const when = (seconds: number) => {
  const d = new Date(seconds * 1000);
  return `${day(seconds)}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const postCount = (n: number) => `${n} post${n === 1 ? "" : "s"}`;
const postsPath = (key: string) => `/noticeboards/${encodeURIComponent(key)}/posts`;

// A board's own name, or, for posts with no board standing, what has become
// of it: a player's board is packed back into its crate, which keeps its
// posts, and a built one has gone from its area.
const boardName = (b: Board) => (b.standing ? b.name : b.player ? "Packed Board" : "Missing Board");

// A built board's tag goes with it, since the town square has two boards of
// one name.
const boardWhere = (b: Board) => {
  if (b.standing) return b.player ? `Set down in ${b.area}${b.placer ? ` by ${b.placer}` : ""}.` : `Built into ${b.area} (${b.key}).`;
  return b.player
    ? "Packed back into its crate, which keeps its posts for when it is set down again."
    : "No longer in its area. Its posts are kept.";
};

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

function BoardList({ boards, current, filter, onFilter, onPick }: {
  boards: Board[]; current: string | null; filter: string; onFilter: (text: string) => void; onPick: (key: string) => void;
}) {
  const wanted = filter.trim().toLowerCase();
  const shown = wanted === "" ? boards : boards.filter((b) =>
    [boardName(b), b.area, b.placer, b.key].some((text) => text.toLowerCase().includes(wanted)));

  // Two boards of one name in one place, as the town square has: the key
  // each files its posts under tells them apart.
  const place = (b: Board) => `${boardName(b)}\n${b.area}`;
  const alike = new Map<string, number>();
  boards.forEach((b) => alike.set(place(b), (alike.get(place(b)) ?? 0) + 1));

  return (
    <aside className="projects__list" aria-label="Noticeboards">
      {boards.length > 0 && (
        <input className="search-input noticeboards__filter" type="search" aria-label="Filter noticeboards"
          placeholder="Filter by name or place" value={filter} onChange={(e) => onFilter(e.target.value)} />
      )}
      <p className="projects__tally">
        {wanted === "" ? <><b>{boards.length}</b> noticeboard{boards.length === 1 ? "" : "s"}, newest posts first</>
          : <><b>{shown.length}</b> of <b>{boards.length}</b> noticeboards</>}
      </p>
      {boards.length === 0 && <p className="economy__empty">There are no noticeboards in the game.</p>}
      <ul>
        {shown.map((b) => (
          <li key={b.key}>
            <button type="button" className="projects__row" aria-pressed={b.key === current}
              title={`Filed Under: ${b.key}${b.latest ? `\nNewest Post: ${when(b.latest)}` : ""}`}
              onClick={() => onPick(b.key)}>
              <span className="projects__row-name">
                {boardName(b)}
                {(alike.get(place(b)) ?? 0) > 1 && <span className="projects__muted"> ({b.key})</span>}
              </span>
              <span className="projects__row-summary">
                {b.standing ? `${b.area}, ` : ""}{postCount(b.posts)}{b.latest ? `, newest ${day(b.latest)}` : ""}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}

// Who put a post up. Players are never told; a DM is, so as to know whose
// post they are taking down.
function Poster({ post: p, onSheet }: { post: Post; onSheet?: (view: SheetView) => void }) {
  if (p.by.kind === "character") {
    return (
      <>
        <span>by <b className="noticeboards__poster">{p.by.name}</b></span>
        {onSheet && (
          <button type="button" className="refresh-btn" aria-label={`Character Sheet for ${p.by.name}`}
            title="See this character's sheet" onClick={() => onSheet({ pcid: p.by.id, name: p.by.name })}>
            <IconSheet /> Sheet
          </button>
        )}
      </>
    );
  }
  if (p.by.kind === "dm") return <span>by <b className="noticeboards__poster">{p.by.name}</b>, from Wellkeeper</span>;

  // A DM's post typed in game, among others: the creature that posted it is
  // not a character the game keeps a name for.
  return <span title={p.by.id || undefined}>by someone the game has no name for</span>;
}

function PostItem({ boardKey, post: p, busy, act, onSheet }: {
  boardKey: string; post: Post; busy: boolean; act: Act; onSheet?: (view: SheetView) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const title = p.title || "Untitled";

  const remove = async () => {
    if (!await act("DELETE", `${postsPath(boardKey)}/${p.id}`)) setConfirming(false);
  };

  return (
    <li className="noticeboards__post">
      <div className="noticeboards__post-head">
        <h5 className={`noticeboards__post-title${p.title ? "" : " noticeboards__post-title--none"}`}>{title}</h5>
        {!confirming && (
          <div className="projects__buttons">
            <button type="button" className="refresh-btn projects__btn--danger" disabled={busy} aria-label={`Remove ${title}`}
              title="Take this post down from the board in game" onClick={() => setConfirming(true)}>Remove</button>
          </div>
        )}
      </div>
      <p className="noticeboards__byline">
        <span>Posted {when(p.created)}</span>
        <Poster post={p} onSheet={onSheet} />
      </p>
      <p className={`noticeboards__body${p.body ? "" : " noticeboards__body--none"}`}>{p.body || "No text."}</p>
      {confirming && (
        <div className="projects__confirm" role="group" aria-label="Confirm">
          <p>Remove {title}? It comes down from the board in game.</p>
          <div className="projects__actions projects__actions--left">
            <button type="button" className="refresh-btn projects__btn--danger" disabled={busy} onClick={remove}>Remove Post</button>
            <button type="button" className="refresh-btn" onClick={() => setConfirming(false)}>Back</button>
          </div>
        </div>
      )}
    </li>
  );
}

// A post to put up, as a player types one into the board. What is typed
// stays until it goes up.
function NewPost({ board: b, limits, busy, act }: { board: Board; limits: State["limits"]; busy: boolean; act: Act }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");

  const post = async () => {
    if (await act("POST", postsPath(b.key), { title, body })) { setTitle(""); setBody(""); }
  };

  return (
    <Card title="New Post">
      <label className="projects__field">
        <span>Title</span>
        <input value={title} maxLength={limits.title} placeholder="What players see in the board's list"
          onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="projects__field">
        <span>Text</span>
        <textarea value={body} maxLength={limits.body} rows={6} placeholder="What players read when they open it"
          onChange={(e) => setBody(e.target.value)} />
      </label>
      <p className="projects__hint">Players are not told who posted it. The game's log names you.</p>
      <div className="projects__actions">
        <button type="button" className="refresh-btn projects__btn--go" disabled={busy || title.trim() === ""} onClick={post}>Post</button>
      </div>
    </Card>
  );
}

function BoardDetail({ state, board: b, posts, busy, act, onSheet }: {
  state: State; board: Board; posts: Post[]; busy: boolean; act: Act; onSheet?: (view: SheetView) => void;
}) {
  return (
    <div className="projects__detail">
      <div className="projects__head">
        <div>
          <h3>{boardName(b)}</h3>
          <p className="projects__muted">{boardWhere(b)}</p>
        </div>
        <span className="projects__state">{postCount(posts.length)}</span>
      </div>

      {b.standing
        ? <NewPost board={b} limits={state.limits} busy={busy} act={act} />
        : <p className="projects__hint">Nothing can be posted on it until it stands somewhere again.</p>}

      <Card title={`Posts (${posts.length})`} note="Newest first, as the board lists them in game">
        {posts.length === 0
          ? <p className="economy__empty">Nothing is pinned to this board.</p>
          : (
            <ul className="noticeboards__posts">
              {posts.map((p) => <PostItem key={p.id} boardKey={b.key} post={p} busy={busy} act={act} onSheet={onSheet} />)}
            </ul>
          )}
      </Card>
    </div>
  );
}

function NoticeboardsPage({ authToken, onSheet }: { authToken: string | null; onSheet?: (view: SheetView) => void }) {
  const [state, setState] = useState<State | null>(null);
  const [posts, setPosts] = useState<Posts | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [filter, setFilter] = useState("");

  // A list or posts fetched before a change can arrive after the change's
  // answer, which is newer: each request is numbered, as the Events page's
  // are, and only a later one replaces what is shown.
  const asked = useRef(0);
  const listShown = useRef(0);
  const postsShown = useRef(0);
  const showList = useCallback((seq: number, next: State) => {
    if (seq < listShown.current) return;
    listShown.current = seq;
    setState(next);
  }, []);
  const showPosts = useCallback((seq: number, next: Posts) => {
    if (seq < postsShown.current) return;
    postsShown.current = seq;
    setPosts(next);
  }, []);

  const load = useCallback(async () => {
    const seq = ++asked.current;
    try {
      const res = await fetch(`${API}/noticeboards`, { cache: "no-store", headers: auth(authToken) });
      showList(seq, await readJson<State>(res));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [authToken, showList]);

  const loadPosts = useCallback(async (key: string) => {
    const seq = ++asked.current;
    try {
      const res = await fetch(`${API}${postsPath(key)}`, { cache: "no-store", headers: auth(authToken) });
      showPosts(seq, await readJson<Posts>(res));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [authToken, showPosts]);

  // The board with the newest post until another is picked, and that one
  // again when the one picked has gone (its last post taken down after it
  // was packed away).
  const current = state?.boards.find((b) => b.key === selected) ?? state?.boards[0] ?? null;
  const currentKey = current?.key ?? null;
  const currentRef = useRef<string | null>(null);
  useEffect(() => { currentRef.current = currentKey; }, [currentKey]);

  useEffect(() => {
    load();
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      load();
      if (currentRef.current !== null) loadPosts(currentRef.current);
    }, POLL_MS);
    return () => clearInterval(t);
  }, [load, loadPosts]);

  useEffect(() => { if (currentKey !== null) loadPosts(currentKey); }, [currentKey, loadPosts]);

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
      showList(seq, { boards: result.boards, limits: result.limits });
      showPosts(seq, { key: result.key, posts: result.posts });
      setSelected(result.key);
      setNotice({ text: result.message, error: false });
      return true;
    } catch (e) {
      setNotice({ text: (e as Error).message, error: true });
      // A refusal can mean the board has moved on: the post was torn down in
      // game meanwhile, or the board packed away.
      load();
      if (currentRef.current !== null) loadPosts(currentRef.current);
      return false;
    } finally {
      setBusy(false);
    }
  }, [authToken, load, loadPosts, showList, showPosts]);

  const shownPosts = posts && posts.key === currentKey ? posts.posts : null;

  return (
    <div className="economy projects noticeboards">
      <h2 className="sr-only">Noticeboards</h2>
      <div className="list-toolbar">
        <p className="projects__tally">The noticeboards in game, and what is pinned to each.</p>
        <div className="projects__buttons">
          <button className="refresh-btn refresh-btn--refresh" aria-label="Refresh"
            onClick={() => { load(); if (currentKey !== null) loadPosts(currentKey); }}>
            <IconRefresh /><span className="refresh-btn__label" aria-hidden="true"> Refresh</span>
          </button>
        </div>
      </div>

      {loading && <p role="status">Loading...</p>}
      {error && !state && <p role="alert" style={{ color: "#c0323a" }}>Error: {error}</p>}
      {error && state && (
        <p role="alert" className="projects__stale">The game is not answering ({error}). These are the boards as they last stood.</p>
      )}

      {state && (
        <div className="projects__layout">
          <BoardList boards={state.boards} current={currentKey} filter={filter} onFilter={setFilter}
            onPick={(key) => { setSelected(key); setNotice(null); }} />

          <div className="projects__main">
            {notice && (
              <p role={notice.error ? "alert" : "status"} className={`projects__notice${notice.error ? " projects__notice--error" : ""}`}>
                {notice.text}
              </p>
            )}
            {current && !shownPosts && <p role="status">Loading {boardName(current)}...</p>}
            {current && shownPosts && (
              <BoardDetail key={current.key} state={state} board={current} posts={shownPosts} busy={busy} act={act} onSheet={onSheet} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default NoticeboardsPage;

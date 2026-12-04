import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { IconRefresh } from "./Icons";
import "./EconomyPage.css";
import "./ProjectsPage.css";

// The town's Projects: every one in hand, and what the DMs' Projects window in
// game (/projects) does to them, from wkserver's /projects. The game keeps
// the Projects and answers for them itself (pw_rpc_projects in the module),
// so the lines under a Project (how far its materials let the work go, how
// long a kind of place has left, why it stands idle) are the game's own
// words, as the in-game window shows them.
//
// Every change is the in-game window's own call, made at once, and answers
// with the Projects as they then stand and what the window would have said in
// chat, shown above the Project. The page asks again every few seconds while
// it is in view, so another DM's change, or the hourly work in game, turns up
// on its own. A field holds what this DM typed until it is saved or set, as
// the in-game window's do, so an update never wipes it.

const API = import.meta.env.VITE_API_URL;
const auth = (token: string | null) => ({ Authorization: `Bearer ${token ?? ""}` });

const POLL_MS = 5000;

type Kind = {
  place: string; slots: number; hours: number; done: number; fraction: number; eta: string; tip: string;
  workers: number[]; detail: string[];
};
type Material = { need: number; delivered: number; used: number; dm: number; given: number[]; withdrawable: number[] };
type Project = {
  id: number; name: string; named: string; desc: string; training: boolean; status: number; by: string; created: number;
  summary: string; supply: string; pace: string; progress: number; owners: boolean[]; kinds: Kind[]; materials: Material[];
};
type Ended = {
  id: number; name: string; training: boolean; outcome: string; ended: number; endedby: string; by: string;
  created: number; trained: number;
};
type State = {
  projects: Project[];
  done: Ended[];
  free: number[][];
  owners: { name: string; short: string }[];
  kinds: { name: string; singular: string }[];
  materials: string[];
  statuses: string[];
  limits: { slots: number; hours: number; need: number; name: number; desc: number };
};
type Change = State & { message: string; id?: number };

type Notice = { text: string; error: boolean } | null;
type Act = (op: string, params?: Record<string, unknown>) => Promise<boolean>;

const fmt = (n: number) => n.toLocaleString("en-US");
// As the game's FoodPercent rounds.
const pct = (f: number) => `${Math.floor(f * 100 + 0.5)}%`;
const day = (unix: number) =>
  new Date(unix * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

// The reply's JSON, or an Error carrying the reason the server gave: the
// game's own refusals come back in `error` and are written to be shown as
// they are.
async function readJson<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(typeof body?.error === "string" ? body.error : `Server error (${res.status}).`);
  return body as T;
}

// "Council 40, Millers 12, DMs 5", or "nobody", as the in-game window's
// GetFoodProjectBreakdown puts it.
function breakdown(state: State, counts: number[], dm = 0): string {
  const parts = counts.flatMap((n, owner) => (n > 0 ? [`${state.owners[owner].short} ${fmt(n)}`] : []));
  if (dm > 0) parts.push(`DMs ${fmt(dm)}`);
  return parts.length ? parts.join(", ") : "nobody";
}

// Who it is for: "Council, Millers", or "nobody yet".
const ownersText = (state: State, p: Project) =>
  p.owners.flatMap((on, owner) => (on ? [state.owners[owner].short] : [])).join(", ") || "nobody yet";

// "and" between the last two: "Tradespeople (3) and Skilled Workers (0)".
const andList = (items: string[]) =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

function Bar({ fraction, used }: { fraction: number; used?: number }) {
  const width = (f: number) => `${Math.max(0, Math.min(1, f)) * 100}%`;
  return (
    <span className="projects__bar" aria-hidden="true">
      <span className="projects__bar-fill" style={{ width: width(fraction) }} />
      {used !== undefined && used > 0 && <span className="projects__bar-used" style={{ width: width(used) }} />}
    </span>
  );
}

// A choice that stays made, as the in-game window's washed rows: one of
// several (Status, whose part By Faction shows), or each on or off (For).
function Choices({ label, items, on, onPick, disabled }: {
  label: string; items: string[]; on: (i: number) => boolean; onPick: (i: number) => void; disabled?: boolean;
}) {
  return (
    <div className="bans-filter projects__choices" role="group" aria-label={label}>
      {items.map((item, i) => (
        <button key={item} type="button" aria-pressed={on(i)} disabled={disabled}
          className={`bans-filter__btn${on(i) ? " bans-filter__btn--active" : ""}`}
          onClick={() => onPick(i)}>{item}</button>
      ))}
    </div>
  );
}

function NumberField({ label, value, max, placeholder, onChange, width = "90px" }: {
  label: string; value: string; max: number; placeholder: string; onChange: (v: string) => void; width?: string;
}) {
  return (
    <input className="projects__number" type="number" inputMode="numeric" min={0} max={max} step={1}
      aria-label={label} placeholder={placeholder} value={value} style={{ width }}
      onChange={(e) => onChange(e.target.value)} />
  );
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

// A field's typed value forgotten, once what was typed has been used.
const without = <T,>(fields: Record<number, T>, key: number): Record<number, T> => {
  const rest = { ...fields };
  delete rest[key];
  return rest;
};

// A whole number typed in a field: "" is 0, as in game; anything else that
// is not one is null.
const whole = (s: string): number | null => {
  if (s.trim() === "") return 0;
  const n = Number(s);
  return Number.isInteger(n) && n >= 0 ? n : null;
};

function ProjectDetail({ state, project: p, busy, act, say }: {
  state: State; project: Project; busy: boolean; act: Act; say: (text: string) => void;
}) {
  const { limits } = state;

  // Each field shows the Project's own value until something is typed in it.
  const [name, setName] = useState<string | null>(null);
  const [desc, setDesc] = useState<string | null>(null);
  const [kindFields, setKindFields] = useState<Record<number, { slots?: string; hours?: string }>>({});
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  const [who, setWho] = useState(0);
  const [factionMaterials, setFactionMaterials] = useState<Record<number, string>>({});
  const [factionKinds, setFactionKinds] = useState<Record<number, string>>({});
  const [refund, setRefund] = useState("100");
  const [confirming, setConfirming] = useState<"cancel" | "complete" | null>(null);

  const nameShown = name ?? p.named;
  const descShown = desc ?? p.desc;
  const dirty = nameShown !== p.named || descShown !== p.desc;

  const saveText = async () => {
    if (await act("text", { name: nameShown, desc: descShown })) { setName(null); setDesc(null); }
  };

  const setKind = async (k: number) => {
    const shown = (field: "slots" | "hours") => kindFields[k]?.[field] ?? (p.kinds[k][field] ? String(p.kinds[k][field]) : "");
    const slots = whole(shown("slots"));
    const hours = whole(shown("hours"));
    if (slots === null || hours === null) { say("Places and hours must be whole numbers."); return; }
    if (await act("kind", { kind: k, slots, hours })) setKindFields((f) => without(f, k));
  };

  // Set Need, Add, and Remove share the one field, as in game, and clear it.
  const material = async (m: number, op: "need" | "add" | "take") => {
    const typed = (amounts[m] ?? "").trim();
    const n = whole(typed);
    if (typed === "" || n === null || (n === 0 && op !== "need")) { say("Enter how many first."); return; }
    const done = op === "need" ? await act("need", { material: m, need: n })
      : await act("adjust", { material: m, change: op === "add" ? n : -n });
    if (done) setAmounts((a) => without(a, m));
  };

  // By Faction's buttons, which clear their field only when something moved.
  const faction = async (op: "return" | "remove" | "home" | "put", index: number) => {
    const fields = op === "return" || op === "remove" ? factionMaterials : factionKinds;
    const n = whole(fields[index] ?? "");
    if (!n) { say("Enter how many first."); return; }
    const params = op === "return" || op === "remove"
      ? { owner: who, material: index, amount: n } : { owner: who, kind: index, count: n };
    if (await act(op, params)) {
      if (op === "return" || op === "remove") setFactionMaterials((f) => without(f, index));
      else setFactionKinds((f) => without(f, index));
    }
  };

  const end = async () => {
    if (confirming === "cancel") {
      const percent = whole(refund);
      if (refund.trim() === "" || percent === null || percent > 100) {
        say("Enter a Give Back percentage, 0 to 100, first.");
        return;
      }
      await act("cancel", { percent });
    } else {
      await act("complete");
    }
    setConfirming(null);
  };

  const stillOpen = (k: Kind) => k.hours > 0;

  return (
    <div className="projects__detail">
      <div className="projects__head">
        <div>
          <h3>{p.name}</h3>
          <p className="projects__muted">
            {p.training ? "Training Project. " : ""}Started by {p.by || "the game"}
            {p.created ? ` on ${day(p.created)}` : ""}. For {ownersText(state, p)}.
          </p>
        </div>
        <span className="projects__state">{p.summary}</span>
      </div>
      <Bar fraction={p.progress} />
      <p className="projects__lines"><span>{p.supply}</span><span>{p.pace}</span></p>

      <Card title="Details">
        <label className="projects__field">
          <span>Name</span>
          <input value={nameShown} maxLength={limits.name} placeholder="The Project's name"
            onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="projects__field">
          <span>Description</span>
          <textarea value={descShown} maxLength={limits.desc} rows={4} placeholder="What it is, as the factions will read it"
            onChange={(e) => setDesc(e.target.value)} />
        </label>
        <div className="projects__actions">
          <button type="button" className={`refresh-btn${dirty ? " projects__btn--go" : ""}`} disabled={busy || !dirty}
            onClick={saveText}>{dirty ? "Save Name and Text" : "Name and Text Saved"}</button>
        </div>
        <div className="projects__pair">
          <div>
            <span className="projects__label">Status</span>
            <Choices label="Status" items={state.statuses} disabled={busy} on={(i) => p.status === i}
              onPick={(i) => { if (i !== p.status) act("status", { status: i }); }} />
          </div>
          <div>
            <span className="projects__label" title="Who can see and work on it. Removing one sends its workers home; its materials stay.">
              For
            </span>
            <Choices label="For" items={state.owners.map((o) => o.short)} disabled={busy} on={(i) => p.owners[i]}
              onPick={(i) => act("owner", { owner: i, assigned: !p.owners[i] })} />
          </div>
        </div>
        <p className="projects__hint">
          A Draft is seen by DMs alone. Opening it puts it in the Work Orders of the factions it is for. Removing a
          faction sends its workers home; its materials stay.
        </p>
      </Card>

      <Card title="Workers" note="Places and hours are set together. Lowering the places sends extra workers home.">
        <div className="economy__table-wrap">
          <table>
            <thead>
              <tr><th scope="col">Places For</th><th scope="col">Places</th><th scope="col">Hours</th><th scope="col"><span className="sr-only">Set</span></th>
                <th scope="col" className="economy__cell-left">Progress</th><th scope="col" className="economy__cell-left">On It</th></tr>
            </thead>
            <tbody>
              {p.kinds.map((k, i) => {
                const on = k.workers.reduce((a, b) => a + b, 0);
                return (
                  <tr key={i}>
                    <th scope="row">{k.place}</th>
                    <td>
                      <NumberField label={`Places for ${k.place}`} placeholder="places" max={limits.slots}
                        value={kindFields[i]?.slots ?? (k.slots ? String(k.slots) : "")}
                        onChange={(v) => setKindFields((f) => ({ ...f, [i]: { ...f[i], slots: v } }))} />
                    </td>
                    <td>
                      <NumberField label={`Hours for ${k.place}`} placeholder="hours" max={limits.hours} width="100px"
                        value={kindFields[i]?.hours ?? (k.hours ? String(k.hours) : "")}
                        onChange={(v) => setKindFields((f) => ({ ...f, [i]: { ...f[i], hours: v } }))} />
                    </td>
                    <td>
                      <button type="button" className="refresh-btn" disabled={busy} aria-label={`Set ${k.place}`}
                        title="Sets both. Lowering the places sends extra workers home." onClick={() => setKind(i)}>Set</button>
                    </td>
                    <td className="economy__cell-left projects__progress" title={k.tip}>
                      {!stillOpen(k) || k.eta === "Done" ? k.eta : `${pct(k.fraction)}, ${k.eta}`}
                      {stillOpen(k) && <Bar fraction={k.fraction} />}
                    </td>
                    <td className="economy__cell-left projects__wrap">
                      {k.slots > 0 ? `${fmt(on)} of ${fmt(k.slots)}, from ${breakdown(state, k.workers)}.` : ""}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Materials" note="Set Need, Add, and Remove all take the amount typed.">
        <div className="economy__table-wrap">
          <table>
            <thead>
              <tr><th scope="col">Material</th><th scope="col" className="economy__cell-left">Delivered</th><th scope="col">Amount</th>
                <th scope="col"><span className="sr-only">Changes</span></th></tr>
            </thead>
            <tbody>
              {p.materials.map((m, i) => {
                const label = state.materials[i];
                return (
                  <tr key={i}>
                    <th scope="row">{label}</th>
                    <td className="economy__cell-left projects__wrap">
                      {m.need > 0 ? `${fmt(m.delivered)} of ${fmt(m.need)}` : "Not needed"}
                      {m.need > 0 && <Bar fraction={m.delivered / m.need} used={m.used / m.need} />}
                      {m.delivered > 0 && (
                        <span className="economy__cell-note projects__block">
                          From {breakdown(state, m.given, m.dm)}.{m.used > 0 ? ` ${fmt(m.used)} used so far.` : ""}
                        </span>
                      )}
                    </td>
                    <td>
                      <NumberField label={`Amount of ${label}`} placeholder="amount" max={limits.need}
                        value={amounts[i] ?? ""} onChange={(v) => setAmounts((a) => ({ ...a, [i]: v }))} />
                    </td>
                    <td className="projects__buttons">
                      <button type="button" className="refresh-btn" disabled={busy} aria-label={`Set ${label} Needed`}
                        title="Set how many it needs. Below what is in, the excess goes back to the givers."
                        onClick={() => material(i, "need")}>Set Need</button>
                      <button type="button" className="refresh-btn" disabled={busy} aria-label={`Add ${label}`}
                        title="Add this many from nowhere, up to what it needs." onClick={() => material(i, "add")}>Add</button>
                      <button type="button" className="refresh-btn" disabled={busy} aria-label={`Remove ${label}`}
                        title="Remove this many: DM-added first, then from each faction in proportion."
                        onClick={() => material(i, "take")}>Remove</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="By Faction" note={p.owners[who] ? "Assigned" : "Not assigned, so they cannot see it"}>
        <Choices label="Faction" items={state.owners.map((o) => o.short)} on={(i) => i === who} onPick={setWho} />
        <div className="economy__table-wrap">
          <table>
            <thead>
              <tr><th scope="col">Material</th><th scope="col">Given</th><th scope="col">Amount</th>
                <th scope="col"><span className="sr-only">Changes</span></th></tr>
            </thead>
            <tbody>
              {p.materials.map((m, i) => {
                const label = state.materials[i];
                const gave = m.given[who];
                return (
                  <tr key={i}>
                    <th scope="row">{label}</th>
                    <td title={gave > 0 ? `${fmt(m.withdrawable[who])} of the ${fmt(gave)} they gave has not been used yet.`
                      : "They have given none."}>{fmt(gave)}</td>
                    <td>
                      <NumberField label={`${label} to move for ${state.owners[who].name}`} placeholder="amount" max={limits.need}
                        value={factionMaterials[i] ?? ""} onChange={(v) => setFactionMaterials((f) => ({ ...f, [i]: v }))} />
                    </td>
                    <td className="projects__buttons">
                      <button type="button" className="refresh-btn" disabled={busy} aria-label={`Return ${label}`}
                        title="Send this many of their materials back to their stores." onClick={() => faction("return", i)}>Return</button>
                      <button type="button" className="refresh-btn" disabled={busy} aria-label={`Delete ${label}`}
                        title="Delete this many of their materials. Nothing goes back." onClick={() => faction("remove", i)}>Delete</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="economy__table-wrap">
          <table>
            <thead>
              <tr><th scope="col">Places For</th><th scope="col">On It</th><th scope="col">Count</th>
                <th scope="col"><span className="sr-only">Changes</span></th></tr>
            </thead>
            <tbody>
              {p.kinds.map((k, i) => {
                const free = state.free[who] ?? [];
                const higher = state.kinds.slice(i + 1).map((kind, j) => `${kind.name} (${fmt(free[i + 1 + j] ?? 0)})`);
                return (
                  <tr key={i}>
                    <th scope="row">{k.place}</th>
                    <td title={`On it: ${k.detail[who]}.${higher.length ? ` Assign then uses Free ${andList(higher)}.` : ""}`}>
                      {fmt(k.workers[who])} <span className="projects__muted">[Free: {fmt(free[i] ?? 0)}]</span>
                    </td>
                    <td>
                      <NumberField label={`${k.place} to move for ${state.owners[who].name}`} placeholder="count" max={limits.slots}
                        value={factionKinds[i] ?? ""} onChange={(v) => setFactionKinds((f) => ({ ...f, [i]: v }))} />
                    </td>
                    <td className="projects__buttons">
                      <button type="button" className="refresh-btn" disabled={busy} aria-label={`Assign ${k.place}`}
                        title="Assign this many of their idle people: this kind first, then more skilled."
                        onClick={() => faction("put", i)}>Assign</button>
                      <button type="button" className="refresh-btn" disabled={busy} aria-label={`Send Home ${k.place}`}
                        title="Send this many of their workers back to Free labour, most skilled first."
                        onClick={() => faction("home", i)}>Send Home</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Ending It">
        {confirming === null ? (
          <div className="projects__actions projects__actions--left">
            <label className="projects__inline">
              <span>Give Back</span>
              <NumberField label="Give Back percentage" placeholder="percent" max={100} value={refund} onChange={setRefund} width="84px" />
              <span aria-hidden="true">%</span>
            </label>
            <button type="button" className="refresh-btn projects__btn--danger" disabled={busy}
              title="Cancel it. Each faction gets that percentage of its materials back, if its stores have room."
              onClick={() => setConfirming("cancel")}>Cancel Project</button>
            <button type="button" className="refresh-btn" disabled={busy}
              title="Finish it now as if the work were done. Trainees are promoted." onClick={() => setConfirming("complete")}>
              Complete Now
            </button>
          </div>
        ) : (
          <div className="projects__confirm" role="group" aria-label="Confirm">
            <p>
              {confirming === "cancel"
                ? `Cancel ${p.name}, giving each faction back ${refund.trim() || "0"}% of what it gave? Its people go home.`
                : `Complete ${p.name} now, as if its work were done?${p.training ? " Its trainees are promoted." : ""}`}
            </p>
            <div className="projects__actions projects__actions--left">
              <button type="button" className={`refresh-btn ${confirming === "cancel" ? "projects__btn--danger" : "projects__btn--go"}`}
                disabled={busy} onClick={end}>{confirming === "cancel" ? "Cancel Project" : "Complete Now"}</button>
              <button type="button" className="refresh-btn" onClick={() => setConfirming(null)}>Back</button>
            </div>
          </div>
        )}
        <p className="projects__hint">Give Back is the percentage of materials returned on cancelling.</p>
      </Card>
    </div>
  );
}

function ProjectsPage({ authToken }: { authToken: string | null }) {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  // A list fetched before a change can arrive after the change's answer, which
  // is newer: each request is numbered, and only a later one replaces it.
  const asked = useRef(0);
  const shown = useRef(0);
  const show = useCallback((seq: number, next: State) => {
    if (seq < shown.current) return;
    shown.current = seq;
    setState(next);
  }, []);

  const load = useCallback(async () => {
    const seq = ++asked.current;
    try {
      const res = await fetch(`${API}/projects`, { cache: "no-store", headers: auth(authToken) });
      show(seq, await readJson<State>(res));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [authToken, show]);

  useEffect(() => {
    load();
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  const change = useCallback(async (path: string, body: Record<string, unknown> = {}): Promise<boolean> => {
    const seq = ++asked.current;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`${API}${path}`, {
        method: "POST",
        headers: { ...auth(authToken), "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await readJson<Change>(res);
      show(seq, result);
      if (result.id) setSelected(result.id);
      setNotice({ text: result.message, error: false });
      return true;
    } catch (e) {
      setNotice({ text: (e as Error).message, error: true });
      // A refusal can mean the Projects have moved on: finished meanwhile, say.
      load();
      return false;
    } finally {
      setBusy(false);
    }
  }, [authToken, load, show]);

  const projects = state?.projects ?? [];
  const current = projects.find((p) => p.id === selected) ?? projects[0] ?? null;
  const ended = state ? [...state.done].reverse() : [];

  return (
    <div className="economy projects">
      <h2 className="sr-only">Projects</h2>
      <div className="list-toolbar">
        <button type="button" className="refresh-btn projects__btn--go" disabled={busy || !state}
          title="Creates a draft. Only DMs see it until it is assigned and opened." onClick={() => change("/projects")}>
          New Project
        </button>
        <button className="refresh-btn refresh-btn--refresh" aria-label="Refresh" onClick={() => load()}>
          <IconRefresh /><span className="refresh-btn__label" aria-hidden="true"> Refresh</span>
        </button>
      </div>

      {loading && <p role="status">Loading...</p>}
      {error && !state && <p role="alert" style={{ color: "#c0323a" }}>Error: {error}</p>}
      {error && state && (
        <p role="alert" className="projects__stale">The game is not answering ({error}). These are the Projects as they last stood.</p>
      )}

      {state && (
        <div className="projects__layout">
          <aside className="projects__list" aria-label="Projects">
            <p className="projects__tally">
              <b>{fmt(projects.length)}</b> in hand, <b>{fmt(state.done.length)}</b> finished or called off
            </p>
            {projects.length === 0 && <p className="economy__empty">No Projects. Click New Project to start one.</p>}
            <ul>
              {projects.map((p) => (
                <li key={p.id}>
                  <button type="button" className="projects__row" aria-pressed={p.id === current?.id}
                    title={`${p.name}, for ${ownersText(state, p)}.`} onClick={() => { setSelected(p.id); setNotice(null); }}>
                    <span className="projects__row-name">{p.name}</span>
                    <span className="projects__row-summary">{p.summary}</span>
                    <Bar fraction={p.progress} />
                  </button>
                </li>
              ))}
            </ul>
            {ended.length > 0 && (
              <details className="economy__details projects__ended">
                <summary>Finished and Called Off</summary>
                <ul>
                  {ended.map((e) => (
                    <li key={`${e.id}-${e.ended}`}>
                      <b>{e.name}</b>
                      <span className="projects__muted">
                        {" "}{e.outcome === "completed" ? "Completed" : "Cancelled"} {day(e.ended)}
                        {e.endedby ? ` by ${e.endedby}` : ""}{e.training && e.trained ? `, ${fmt(e.trained)} trained` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </aside>

          <div className="projects__main">
            {notice && (
              <p role={notice.error ? "alert" : "status"} className={`projects__notice${notice.error ? " projects__notice--error" : ""}`}>
                {notice.text}
              </p>
            )}
            {current && (
              <ProjectDetail key={current.id} state={state} project={current} busy={busy}
                act={(op, params) => change(`/projects/${current.id}/${op}`, params)}
                say={(text) => setNotice({ text, error: true })} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default ProjectsPage;

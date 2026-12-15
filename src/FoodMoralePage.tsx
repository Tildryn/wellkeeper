import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { IconRefresh } from "./Icons";
import "./EconomyPage.css";
import "./ProjectsPage.css";
import "./FoodMoralePage.css";

// The DMs' timed bonuses and maluses on food production and Morale: those in
// effect, and adding, changing, and removing them, from wkserver's
// /food/modifiers. The same modifiers, and the same form, as the Food Control
// window in game (/foodcontrol). The game keeps them and answers for them
// itself (pw_rpc_foodmods in the module), so how one reads, what it does now,
// and why one is refused are the game's own words, and the preview asks it.
//
// The page asks again every few seconds while it is in view, so one set in
// game, or the hourly drift of Morale, turns up on its own. The form is left
// alone by that, as the in-game window's is.

const API = import.meta.env.VITE_API_URL;
const auth = (token: string | null) => ({ Authorization: `Bearer ${token ?? ""}` });

const POLL_MS = 5000;
const PREVIEW_MS = 300;

type Fields = { target: string; amount: string; shape: number; duration: string; fadeover: string; reason: string };
type Modifier = Fields & {
  id: number; morale: boolean; now: number; line: string; full: string; by: string; set: number; editedby: string; edited: number;
};
type Group = { name: string; feeder: number; people: number; morale: number; target: number; food: number; events: number };
type Target = { target: string; name: string; morale: boolean };
type State = {
  modifiers: Modifier[];
  targets: Target[];
  fishing: number;
  farming: number;
  groups: Group[];
  limits: { amount: number; duration: number; reason: number };
};
type Change = State & { message: string };
type Preview = { line?: string; problem?: string };

const SHAPES = ["Flat", "Fade", "Hold & Fade", "Rise"];
const HOLD = 2;
const SHAPE_HINTS = [
  "Full strength for the duration, or until removed if there is none.",
  "Full strength at once, trailing off to nothing over the duration.",
  "Full strength for the duration, then trailing off to nothing over the fade.",
  "Building from nothing to full strength over the duration, then holding until removed.",
];

const FEEDERS: [number, string][] = [[-1, "The Village, Fed by the Council"], [0, "The Dredgers' Workers"], [1, "The Millers' Workers"]];

const EMPTY: Fields = { target: "", amount: "", shape: 0, duration: "", fadeover: "", reason: "" };

// "-12" or "+5", and 0 without a sign.
const signed = (n: number) => { const r = Math.round(n); return r > 0 ? `+${r}` : `${r || 0}`; };

// How long ago a Unix time was, as the in-game window puts it: "2d 4h".
function ago(unix: number): string {
  const s = Math.max(0, Math.floor(Date.now() / 1000) - unix);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d${h > 0 ? ` ${h}h` : ""} ago`;
  if (h > 0) return `${h}h${m > 0 ? ` ${m}m` : ""} ago`;
  return m > 0 ? `${m}m ago` : "just now";
}

// The reply's JSON, or an Error carrying the reason the server gave.
async function readJson<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(typeof body?.error === "string" ? body.error : `Server error (${res.status}).`);
  return body as T;
}

function ModifierList({ modifiers, editing, busy, onEdit, onRemove }: {
  modifiers: Modifier[]; editing: number | null; busy: boolean; onEdit: (m: Modifier) => void; onRemove: (m: Modifier) => void;
}) {
  if (modifiers.length === 0) return <p className="economy__empty">No modifiers are in effect.</p>;

  return (
    <ul className="foodmods__list">
      {modifiers.map((m) => (
        <li key={m.id} className={`foodmods__item${m.id === editing ? " foodmods__item--editing" : ""}`}>
          <div title={m.full}>
            <span className={`foodmods__line ${m.amount.startsWith("-") ? "foodmods__line--malus" : "foodmods__line--bonus"}`}>{m.line}</span>
            <span className="foodmods__by">
              Set by {m.by || "the game"} {ago(m.set)}{m.editedby ? `, edited by ${m.editedby} ${ago(m.edited)}` : ""}.
            </span>
          </div>
          <div className="projects__buttons">
            <button type="button" className="refresh-btn" disabled={busy} aria-label={`Edit ${m.line}`} onClick={() => onEdit(m)}>Edit</button>
            <button type="button" className="refresh-btn projects__btn--danger" disabled={busy} aria-label={`Remove ${m.line}`}
              onClick={() => onRemove(m)}>Remove</button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function ModifierForm({ state, fields, editing, busy, authToken, onChange, onSubmit, onCancel }: {
  state: State; fields: Fields; editing: number | null; busy: boolean; authToken: string | null;
  onChange: (fields: Fields) => void; onSubmit: () => void; onCancel: () => void;
}) {
  const { limits, targets } = state;
  const set = (over: Partial<Fields>) => onChange({ ...fields, ...over });
  const morale = targets.find((t) => t.target === fields.target)?.morale ?? false;

  // The game's reading of the fields as they stand, asked for once the typing
  // pauses. One for fields since changed is not shown, so the button cannot
  // add something other than what the line says.
  const [preview, setPreview] = useState<{ fields: Fields; result: Preview } | null>(null);
  const ready = fields.target !== "" && fields.amount.trim() !== "";

  useEffect(() => {
    if (!ready) return;
    const abort = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`${API}/food/modifiers/preview`, {
          method: "POST", signal: abort.signal,
          headers: { ...auth(authToken), "Content-Type": "application/json" },
          body: JSON.stringify(fields),
        });
        setPreview({ fields, result: await readJson<Preview>(res) });
      } catch (e) {
        if (!abort.signal.aborted) setPreview({ fields, result: { problem: (e as Error).message } });
      }
    }, PREVIEW_MS);
    return () => { clearTimeout(t); abort.abort(); };
  }, [authToken, fields, ready]);

  const result = ready && preview?.fields === fields ? preview.result : null;
  const submit = (e: FormEvent) => { e.preventDefault(); if (result?.line && !busy) onSubmit(); };

  const options = (wanted: boolean) => targets.filter((t) => t.morale === wanted)
    .map((t) => <option key={t.target} value={t.target}>{t.name}</option>);

  return (
    <form className="economy__card projects__card" aria-label={editing ? `Edit Modifier ${editing}` : "New Modifier"} onSubmit={submit}>
      <div className="projects__card-head"><h4>{editing ? `Edit Modifier ${editing}` : "New Modifier"}</h4></div>

      <div className="foodmods__row">
        <label className="projects__field foodmods__target">
          <span>Acts On</span>
          <select value={fields.target} onChange={(e) => set({ target: e.target.value })}>
            <option value="" disabled>Choose…</option>
            <optgroup label="Food Production">{options(false)}</optgroup>
            <optgroup label="Morale">{options(true)}</optgroup>
          </select>
        </label>
        <label className="projects__field foodmods__amount">
          <span>{morale ? "Points" : "Percent"}</span>
          <input value={fields.amount} maxLength={limits.amount} placeholder={morale ? "-15" : "-50"} autoComplete="off"
            onChange={(e) => set({ amount: e.target.value })} />
        </label>
      </div>
      <p className="projects__hint">
        {morale
          ? "From -100 to +100, on where their Morale is going. Morale drifts there by the hour, quickly down and slowly up, and back again afterwards."
          : "A bonus (+25) or malus (-50), from -100 to +500."}
      </p>

      <div>
        <span className="projects__label">Shape</span>
        <div className="bans-filter projects__choices" role="group" aria-label="Shape">
          {SHAPES.map((name, i) => (
            <button key={name} type="button" aria-pressed={fields.shape === i} title={SHAPE_HINTS[i]}
              className={`bans-filter__btn${fields.shape === i ? " bans-filter__btn--active" : ""}`}
              onClick={() => set({ shape: i })}>{name}</button>
          ))}
        </div>
        <p className="projects__hint foodmods__shape-hint">{SHAPE_HINTS[fields.shape]}</p>
      </div>

      <div className="foodmods__row">
        <label className="projects__field">
          <span>Duration</span>
          <input value={fields.duration} maxLength={limits.duration} placeholder="2d, 36h" autoComplete="off"
            onChange={(e) => set({ duration: e.target.value })} />
        </label>
        {fields.shape === HOLD && (
          <label className="projects__field">
            <span>Then Fade Over</span>
            <input value={fields.fadeover} maxLength={limits.duration} placeholder="3d" autoComplete="off"
              onChange={(e) => set({ fadeover: e.target.value })} />
          </label>
        )}
      </div>
      <p className="projects__hint">Real time: 2d, 36h, 90m, or 1d12h. A bare number is hours.</p>

      <label className="projects__field">
        <span>Reason, Shown to the Office Holders</span>
        <input value={fields.reason} maxLength={limits.reason} placeholder="Storm damage to the nets" autoComplete="off"
          onChange={(e) => set({ reason: e.target.value })} />
      </label>

      <p className={`foodmods__preview${result?.problem ? " foodmods__preview--problem" : ""}`} aria-live="polite">
        {result?.line ?? result?.problem ?? (ready ? "…" : "Choose what it acts on and type an amount to see how it will read.")}
      </p>

      <div className="projects__actions">
        {editing !== null && <button type="button" className="refresh-btn" onClick={onCancel}>Cancel</button>}
        <button type="submit" className="refresh-btn projects__btn--go" disabled={busy || !result?.line}>
          {editing !== null ? "Save Changes" : "Add Modifier"}
        </button>
      </div>
      {editing !== null && (
        <p className="projects__hint">A new shape or duration starts again from now. Anything else leaves it where it has got to.</p>
      )}
    </form>
  );
}

function MoraleTable({ groups }: { groups: Group[] }) {
  return (
    <section className="economy__card projects__card">
      <div className="projects__card-head">
        <h4>Morale Now</h4>
        <span className="projects__muted">Out of 100. It moves toward its Target every hour.</span>
      </div>
      <div className="economy__table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Group</th><th scope="col">People</th><th scope="col">Morale</th><th scope="col">Target</th>
              <th scope="col" title="Where its food alone would take it.">Food Alone</th>
              <th scope="col" title="What the modifiers add to or take off the Target.">Modifiers</th>
            </tr>
          </thead>
          {FEEDERS.map(([feeder, name]) => (
            <tbody key={feeder}>
              <tr className="economy__row-head"><th scope="rowgroup" colSpan={6} className="economy__cell-left">{name}</th></tr>
              {groups.filter((g) => g.feeder === feeder).map((g) => (
                <tr key={g.name} className={g.people === 0 ? "foodmods__nobody" : undefined}>
                  <th scope="row">{g.name}</th>
                  <td>{g.people}</td>
                  <td>{Math.round(g.morale)}</td>
                  <td>{Math.round(g.target)}</td>
                  <td>{Math.round(g.food)}</td>
                  <td className={g.events < -0.05 ? "foodmods__line--malus" : g.events > 0.05 ? "foodmods__line--bonus" : undefined}>
                    {signed(g.events)}
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      <p className="projects__hint">
        The rest of the gap between Food Alone and Target is the Treasury's: the Hearth Tax, the Council's wages, and the
        Reeves' watch. A faction's own Morale heads for its workers' and the village's, so it follows these.
      </p>
    </section>
  );
}

function FoodMoralePage({ authToken }: { authToken: string | null }) {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [fields, setFields] = useState<Fields>(EMPTY);
  const [editing, setEditing] = useState<number | null>(null);

  // On a narrow screen the form is below the modifiers and the notice above
  // them, so each is brought into view when there is something to see in it.
  const form = useRef<HTMLDivElement>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (notice) noticeRef.current?.scrollIntoView?.({ block: "nearest" }); }, [notice]);

  // Numbered as the Projects page's requests are: a list asked for before a
  // change can arrive after the change's answer, which is newer.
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
      const res = await fetch(`${API}/food/modifiers`, { cache: "no-store", headers: auth(authToken) });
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

  const change = async (method: "POST" | "PATCH" | "DELETE", path: string, body?: Fields): Promise<boolean> => {
    const seq = ++asked.current;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`${API}/food/modifiers${path}`, {
        method,
        headers: { ...auth(authToken), ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      const result = await readJson<Change>(res);
      show(seq, result);
      setNotice({ text: result.message, error: false });
      return true;
    } catch (e) {
      setNotice({ text: (e as Error).message, error: true });
      // A refusal can mean it has run its course meanwhile.
      load();
      return false;
    } finally {
      setBusy(false);
    }
  };

  // What it acts on and its shape are kept after adding one, as in game: a DM
  // adding several tends to add several alike.
  const clearForm = () => {
    setEditing(null);
    setFields((f) => ({ ...EMPTY, target: f.target, shape: f.shape }));
  };

  const submit = async () => {
    const done = editing === null ? await change("POST", "", fields) : await change("PATCH", `/${editing}`, fields);
    if (done) clearForm();
  };

  const edit = ({ id, target, amount, shape, duration, fadeover, reason }: Modifier) => {
    setEditing(id);
    setFields({ target, amount, shape, duration, fadeover, reason });
    setNotice(null);
    form.current?.scrollIntoView?.({ block: "nearest" });
  };

  const remove = async (m: Modifier) => {
    if (await change("DELETE", `/${m.id}`) && m.id === editing) clearForm();
  };

  // One that has run out or been removed while being edited leaves nothing to
  // save over, so what was typed stays as a new one.
  const editingLive = state?.modifiers.some((m) => m.id === editing) ? editing : null;
  if (editing !== null && state && editingLive === null && !busy) setEditing(null);

  const food = state?.modifiers.filter((m) => !m.morale) ?? [];
  const morale = state?.modifiers.filter((m) => m.morale) ?? [];
  const list = { editing: editingLive, busy, onEdit: edit, onRemove: remove };

  return (
    <div className="economy projects">
      <h2 className="sr-only">Food &amp; Morale</h2>
      <div className="list-toolbar">
        <p className="projects__tally">Bonuses and penalties DMs have put on the town's food and Morale.</p>
        <button className="refresh-btn refresh-btn--refresh" aria-label="Refresh" onClick={() => load()}>
          <IconRefresh /><span className="refresh-btn__label" aria-hidden="true"> Refresh</span>
        </button>
      </div>

      {loading && <p role="status">Loading...</p>}
      {error && !state && <p role="alert" style={{ color: "#c0323a" }}>Error: {error}</p>}
      {error && state && (
        <p role="alert" className="projects__stale">The game is not answering ({error}). These are the modifiers as they last stood.</p>
      )}

      {state && (
        <div className="foodmods__layout">
          <div className="projects__main foodmods__lists">
            {notice && (
              <p ref={noticeRef} role={notice.error ? "alert" : "status"} className={`projects__notice${notice.error ? " projects__notice--error" : ""}`}>
                {notice.text}
              </p>
            )}
            <section className="economy__card projects__card">
              <div className="projects__card-head">
                <h4>Food Production</h4>
                <span className="projects__muted">Fishing ×{state.fishing.toFixed(2)}, farming ×{state.farming.toFixed(2)}</span>
              </div>
              <ModifierList modifiers={food} {...list} />
            </section>
            <section className="economy__card projects__card">
              <div className="projects__card-head"><h4>Morale</h4></div>
              <ModifierList modifiers={morale} {...list} />
            </section>
          </div>
          <div className="foodmods__form" ref={form}>
            <ModifierForm state={state} fields={fields} editing={editingLive} busy={busy} authToken={authToken}
              onChange={setFields} onSubmit={submit} onCancel={clearForm} />
          </div>
          <div className="foodmods__groups"><MoraleTable groups={state.groups} /></div>
        </div>
      )}
    </div>
  );
}

export default FoodMoralePage;

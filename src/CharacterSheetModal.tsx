import { useState, useRef, useEffect, type ReactNode } from "react";
import "./BanModal.css";
import "./CharacterTextModal.css";
import "./CharacterSheetModal.css";
import NwnText from "./NwnText";
import { hasWords, plainText } from "./nwnColour";
import CharacterFacts from "./CharacterFacts";
import { createdLine } from "./characterAge";
import type { CharacterSheet, SheetCombat, SheetSkill, SheetLevel, SheetValue, SheetView, DamageCell } from "./types";

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

// The in-game character sheet, read-only, as a DM sees it there: the sheet
// itself, the skills, and the feats, as its tabs, and the levels the
// character took, from the servervault. A character who is online is shown
// live, with every figure the game works out; one who is not is shown as
// last saved, which has no gear or effects in it, so there is nothing to show
// for combat or skill totals, and the window says so.

type Tab = "sheet" | "skills" | "feats" | "levels";
const TABS: { id: Tab, label: string }[] = [
  { id: "sheet", label: "Sheet" },
  { id: "skills", label: "Skills" },
  { id: "feats", label: "Feats" },
  { id: "levels", label: "Levels" },
];

const GENDERS: Record<number, string> = { 0: "Male", 1: "Female" };

const signed = (n: number) => (n < 0 ? `${n}` : `+${n}`);

const savedWhen = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

interface CharacterSheetModalProps {
  view: SheetView;
  authToken: string | null;
  onClose: () => void;
}

function CharacterSheetModal({ view, authToken, onClose }: CharacterSheetModalProps) {
  const [sheet, setSheet] = useState<CharacterSheet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("sheet");

  const dialogRef = useRef<HTMLDivElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    dialogRef.current?.querySelector<HTMLElement>(".ban-modal__cancel")?.focus();
    return () => prevFocusRef.current?.focus();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const url = `${import.meta.env.VITE_API_URL}/characters/${encodeURIComponent(view.pcid)}/sheet`;

    fetch(url, { cache: "no-store", headers: { Authorization: `Bearer ${authToken ?? ""}` } })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new Error(typeof body?.error === "string" ? body.error : `Server error (${res.status}).`);
        return body as CharacterSheet;
      })
      .then((data) => { if (!cancelled) setSheet(data); })
      .catch((err: Error) => { if (!cancelled) setError(err.message); });

    return () => { cancelled = true; };
  }, [view.pcid, authToken]);

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") { onClose(); return; }
    if (e.key !== "Tab") return;
    const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey) {
      if (document.activeElement === first) { e.preventDefault(); last.focus(); }
    } else {
      if (document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }

  // The tabs take the arrow keys between them, as a tab list does.
  function handleTabKey(e: React.KeyboardEvent) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const i = TABS.findIndex(t => t.id === tab);
    const next = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length].id;
    setTab(next);
    dialogRef.current?.querySelector<HTMLElement>(`#char-sheet-tab-${next}`)?.focus();
  }

  const name = sheet?.name || view.name || "Unknown";
  const identity = sheet && [
    sheet.subrace ? `${sheet.race} (${sheet.subrace})` : sheet.race,
    GENDERS[sheet.gender],
    sheet.deity,
  ].filter(Boolean).join(" · ");

  return (
    <div className="ban-modal__overlay" onClick={onClose}>
      <div
        className="ban-modal char-text-modal char-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="char-sheet-title"
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="char-text-modal__header">
          <div>
            <h2 className="ban-modal__title" id="char-sheet-title">Character Sheet</h2>
            <p className="ban-modal__target char-text-modal__name">{name}</p>
            {identity && <p className="char-sheet__identity">{identity}</p>}
            {sheet && (
              <CharacterFacts className="char-sheet__identity char-sheet__facts" created={sheet.created} createdText={createdLine} intrusions={sheet.intrusions} />
            )}
          </div>
          {sheet?.source === "live" && <span className="char-text-modal__badge">Online Now</span>}
          {sheet?.source === "saved" && (
            <span className="char-text-modal__badge char-sheet__badge--saved">
              {sheet.saved_at ? `Saved ${savedWhen(sheet.saved_at)}` : "As Saved"}
            </span>
          )}
        </div>

        {sheet && (
          <div className="char-sheet__tabs" role="tablist" aria-label="Character sheet pages" onKeyDown={handleTabKey}>
            {TABS.map(t => (
              <button
                key={t.id}
                id={`char-sheet-tab-${t.id}`}
                role="tab"
                className="char-sheet__tab"
                aria-selected={tab === t.id}
                aria-controls="char-sheet-panel"
                tabIndex={tab === t.id ? 0 : -1}
                onClick={() => setTab(t.id)}
              >
                {t.label}
                {t.id === "feats" && <span className="char-sheet__count">{sheet.feats.length}</span>}
              </button>
            ))}
          </div>
        )}

        <div
          className="char-text-modal__body"
          tabIndex={0}
          id="char-sheet-panel"
          role={sheet ? "tabpanel" : undefined}
          aria-labelledby={sheet ? `char-sheet-tab-${tab}` : undefined}
        >
          {!error && !sheet && <p role="status" className="char-text-modal__muted">Loading…</p>}
          {error && <p role="alert" className="char-text-modal__error">Error: {error}</p>}
          {sheet && <SavedNote sheet={sheet} />}
          {sheet && tab === "sheet" && <SheetPage sheet={sheet} />}
          {sheet && tab === "skills" && <SkillsPage sheet={sheet} />}
          {sheet && tab === "feats" && <FeatsPage sheet={sheet} />}
          {sheet && tab === "levels" && <LevelsPage levels={sheet.levels} vaultless={sheet.saved_at === null} />}
        </div>

        <div className="ban-modal__actions">
          <button className="ban-modal__cancel" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

// What a saved sheet leaves out, and why, on every page of one.
function SavedNote({ sheet }: { sheet: CharacterSheet }) {
  if (sheet.source !== "saved") return null;
  return (
    <div className="char-sheet__note" role="note">
      <p>
        {sheet.game_error
          ? "The game could not be asked about this character, so this is the sheet as last saved."
          : "This character is not online, so this is the sheet as last saved."}
        {" "}It holds the character&rsquo;s own scores and ranks: gear and effects are not counted, so there is no
        combat section and there are no skill totals.
      </p>
      {sheet.game_error && (
        <p>{sheet.game_error} Feats are shown by number, as only the game can name them.</p>
      )}
    </div>
  );
}

// ── Sheet ───────────────────────────────────────────────────────────────────

function SheetPage({ sheet }: { sheet: CharacterSheet }) {
  return (
    <>
      <section className="char-text-modal__section">
        <h3 className="ban-modal__label">Classes</h3>
        <ul className="char-sheet__classes">
          {sheet.classes.map(c => (
            <li key={c.id}>
              <span className="char-sheet__strong">{c.name} {c.level}</span>
              {c.archetype && <span className="char-sheet__archetype">{c.archetype}</span>}
            </li>
          ))}
        </ul>
        <p className="char-sheet__line">
          Level {sheet.level} · {sheet.xp.toLocaleString()} XP
          {sheet.next_level_xp !== null && <> · next level at {sheet.next_level_xp.toLocaleString()}</>}
        </p>
      </section>

      <section className="char-text-modal__section">
        <h3 className="ban-modal__label">Abilities</h3>
        <div className="char-sheet__abilities">
          {sheet.abilities.map(a => (
            <div key={a.ability} className="char-sheet__ability">
              <span className="char-sheet__ability-name">{a.ability}</span>
              <span className={`char-sheet__ability-score${a.score > a.base ? " char-sheet__up" : a.score < a.base ? " char-sheet__down" : ""}`}>
                {a.score}
              </span>
              <span className="char-sheet__ability-mod">{signed(a.mod)}</span>
              {a.score !== a.base && <span className="char-sheet__ability-base">base {a.base}</span>}
            </div>
          ))}
        </div>
      </section>

      {sheet.combat && <CombatSection combat={sheet.combat} />}
    </>
  );
}

// A figure, and beside it its breakdown, one part to a line where the
// tooltip has several.
function Figure({ label, value, breakdown, children }: { label: string, value: string, breakdown?: string, children?: ReactNode }) {
  const parts = breakdown ? breakdown.split(" | ") : [];
  return (
    <div className="char-sheet__figure">
      <dt>{label}</dt>
      <dd>
        <span className="char-sheet__figure-value">{value}</span>
        <span className="char-sheet__figure-parts">
          {parts.map((part, i) => <span key={i} className="char-sheet__breakdown">{part}</span>)}
          {children}
        </span>
      </dd>
    </div>
  );
}

const valueOf = (v: SheetValue) => `${v.total}`;

function damageCell(label: string, cell: DamageCell): string | null {
  if (!cell.shown) return null;
  return `${signed(cell.value)} ${label}${cell.note ? ` (${cell.note})` : ""}`;
}

function CombatSection({ combat }: { combat: SheetCombat }) {
  const { damage } = combat;
  const cells = [
    damageCell("Strength", damage.strength),
    damageCell("Dexterity", damage.dexterity),
    damageCell("Enhancement", damage.enhancement),
  ].filter((c): c is string => c !== null);
  const immunities = combat.immunities.filter(i => i.percent !== 0);

  return (
    <section className="char-text-modal__section">
      <h3 className="ban-modal__label">Combat</h3>
      <dl className="char-sheet__figures">
        <Figure label="Hit Points" value={`${combat.hp.current} / ${combat.hp.total}`} breakdown={combat.hp.breakdown} />
        <Figure label="Armour Class" value={valueOf(combat.ac)} breakdown={combat.ac.breakdown} />
        {combat.saves.map(s => <Figure key={s.name} label={s.name} value={signed(s.total)} breakdown={s.breakdown} />)}
        <Figure label="Attack Bonus" value={signed(combat.attack.bonus.total)} breakdown={combat.attack.bonus.breakdown} />
        <Figure label="Attacks/Round" value={valueOf(combat.attack.per_round)} breakdown={combat.attack.per_round.breakdown} />
        <Figure label="Critical Hits" value={combat.attack.critical} />
        <Figure label="Attack Damage" value={`${damage.min}–${damage.max}`}>
          <span className="char-sheet__breakdown">{damage.weapon}</span>
          {cells.map(c => <span key={c} className="char-sheet__breakdown">{c}</span>)}
          {damage.bonuses.map((b, i) => (
            <span
              key={i}
              className="char-sheet__breakdown char-sheet__damage-bonus"
              style={b.colour ? { color: `rgb(${b.colour.join(", ")})` } : undefined}
            >
              {b.text} <span className="char-sheet__source">({b.source})</span>
            </span>
          ))}
        </Figure>
        <Figure label="Armour Check Penalty" value={`${combat.armour_check_penalty}`} />
        <Figure label="Damage Immunities" value={immunities.length === 0 ? "None" : ""}>
          {immunities.length > 0 && (
            <ul className="char-sheet__immunities">
              {immunities.map(i => (
                <li key={i.name} className={i.percent < 0 ? "char-sheet__down" : undefined}>
                  {i.name} {i.percent}%
                </li>
              ))}
            </ul>
          )}
        </Figure>
      </dl>
    </section>
  );
}

// ── Skills ──────────────────────────────────────────────────────────────────

// Skills with ranks first, then the rest, as the in-game page's split shows
// them. A live sheet shows its columns as the in-game rows do, Ranks + Ability
// + Misc = Total, against the cap of twice the ranks: red past it, green at
// it. A saved one has only the ranks and the cap.
function SkillsPage({ sheet }: { sheet: CharacterSheet }) {
  const live = sheet.source === "live";
  const invested = sheet.skills.filter(s => s.ranks > 0);
  const rest = sheet.skills.filter(s => s.ranks <= 0);

  const group = (title: string, skills: SheetSkill[]) => skills.length > 0 && (
    <section className="char-text-modal__section">
      <h3 className="ban-modal__label">{title}</h3>
      <table className="char-sheet__table">
        <thead>
          <tr>
            <th scope="col">Skill</th>
            <th scope="col">Ranks</th>
            {live && <><th scope="col">Ability</th><th scope="col">Misc</th><th scope="col">Total</th></>}
            {!live && <th scope="col">Ability</th>}
            <th scope="col">Max</th>
          </tr>
        </thead>
        <tbody>
          {skills.map(s => {
            const atCap = live && s.total === s.max && !s.over_cap;
            return (
              <tr key={s.id}>
                <th scope="row">{s.name}</th>
                <td>{s.ranks}</td>
                {live && (
                  <>
                    <td>{s.ability} {signed(s.ability_mod ?? 0)}</td>
                    <td>{signed(s.misc ?? 0)}</td>
                    <td className="char-sheet__strong">{s.total}</td>
                  </>
                )}
                {!live && <td>{s.ability || "—"}</td>}
                <td
                  className={s.over_cap ? "char-sheet__down" : atCap ? "char-sheet__up" : undefined}
                  title={s.over_cap ? `Past this by ${s.over_cap}, which the clamp takes back off` : atCap ? "At exactly this" : undefined}
                >
                  {s.max}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );

  return (
    <>
      {group("Invested", invested)}
      {group("Not Invested", rest)}
    </>
  );
}

// ── Feats ───────────────────────────────────────────────────────────────────

// Every feat, by name, each opening to its description as a feat row's click
// does in game. The filter matches names and descriptions both.
function FeatsPage({ sheet }: { sheet: CharacterSheet }) {
  const [filter, setFilter] = useState("");
  const words = filter.trim().toLowerCase();
  const shown = words
    ? sheet.feats.filter(f => `${f.name}\n${plainText(f.description)}`.toLowerCase().includes(words))
    : sheet.feats;

  return (
    <section className="char-text-modal__section">
      <input
        type="search"
        className="ban-modal__input"
        placeholder="Filter feats"
        aria-label="Filter feats"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      {shown.length === 0 && <p className="char-text-modal__muted">No feats match.</p>}
      <ul className="char-sheet__feats">
        {shown.map(f => (
          <li key={f.id}>
            <details className="char-sheet__feat">
              <summary>{f.name}</summary>
              {hasWords(f.description)
                ? <p className="char-text-modal__text char-sheet__feat-text"><NwnText text={f.description} /></p>
                : <p className="char-text-modal__muted">No description.</p>}
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ── Levels ──────────────────────────────────────────────────────────────────

// The levels as the .bic records them, which is the same file a saved sheet
// is read from: what each one added, granted feats included.
function LevelsPage({ levels, vaultless }: { levels: SheetLevel[] | null, vaultless: boolean }) {
  if (!levels || levels.length === 0) {
    return (
      <p className="char-text-modal__muted">
        {vaultless
          ? "The level history comes from the servervault, which this server cannot read, or which has not saved this character yet."
          : "The servervault has no levels recorded for this character."}
      </p>
    );
  }

  return (
    <table className="char-sheet__table char-sheet__levels">
      <thead>
        <tr>
          <th scope="col">Level</th>
          <th scope="col">Class</th>
          <th scope="col">Gained</th>
        </tr>
      </thead>
      <tbody>
        {levels.map(l => (
          <tr key={l.level}>
            <th scope="row">{l.level}</th>
            <td>{l.class}</td>
            <td>
              <span className="char-sheet__gain">
                {l.hit_die} HP{l.ability && <>, +1 {l.ability}</>}
              </span>
              {l.feats.length > 0 && (
                <span className="char-sheet__gain">
                  <span className="char-sheet__gain-kind">Feats:</span> {l.feats.map(f => f.name).join(", ")}
                </span>
              )}
              {l.skills.length > 0 && (
                <span className="char-sheet__gain">
                  <span className="char-sheet__gain-kind">Skills:</span> {l.skills.map(s => `${s.name} ${signed(s.ranks)}`).join(", ")}
                </span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default CharacterSheetModal;

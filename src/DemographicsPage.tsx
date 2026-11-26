import { useEffect, useMemo, useState } from "react";
import { IconRefresh } from "./Icons";
import { BarRow } from "./BarRow";
import { niceMax, useWidth } from "./chart";
import "./EconomyPage.css";
import "./DemographicsPage.css";

// Who the characters are, from wkserver's /demographics: one snapshot of the
// servervault per day. A snapshot is bucketed by character level, so leaving
// out the low levels is done here by summing only the buckets wanted. Classes,
// races, skills, and archetypes arrive as 2da rows, named by the response's
// labels.
//
// The Active Players section at the top is apart from all that: it comes from
// the logins wkserver records, not from a snapshot (see ActivitySection).
//
// A snapshot also carries the same summary for V2 characters alone (those with
// a VERSION player var), which the version switch picks between. Snapshots
// from before 2026-09-29 have no V2 half and no races; for those the switch
// falls back to every character and says so.
//
// Shares the Economy page's stat tiles, cards, and chart styles.

type Bucket = {
  characters: number;
  multiclassed: number;
  races?: Record<string, number>;
  classes: Record<string, [number, number]>;
  primary: Record<string, number>;
  feats: Record<string, number>;
  skills: Record<string, number[]>;
};
type Summary = { levels: Record<string, Bucket>; account_levels: Record<string, number> };
type Snapshot = Summary & { date: string; t: number; v2?: Summary };
type LevelCounts = { characters: Record<string, number>; accounts: Record<string, number> };
type Counts = LevelCounts & { date: string; v2?: LevelCounts };
type ArchetypeClass = { cls: number; selection: number; options: [number, string][] };
type Labels = {
  classes: Record<string, string>;
  races?: Record<string, string>;
  skills: Record<string, string>;
  archetypes: ArchetypeClass[];
};
type Demographics = { history: Counts[]; snapshot: Snapshot | null; labels: Labels };

// Characters below this level are the ones made and never played on: new
// characters start at level 3.
const MIN_LEVEL = 4;

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
// A share as a whole percentage; one that rounds to nothing but is not
// nothing reads "<1%", so a lone straggler is not shown as 0%.
const pct = (n: number, of: number) =>
  !of ? "–" : n > 0 && n / of < 0.005 ? "<1%" : `${Math.round((n / of) * 100)}%`;
const dateLabel = (date: string) => { const [y, m, d] = date.split("-").map(Number); return `${MON[m - 1]} ${d}, ${y}`; };
const shortDate = (date: string) => { const [, m, d] = date.split("-").map(Number); return `${MON[m - 1]} ${d}`; };

// Sums the buckets at or above minLevel into one.
function merge(levels: Record<string, Bucket>, minLevel: number): Bucket {
  const out: Bucket = { characters: 0, multiclassed: 0, classes: {}, primary: {}, feats: {}, skills: {} };
  for (const [level, b] of Object.entries(levels)) {
    if (Number(level) < minLevel) continue;
    out.characters += b.characters;
    out.multiclassed += b.multiclassed ?? 0;
    if (b.races) {
      out.races ??= {};
      for (const [r, n] of Object.entries(b.races)) out.races[r] = (out.races[r] ?? 0) + n;
    }
    for (const [c, [n, l]] of Object.entries(b.classes)) {
      const e = (out.classes[c] ??= [0, 0]);
      e[0] += n;
      e[1] += l;
    }
    for (const [c, n] of Object.entries(b.primary)) out.primary[c] = (out.primary[c] ?? 0) + n;
    for (const [f, n] of Object.entries(b.feats)) out.feats[f] = (out.feats[f] ?? 0) + n;
    for (const [s, hist] of Object.entries(b.skills)) {
      const h = (out.skills[s] ??= []);
      hist.forEach((n, r) => { h[r] = (h[r] ?? 0) + n; });
    }
  }
  return out;
}

const sumFrom = (byLevel: Record<string, number>, minLevel: number) =>
  Object.entries(byLevel).reduce((s, [l, n]) => s + (Number(l) >= minLevel ? n : 0), 0);

function medianLevel(levels: Record<string, Bucket>, minLevel: number): number | null {
  const rows = Object.entries(levels).map(([l, b]) => [Number(l), b.characters]).filter(([l]) => l >= minLevel).sort((a, b) => a[0] - b[0]);
  const total = rows.reduce((s, [, n]) => s + n, 0);
  let seen = 0;
  for (const [l, n] of rows) { seen += n; if (seen * 2 >= total) return l; }
  return null;
}

function LevelColumns({ levels, minLevel }: { levels: Record<string, Bucket>; minLevel: number }) {
  const [box, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const top = Math.max(10, ...Object.keys(levels).map(Number));
  const rows = Array.from({ length: top }, (_, i) => ({ level: i + 1, n: levels[i + 1]?.characters ?? 0 }));
  const total = rows.reduce((s, r) => s + r.n, 0);

  const H = 220;
  const m = { l: 48, r: 8, t: 12, b: 26 };
  const vMax = niceMax(Math.max(...rows.map((r) => r.n), 1) * 1.05);
  const band = (W - m.l - m.r) / rows.length;
  const bw = Math.min(56, band * 0.66);
  const y = (v: number) => m.t + (1 - v / vMax) * (H - m.t - m.b);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * vMax);
  const hr = hover === null ? null : rows[hover];

  return (
    <div className="economy__chart" ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} height={H} role="img" onPointerLeave={() => setHover(null)}
        aria-label={`Characters by level: ${rows.map((r) => `level ${r.level}, ${r.n}`).join("; ")}.`}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={m.l} x2={W - m.r} y1={y(v)} y2={y(v)} className={v === 0 ? "economy__axis" : "economy__grid"} />
            <text x={m.l - 8} y={y(v) + 4} textAnchor="end" className="economy__tick">{fmt(v)}</text>
          </g>
        ))}
        {rows.map((r, i) => {
          const cx = m.l + band * (i + 0.5);
          const h = y(0) - y(r.n);
          const rad = Math.min(4, h, bw / 2);
          const xl = cx - bw / 2, xr = cx + bw / 2, t = y(r.n), b = y(0) - 1;
          return (
            <g key={r.level}>
              {h >= 0.5 && (
                <path className={r.level < minLevel ? "demo-col demo-col--excluded" : "demo-col"}
                  d={`M${xl},${b}V${t + rad}Q${xl},${t} ${xl + rad},${t}H${xr - rad}Q${xr},${t} ${xr},${t + rad}V${b}Z`} />
              )}
              <text x={cx} y={H - 8} textAnchor="middle" className="economy__tick">{r.level}</text>
              <rect x={cx - band / 2} y={m.t} width={band} height={H - m.t - m.b} fill="transparent"
                onPointerEnter={() => setHover(i)} />
            </g>
          );
        })}
      </svg>
      {hr && (
        <div className="economy__tip" style={{ left: Math.min(((m.l + band * (hover! + 0.5)) / W) * 100, 72) + "%", top: 4 }}>
          <strong>{fmt(hr.n)}</strong>
          <span>Level {hr.level} · {pct(hr.n, total)} of all characters</span>
          {hr.level < minLevel && <span>Left out of the figures below</span>}
        </div>
      )}
    </div>
  );
}

// Characters and accounts per day. Needs two snapshots to draw a line; with
// v2Only, two that recorded the V2 characters.
function HistoryChart({ history, minLevel, v2Only }: { history: Counts[]; minLevel: number; v2Only: boolean }) {
  const [box, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const points = history.flatMap((h) => {
    const c = v2Only ? h.v2 : h;
    return c ? [{ date: h.date, characters: sumFrom(c.characters, minLevel), accounts: sumFrom(c.accounts, minLevel) }] : [];
  });
  if (points.length < 2) {
    return (
      <p className="economy__empty">
        {points.length ? `The first ${v2Only ? "snapshot of V2 characters" : "snapshot"} was taken on ${dateLabel(points[0].date)}. ` : ""}
        A snapshot is taken once a day, so this fills in as the days go by.
      </p>
    );
  }

  const H = 240;
  const m = { l: 56, r: 16, t: 16, b: 28 };
  const vMax = niceMax(Math.max(...points.map((p) => p.characters)) * 1.05);
  const x = (i: number) => m.l + (i / (points.length - 1)) * (W - m.l - m.r);
  const y = (v: number) => m.t + (1 - v / vMax) * (H - m.t - m.b);
  const line = (key: "characters" | "accounts") => points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join("");
  const labelEvery = Math.ceil(points.length / Math.max(2, Math.floor((W - m.l - m.r) / 64)));
  const hp = hover === null ? null : points[hover];

  return (
    <div className="economy__chart" ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} height={H} role="img"
        aria-label={`Characters and accounts per day, ${dateLabel(points[0].date)} to ${dateLabel(points[points.length - 1].date)}.`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) * W) / r.width;
          setHover(Math.max(0, Math.min(points.length - 1, Math.round(((px - m.l) / (W - m.l - m.r)) * (points.length - 1)))));
        }}
        onPointerLeave={() => setHover(null)}>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => f * vMax).map((v) => (
          <g key={v}>
            <line x1={m.l} x2={W - m.r} y1={y(v)} y2={y(v)} className={v === 0 ? "economy__axis" : "economy__grid"} />
            <text x={m.l - 8} y={y(v) + 4} textAnchor="end" className="economy__tick">{fmt(v)}</text>
          </g>
        ))}
        {points.map((p, i) => i % labelEvery === 0 && (
          <text key={p.date} x={x(i)} y={H - 8} textAnchor="middle" className="economy__tick">{shortDate(p.date)}</text>
        ))}
        <path d={line("characters")} className="demo-line demo-line--characters" />
        <path d={line("accounts")} className="demo-line demo-line--accounts" />
        {hp && (
          <>
            <line x1={x(hover!)} x2={x(hover!)} y1={m.t} y2={y(0)} className="economy__hair" />
            <circle cx={x(hover!)} cy={y(hp.characters)} r={4.5} className="demo-dot demo-dot--characters" />
            <circle cx={x(hover!)} cy={y(hp.accounts)} r={4.5} className="demo-dot demo-dot--accounts" />
          </>
        )}
      </svg>
      {hp && (
        <div className="economy__tip" style={{ left: Math.min((x(hover!) / W) * 100, 70) + "%", top: 8 }}>
          <strong>{dateLabel(hp.date)}</strong>
          <span className="economy__tip-row"><i className="demo-key--characters" />Characters<b>{fmt(hp.characters)}</b></span>
          <span className="economy__tip-row"><i className="demo-key--accounts" />Accounts<b>{fmt(hp.accounts)}</b></span>
        </div>
      )}
    </div>
  );
}

function RacesCard({ bucket, labels }: { bucket: Bucket; labels: Labels }) {
  if (!bucket.races) {
    return (
      <div className="economy__card">
        <h4>Races</h4>
        <p className="economy__empty">Races were not recorded in snapshots before Sep 29, 2026.</p>
      </div>
    );
  }
  const rows = Object.entries(bucket.races)
    .map(([r, n]) => ({ r, name: labels.races?.[r] ?? `Race ${r}`, n }))
    .sort((a, b) => b.n - a.n);
  const max = Math.max(...rows.map((r) => r.n), 1);

  return (
    <div className="economy__card">
      <h4>Races</h4>
      <div className="demo-bars">
        {rows.map((r) => (
          <BarRow key={r.r} label={r.name} value={fmt(r.n)} max={max}
            segments={[{ n: r.n, className: "demo-seg--main" }]}
            tip={<><strong>{r.name}</strong><span>{fmt(r.n)} characters, {pct(r.n, bucket.characters)} of them</span></>} />
        ))}
      </div>
    </div>
  );
}

function ClassesCard({ bucket, labels }: { bucket: Bucket; labels: Labels }) {
  const rows = Object.entries(bucket.classes)
    .map(([c, [n, levels]]) => ({ c, name: labels.classes[c] ?? `Class ${c}`, n, levels, main: bucket.primary[c] ?? 0 }))
    .sort((a, b) => b.n - a.n);
  const max = Math.max(...rows.map((r) => r.n), 1);

  return (
    <div className="economy__card">
      <h4>Classes</h4>
      <p className="demo-note">Every class a character has levels in. A multiclassed character counts once in each.</p>
      <div className="economy__legend" aria-hidden="true">
        <span><i className="demo-key--main" />Main class</span>
        <span><i className="demo-key--multi" />Multiclassed into</span>
      </div>
      <div className="demo-bars">
        {rows.map((r) => (
          <BarRow key={r.c} label={r.name} value={fmt(r.n)} max={max}
            segments={[{ n: r.main, className: "demo-seg--main" }, { n: r.n - r.main, className: "demo-seg--multi" }]}
            tip={<>
              <strong>{r.name}</strong>
              <span>{pct(r.n, bucket.characters)} of characters have levels in it</span>
              <span className="economy__tip-row"><i className="demo-key--main" />Main class<b>{fmt(r.main)}</b></span>
              <span className="economy__tip-row"><i className="demo-key--multi" />Multiclassed into<b>{fmt(r.n - r.main)}</b></span>
              <span className="economy__tip-row">Levels held in it<b>{fmt(r.levels)}</b></span>
            </>} />
        ))}
      </div>
      <details className="economy__details">
        <summary>Show as a table</summary>
        <div className="economy__table-wrap">
          <table>
            <thead><tr><th>Class</th><th>Characters</th><th>Main Class</th><th>Multiclassed Into</th><th>Levels</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.c}><td>{r.name}</td><td>{fmt(r.n)}</td><td>{fmt(r.main)}</td><td>{fmt(r.n - r.main)}</td><td>{fmt(r.levels)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

function ArchetypesCard({ bucket, labels }: { bucket: Bucket; labels: Labels }) {
  const chosen = labels.archetypes.reduce((s, a) => s + a.options.reduce((t, [f]) => t + (bucket.feats[f] ?? 0), 0), 0);
  const classes = labels.archetypes
    .map((a) => {
      const options = a.options.map(([feat, name]) => ({ name, n: bucket.feats[feat] ?? 0 }));
      const pending = bucket.feats[a.selection] ?? 0;
      return { ...a, name: labels.classes[a.cls] ?? `Class ${a.cls}`, options, pending, total: options.reduce((s, o) => s + o.n, 0) + pending };
    })
    .sort((a, b) => b.total - a.total);

  return (
    <div className="economy__card">
      <h4>Archetypes</h4>
      <p className="demo-note">
        Chosen at level 4 in the class, so the bars are shares of the characters who have reached it.
        {" "}{fmt(chosen)} have been chosen in all.
      </p>
      <div className="demo-archetypes">
        {classes.map((c) => (
          <section key={c.cls} className="demo-archetype" aria-label={`${c.name} archetypes`}>
            <h5>{c.name} <span>{fmt(c.total)} characters</span></h5>
            {c.total === 0 ? <p className="economy__empty">None yet.</p> : (
              <div className="demo-bars demo-bars--compact">
                {[...c.options].sort((a, b) => b.n - a.n).map((o) => (
                  <BarRow key={o.name} label={o.name} value={pct(o.n, c.total)} max={c.total}
                    segments={[{ n: o.n, className: "demo-seg--main" }]}
                    tip={<><strong>{o.name}</strong><span>{fmt(o.n)} of {fmt(c.total)} {c.name.toLowerCase()}s</span></>} />
                ))}
                {c.pending > 0 && (
                  <BarRow label="Not chosen yet" value={pct(c.pending, c.total)} max={c.total} muted
                    segments={[{ n: c.pending, className: "demo-seg--pending" }]}
                    tip={<><strong>Not chosen yet</strong><span>{fmt(c.pending)} still hold the Archetype Selection feat</span></>} />
                )}
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

type SkillMetric = "trained" | "ranks";

function SkillsCard({ bucket, labels }: { bucket: Bucket; labels: Labels }) {
  const [metric, setMetric] = useState<SkillMetric>("trained");
  const rows = Object.entries(labels.skills).map(([id, name]) => {
    const hist = bucket.skills[id] ?? [];
    const trained = hist.reduce((s, n, r) => s + (r > 0 ? n : 0), 0);
    const ranks = hist.reduce((s, n, r) => s + n * r, 0);
    return { id, name, hist, trained, ranks };
  });
  const allRanks = rows.reduce((s, r) => s + r.ranks, 0);
  const value = (r: typeof rows[number]) => (metric === "trained" ? r.trained : r.ranks);
  rows.sort((a, b) => value(b) - value(a));
  const max = Math.max(...rows.map(value), 1);

  return (
    <div className="economy__card">
      <div className="demo-card-head">
        <h4>Skills</h4>
        <div className="bans-filter" role="group" aria-label="Skill measure">
          {([["trained", "Characters Trained"], ["ranks", "Share of Ranks"]] as const).map(([k, label]) => (
            <button key={k} aria-pressed={metric === k} onClick={() => setMetric(k)}
              className={`bans-filter__btn${metric === k ? " bans-filter__btn--active" : ""}`}>{label}</button>
          ))}
        </div>
      </div>
      <p className="demo-note">
        {metric === "trained"
          ? "Characters who have put at least one rank into the skill. Ability modifiers are not counted."
          : "Where the skill points went: each skill's ranks as a share of all ranks held."}
      </p>
      <div className="demo-bars">
        {rows.map((r) => (
          <BarRow key={r.id} label={r.name} max={max}
            value={metric === "trained" ? pct(r.trained, bucket.characters) : pct(r.ranks, allRanks)}
            segments={[{ n: value(r), className: "demo-seg--main" }]}
            tip={<>
              <strong>{r.name}</strong>
              <span className="economy__tip-row">Trained<b>{fmt(r.trained)} ({pct(r.trained, bucket.characters)})</b></span>
              <span className="economy__tip-row">Average ranks when trained<b>{r.trained ? (r.ranks / r.trained).toFixed(1) : "–"}</b></span>
              <span className="economy__tip-row">Share of all ranks<b>{pct(r.ranks, allRanks)}</b></span>
            </>} />
        ))}
      </div>
      <details className="economy__details">
        <summary>Show ranks as a table</summary>
        <div className="economy__table-wrap">
          <table>
            <thead>
              <tr>
                <th>Skill</th><th>Trained</th><th>Average Ranks</th>
                {Array.from({ length: Math.max(...rows.map((r) => r.hist.length), 1) }, (_, i) => <th key={i}>{i === 0 ? "Untrained" : i}</th>)}
              </tr>
            </thead>
            <tbody>
              {[...rows].sort((a, b) => a.name.localeCompare(b.name)).map((r) => (
                <tr key={r.id}>
                  <td>{r.name}</td>
                  <td>{pct(r.trained, bucket.characters)}</td>
                  <td>{r.trained ? (r.ranks / r.trained).toFixed(1) : "–"}</td>
                  {Array.from({ length: Math.max(...rows.map((x) => x.hist.length), 1) }, (_, i) => <td key={i}>{r.hist[i] ? fmt(r.hist[i]) : "–"}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

// ── Active Players ──────────────────────────────────────────────────────────
//
// Who has been playing, from wkserver's /demographics/activity: a stay per
// login, which wkserver reads off the game every minute. It is not a snapshot
// of the servervault, so the level and version switches do not reach it, and
// it has a range of its own. Days and the hours of the week are the viewer's,
// as their time zone goes with the request. A 404 is a wkserver or database
// from before it, and hides the section.

type ActivityWindow = { accounts: number; characters: number; hours: number; logins: number; peak: number; complete: boolean };
type ActivityDay = {
  date: string; accounts: number; characters: number; accounts7: number | null; accounts30: number | null;
  hours: number; average: number; peak: number; logins: number; partial: boolean;
};
type Activity = {
  now: number;
  tz: string;
  since: number | null;
  online: { characters: number; accounts: number };
  windows: { day: ActivityWindow; week: ActivityWindow; month: ActivityWindow };
  days: ActivityDay[];
  week: (number | null)[][];
  recent: { start: number; step: number; peak: (number | null)[] };
  stays: { count: number; median: number | null; mean: number | null };
};

const ACTIVITY_RANGES: [number, string][] = [[30, "30 Days"], [90, "90 Days"], [365, "1 Year"], [0, "All"]];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];   // Monday first
const viewerZone = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
};
const clock = (t: number) => new Date(t * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00`;
const fmtHours = (h: number) => (h >= 10 ? fmt(h) : h.toFixed(1));
const fmtAverage = (n: number) => (n >= 10 || n === 0 ? fmt(n) : n.toFixed(1));
const duration = (minutes: number) =>
  minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
// Gridlines for an axis from 0 to vMax (a niceMax), at whole numbers where
// quarters would fall between them.
const axisTicks = (vMax: number) => {
  const parts = [4, 3, 5, 2].find((n) => Number.isInteger(vMax / n)) ?? 4;
  return Array.from({ length: parts + 1 }, (_, i) => (i * vMax) / parts);
};
const sinceLabel = (t: number) => {
  const d = new Date(t * 1000);
  return `${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
};

// The day chart's measures, each a set of lines over the days.
type DailySeries = { label: string; cls: string; value: (d: ActivityDay) => number | null; format: (n: number) => string };
const DAILY_MEASURES: Record<string, { label: string; note: string; series: DailySeries[] }> = {
  accounts: {
    label: "Accounts",
    note: "Accounts that played on the day, and in the 7 and 30 days to it. The longer counts start once tracking covers them.",
    series: [
      { label: "That day", cls: "day", value: (d) => d.accounts, format: fmt },
      { label: "7 days", cls: "week", value: (d) => d.accounts7, format: fmt },
      { label: "30 days", cls: "month", value: (d) => d.accounts30, format: fmt },
    ],
  },
  hours: {
    label: "Hours Played",
    note: "Hours played on the day, every character's added together.",
    series: [{ label: "Hours played", cls: "day", value: (d) => d.hours, format: fmtHours }],
  },
  online: {
    label: "Online at Once",
    note: "The most characters on at once in the day, and how many were on, on average, through it.",
    series: [
      { label: "Most", cls: "day", value: (d) => d.peak, format: fmt },
      { label: "Average", cls: "week", value: (d) => d.average, format: fmtAverage },
    ],
  },
};

function DailyChart({ days, series }: { days: ActivityDay[]; series: DailySeries[] }) {
  const [box, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  if (days.length < 2) {
    return <p className="economy__empty">This fills in as the days go by.</p>;
  }

  const H = 240;
  const m = { l: 56, r: 16, t: 16, b: 28 };
  const vMax = niceMax(Math.max(1, ...days.flatMap((d) => series.map((s) => s.value(d) ?? 0))) * 1.05);
  const x = (i: number) => m.l + (i / (days.length - 1)) * (W - m.l - m.r);
  const y = (v: number) => m.t + (1 - v / vMax) * (H - m.t - m.b);
  // A line breaks where its value is missing.
  const line = (s: DailySeries) => {
    let path = "", pen = false;
    days.forEach((d, i) => {
      const v = s.value(d);
      if (v === null) { pen = false; return; }
      path += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return path;
  };
  const labelEvery = Math.ceil(days.length / Math.max(2, Math.floor((W - m.l - m.r) / 64)));
  const hd = hover === null ? null : days[hover];
  const last = days.length - 1;

  return (
    <div className="economy__chart" ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} height={H} role="img"
        aria-label={`${series.map((s) => s.label).join(", ")} per day, ${dateLabel(days[0].date)} to ${dateLabel(days[last].date)}. The figures are in the table below.`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) * W) / r.width;
          setHover(Math.max(0, Math.min(last, Math.round(((px - m.l) / (W - m.l - m.r)) * last))));
        }}
        onPointerLeave={() => setHover(null)}>
        {axisTicks(vMax).map((v) => (
          <g key={v}>
            <line x1={m.l} x2={W - m.r} y1={y(v)} y2={y(v)} className={v === 0 ? "economy__axis" : "economy__grid"} />
            <text x={m.l - 8} y={y(v) + 4} textAnchor="end" className="economy__tick">{fmt(v)}</text>
          </g>
        ))}
        {days.map((d, i) => i % labelEvery === 0 && (
          <text key={d.date} x={x(i)} y={H - 8} textAnchor="middle" className="economy__tick">{shortDate(d.date)}</text>
        ))}
        {[...series].reverse().map((s) => <path key={s.cls} d={line(s)} className={`demo-line demo-line--${s.cls}`} />)}
        {hd && (
          <>
            <line x1={x(hover!)} x2={x(hover!)} y1={m.t} y2={y(0)} className="economy__hair" />
            {series.map((s) => {
              const v = s.value(hd);
              return v === null ? null : <circle key={s.cls} cx={x(hover!)} cy={y(v)} r={4.5} className={`demo-dot demo-dot--${s.cls}`} />;
            })}
          </>
        )}
      </svg>
      {hd && (
        <div className="economy__tip" style={{ left: Math.min((x(hover!) / W) * 100, 66) + "%", top: 8 }}>
          <strong>{dateLabel(hd.date)}</strong>
          {hd.partial && <span>Tracking began part way through it</span>}
          {series.map((s) => {
            const v = s.value(hd);
            return (
              <span key={s.cls} className="economy__tip-row">
                {series.length > 1 && <i className={`demo-key--${s.cls}`} />}{s.label}<b>{v === null ? "–" : s.format(v)}</b>
              </span>
            );
          })}
          <span className="economy__tip-row">Characters<b>{fmt(hd.characters)}</b></span>
          <span className="economy__tip-row">Logins<b>{fmt(hd.logins)}</b></span>
        </div>
      )}
    </div>
  );
}

// The most characters on at once in each ten minutes of the last week.
function RecentChart({ recent }: { recent: Activity["recent"] }) {
  const [box, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const n = recent.peak.length;
  const H = 200;
  const m = { l: 48, r: 12, t: 12, b: 26 };
  const vMax = niceMax(Math.max(1, ...recent.peak.map((p) => p ?? 0)) * 1.05);
  const x = (i: number) => m.l + (i / Math.max(1, n - 1)) * (W - m.l - m.r);
  const y = (v: number) => m.t + (1 - v / vMax) * (H - m.t - m.b);
  const at = (i: number) => recent.start + i * recent.step;

  // The line and the area under it, each run of known values on its own.
  let lineD = "", areaD = "";
  let run: number[] = [];
  const flush = () => {
    if (!run.length) return;
    lineD += run.map((i, k) => `${k ? "L" : "M"}${x(i).toFixed(1)},${y(recent.peak[i]!).toFixed(1)}`).join("");
    areaD += `M${x(run[0]).toFixed(1)},${y(0)}` + run.map((i) => `L${x(i).toFixed(1)},${y(recent.peak[i]!).toFixed(1)}`).join("")
      + `L${x(run[run.length - 1]).toFixed(1)},${y(0)}Z`;
    run = [];
  };
  recent.peak.forEach((p, i) => { if (p === null) flush(); else run.push(i); });
  flush();

  // A tick at each local midnight.
  const midnights: number[] = [];
  for (let i = 1; i < n; i++) if (new Date(at(i) * 1000).getDate() !== new Date(at(i - 1) * 1000).getDate()) midnights.push(i);
  const hp = hover === null ? null : recent.peak[hover];
  // On a phone a day is too narrow for its date beside its name.
  const dayLabel = (d: Date) => WEEKDAYS[d.getDay()].slice(0, 3) + ((W - m.l - m.r) / 7 < 56 ? "" : ` ${d.getDate()}`);

  return (
    <div className="economy__chart" ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} height={H} role="img"
        aria-label={`The most characters on at once in each ten minutes of the last seven days; the highest was ${fmt(Math.max(0, ...recent.peak.map((p) => p ?? 0)))}.`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) * W) / r.width;
          setHover(Math.max(0, Math.min(n - 1, Math.round(((px - m.l) / (W - m.l - m.r)) * (n - 1)))));
        }}
        onPointerLeave={() => setHover(null)}>
        {axisTicks(vMax).map((v) => (
          <g key={v}>
            <line x1={m.l} x2={W - m.r} y1={y(v)} y2={y(v)} className={v === 0 ? "economy__axis" : "economy__grid"} />
            <text x={m.l - 8} y={y(v) + 4} textAnchor="end" className="economy__tick">{fmt(v)}</text>
          </g>
        ))}
        {midnights.map((i) => {
          const d = new Date(at(i) * 1000);
          return (
            <g key={i}>
              <line x1={x(i)} x2={x(i)} y1={m.t} y2={y(0)} className="economy__grid" />
              {x(i) < W - m.r - 30 && (
                <text x={x(i) + 4} y={H - 8} className="economy__tick">{dayLabel(d)}</text>
              )}
            </g>
          );
        })}
        <path d={areaD} className="economy__area" />
        <path d={lineD} className="economy__line" />
        {hover !== null && (
          <>
            <line x1={x(hover)} x2={x(hover)} y1={m.t} y2={y(0)} className="economy__hair" />
            {hp !== null && <circle cx={x(hover)} cy={y(hp)} r={4.5} className="economy__dot" />}
          </>
        )}
      </svg>
      {hover !== null && (
        <div className="economy__tip" style={{ left: Math.min((x(hover) / W) * 100, 70) + "%", top: 4 }}>
          <strong>{hp === null ? "–" : fmt(hp)}</strong>
          <span>{WEEKDAYS[new Date(at(hover) * 1000).getDay()]} {clock(at(hover))} to {clock(at(hover) + recent.step)}</span>
          <span>{hp === null ? "Before tracking began" : "The most on at once"}</span>
        </div>
      )}
    </div>
  );
}

// One blue, from nearly the card's own colour for no one to pale for the
// busiest hour.
const HEAT = ["#1b2333", "#0e3d7e", "#1757ac", "#2370cd", "#338ced", "#6aabf1", "#9dc8f7", "#cce3fd"];
function heat(t: number): string {
  const f = Math.max(0, Math.min(1, t)) * (HEAT.length - 1);
  const i = Math.min(HEAT.length - 2, Math.floor(f));
  const [a, b] = [HEAT[i], HEAT[i + 1]].map((h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16)));
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * (f - i))).join(",")})`;
}

// Characters on, on average, at each hour of the week.
function WeekHeat({ week }: { week: Activity["week"] }) {
  const [box, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<[number, number] | null>(null);
  const max = Math.max(0, ...week.flat().map((v) => v ?? 0));
  const m = { l: 40, r: 4, t: 18, b: 4 };
  const cw = (W - m.l - m.r) / 24;
  const ch = 24;
  const H = m.t + ch * 7 + m.b;
  const hv = hover ? week[hover[0]][hover[1]] : null;

  return (
    <div className="economy__chart" ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} height={H} role="img" onPointerLeave={() => setHover(null)}
        aria-label={`Characters on, on average, at each hour of the week. The busiest hour averages ${fmtAverage(max)}. The figures are in the table below.`}>
        {Array.from({ length: 8 }, (_, k) => k * 3).map((h) => (
          <text key={h} x={m.l + h * cw + 1} y={11} className="economy__tick">{hourLabel(h)}</text>
        ))}
        {WEEK_ORDER.map((dow, row) => (
          <g key={dow}>
            <text x={m.l - 8} y={m.t + row * ch + ch / 2 + 4} textAnchor="end" className="economy__tick">{WEEKDAYS[dow].slice(0, 3)}</text>
            {week[dow].map((v, h) => (
              <rect key={h} x={m.l + h * cw + 1} y={m.t + row * ch + 1} width={Math.max(1, cw - 2)} height={ch - 2} rx={3}
                className={v === null ? "demo-heat--none" : undefined}
                fill={v === null ? undefined : heat(max ? v / max : 0)}
                style={hover && hover[0] === dow && hover[1] === h ? { stroke: "var(--text-h)" } : undefined}
                onPointerEnter={() => setHover([dow, h])} />
            ))}
          </g>
        ))}
      </svg>
      {hover && (
        <div className="economy__tip" style={{
          left: Math.min(((m.l + hover[1] * cw) / W) * 100, 68) + "%",
          top: m.t + (WEEK_ORDER.indexOf(hover[0]) + 1) * ch + 4,
        }}>
          <strong>{hv === null ? "–" : fmtAverage(hv)}</strong>
          <span>{WEEKDAYS[hover[0]]}s, {hourLabel(hover[1])} to {hourLabel((hover[1] + 1) % 24)}</span>
          <span>{hv === null ? "Not yet seen in the range" : "Characters on, on average"}</span>
        </div>
      )}
    </div>
  );
}

function ActivitySection({ authToken, reloads }: { authToken: string; reloads: number }) {
  const [days, setDays] = useState(30);
  const [measure, setMeasure] = useState("accounts");
  const [data, setData] = useState<Activity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let current = true;
    fetch(`${import.meta.env.VITE_API_URL}/demographics/activity?days=${days}&tz=${encodeURIComponent(viewerZone())}`, {
      cache: "no-store",
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((res) => {
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`Server error (${res.status}).`);
        return res.json() as Promise<Activity>;
      })
      .then((d) => {
        if (!current) return;
        setHidden(d === null);
        setData(d);
        setError(null);
        setLoading(false);
      })
      .catch((err) => { if (current) { setError(err.message); setLoading(false); } });
    return () => { current = false; };
  }, [days, authToken, reloads]);

  // Nothing shows until the first answer, so an older server's 404 does not
  // flash the section up and take it away again.
  if (hidden || (!data && !error)) return null;
  const chosen = DAILY_MEASURES[measure];
  const w = data?.windows;
  const windowNote = (win: ActivityWindow, span: string) =>
    win.complete || !data?.since ? `${fmt(win.characters)} characters in the last ${span}` : `Since tracking began, ${sinceLabel(data.since)}`;

  return (
    <section className="economy__section" aria-labelledby="demo-active">
      <div className="demo-section-head">
        <h3 id="demo-active">Active Players</h3>
        <div className="bans-filter" role="group" aria-label="Active players range">
          {ACTIVITY_RANGES.map(([d, label]) => (
            <button key={d} aria-pressed={days === d}
              className={`bans-filter__btn${days === d ? " bans-filter__btn--active" : ""}`}
              onClick={() => { if (d !== days) { setLoading(true); setDays(d); } }}>{label}</button>
          ))}
        </div>
      </div>
      {loading && <p role="status">Loading...</p>}
      {error && <p role="alert" style={{ color: "#c0323a" }}>Error: {error}</p>}
      {data && w && (
        <>
          <p className="economy__sub">
            Counted from logins{data.since ? `, recorded since ${sinceLabel(data.since)}` : ""}. An account is a CD key, so a
            player with two keys counts twice. The level and version switches above do not apply here. Days and hours are
            in your time zone, {data.tz}.
          </p>
          {!data.since ? (
            <p className="economy__empty">No logins have been recorded yet. Wellkeeper notes who is online once a minute, so this fills in from the next one.</p>
          ) : (
            <>
              <div className="economy__stats">
                <div className="economy__stat">
                  <span className="economy__stat-label">Online Now</span>
                  <span className="economy__stat-value economy__stat-value--hero">{fmt(data.online.characters)}</span>
                  <span className="economy__stat-note">Most in the last 24 hours: {fmt(w.day.peak)}</span>
                </div>
                <div className="economy__stat">
                  <span className="economy__stat-label">Daily Active</span>
                  <span className="economy__stat-value">{fmt(w.day.accounts)}</span>
                  <span className="economy__stat-note">{windowNote(w.day, "24 hours")}</span>
                </div>
                <div className="economy__stat">
                  <span className="economy__stat-label">Weekly Active</span>
                  <span className="economy__stat-value">{fmt(w.week.accounts)}</span>
                  <span className="economy__stat-note">{windowNote(w.week, "7 days")}</span>
                </div>
                <div className="economy__stat">
                  <span className="economy__stat-label">Monthly Active</span>
                  <span className="economy__stat-value">{fmt(w.month.accounts)}</span>
                  <span className="economy__stat-note">{windowNote(w.month, "30 days")}</span>
                </div>
                <div className="economy__stat">
                  <span className="economy__stat-label">Hours Played</span>
                  <span className="economy__stat-value">{fmtHours(w.week.hours)}</span>
                  <span className="economy__stat-note">
                    In the last 7 days{w.week.accounts ? `, ${(w.week.hours / w.week.accounts).toFixed(1)} per account` : ""}
                  </span>
                </div>
                <div className="economy__stat">
                  <span className="economy__stat-label">Typical Stay</span>
                  <span className="economy__stat-value">{data.stays.median === null ? "–" : duration(data.stays.median)}</span>
                  <span className="economy__stat-note">
                    {data.stays.mean === null ? "No finished logins in the range" : `Median of ${fmt(data.stays.count)}; average ${duration(data.stays.mean)}`}
                  </span>
                </div>
              </div>

              <div className="economy__card">
                <div className="demo-card-head">
                  <h4>Day by Day</h4>
                  <div className="bans-filter" role="group" aria-label="Day by day measure">
                    {Object.entries(DAILY_MEASURES).map(([k, mm]) => (
                      <button key={k} aria-pressed={measure === k} onClick={() => setMeasure(k)}
                        className={`bans-filter__btn${measure === k ? " bans-filter__btn--active" : ""}`}>{mm.label}</button>
                    ))}
                  </div>
                </div>
                <p className="demo-note">{chosen.note} Today is in the table, not the chart, until it is over.</p>
                {chosen.series.length > 1 && (
                  <div className="economy__legend" aria-hidden="true">
                    {chosen.series.map((s) => <span key={s.cls}><i className={`demo-key--${s.cls}`} />{s.label}</span>)}
                  </div>
                )}
                <DailyChart days={data.days.slice(0, -1)} series={chosen.series} />
                <details className="economy__details">
                  <summary>Show as a table</summary>
                  <div className="economy__table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Day</th><th>Accounts</th><th>7 Days</th><th>30 Days</th><th>Characters</th>
                          <th>Hours Played</th><th>Most Online</th><th>Average Online</th><th>Logins</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...data.days].reverse().map((d) => (
                          <tr key={d.date}>
                            <td>{dateLabel(d.date)}</td><td>{fmt(d.accounts)}</td>
                            <td>{d.accounts7 === null ? "–" : fmt(d.accounts7)}</td>
                            <td>{d.accounts30 === null ? "–" : fmt(d.accounts30)}</td>
                            <td>{fmt(d.characters)}</td><td>{fmtHours(d.hours)}</td><td>{fmt(d.peak)}</td>
                            <td>{fmtAverage(d.average)}</td><td>{fmt(d.logins)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </div>

              <div className="economy__card">
                <h4>The Last Seven Days</h4>
                <p className="demo-note">The most characters on at once in each ten minutes.</p>
                <RecentChart recent={data.recent} />
              </div>

              <div className="economy__card">
                <h4>When They Play</h4>
                <p className="demo-note">Characters on, on average, at each hour of the week over the range.</p>
                <WeekHeat week={data.week} />
                <div className="demo-heat-legend" aria-hidden="true">
                  <span>None</span>
                  <i style={{ background: `linear-gradient(to right, ${HEAT.join(", ")})` }} />
                  <span>{fmtAverage(Math.max(0, ...data.week.flat().map((v) => v ?? 0)))} on average</span>
                </div>
                <details className="economy__details">
                  <summary>Show as a table</summary>
                  <div className="economy__table-wrap">
                    <table>
                      <thead>
                        <tr><th>Hour</th>{WEEK_ORDER.map((dow) => <th key={dow}>{WEEKDAYS[dow].slice(0, 3)}</th>)}</tr>
                      </thead>
                      <tbody>
                        {Array.from({ length: 24 }, (_, h) => (
                          <tr key={h}>
                            <td>{hourLabel(h)}</td>
                            {WEEK_ORDER.map((dow) => <td key={dow}>{data.week[dow][h] === null ? "–" : fmtAverage(data.week[dow][h]!)}</td>)}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

interface DemographicsPageProps {
  authToken: string;
}

function DemographicsPage({ authToken }: DemographicsPageProps) {
  const [date, setDate] = useState<string | null>(null);
  const [excludeNew, setExcludeNew] = useState(true);
  const [v2Only, setV2Only] = useState(true);
  const [data, setData] = useState<Demographics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);

  // As on the Economy page, whatever asks for a fetch sets loading, so the
  // effect only sets state once the response is in.
  function reload(nextDate = date) {
    setLoading(true);
    setError(null);
    setDate(nextDate);
    setReloads((n) => n + 1);
  }

  useEffect(() => {
    let current = true;
    fetch(`${import.meta.env.VITE_API_URL}/demographics${date ? `?date=${date}` : ""}`, {
      cache: "no-store",
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((res) => {
        if (!res.ok) throw new Error(`Server error (${res.status}).`);
        return res.json() as Promise<Demographics>;
      })
      .then((d) => { if (current) { setData(d); setLoading(false); } })
      .catch((err) => { if (current) { setError(err.message); setLoading(false); } });
    return () => { current = false; };
  }, [date, authToken, reloads]);

  const minLevel = excludeNew ? MIN_LEVEL : 1;
  const snapshot = data?.snapshot ?? null;
  // The characters the page counts: the V2 half when asked for and recorded.
  const noV2 = v2Only && snapshot !== null && !snapshot.v2;
  const summary: Summary | null = snapshot ? (v2Only && snapshot.v2 ? snapshot.v2 : snapshot) : null;
  const bucket = useMemo(() => (summary ? merge(summary.levels, minLevel) : null), [summary, minLevel]);
  const allCharacters = summary ? Object.values(summary.levels).reduce((s, b) => s + b.characters, 0) : 0;
  const accounts = summary ? sumFrom(summary.account_levels, minLevel) : 0;
  const median = summary ? medianLevel(summary.levels, minLevel) : null;
  const dates = data ? [...data.history].reverse().map((h) => h.date) : [];

  return (
    <div className="economy demographics">
      <h2 className="sr-only">Demographics</h2>
      <div className="list-toolbar">
        <div className="bans-filter" role="group" aria-label="Characters to count">
          <button aria-pressed={excludeNew} onClick={() => setExcludeNew(true)}
            className={`bans-filter__btn${excludeNew ? " bans-filter__btn--active" : ""}`}>Level {MIN_LEVEL}+</button>
          <button aria-pressed={!excludeNew} onClick={() => setExcludeNew(false)}
            className={`bans-filter__btn${!excludeNew ? " bans-filter__btn--active" : ""}`}>All Levels</button>
        </div>
        <div className="bans-filter" role="group" aria-label="Character versions to count">
          <button aria-pressed={v2Only} onClick={() => setV2Only(true)}
            className={`bans-filter__btn${v2Only ? " bans-filter__btn--active" : ""}`}>V2 Only</button>
          <button aria-pressed={!v2Only} onClick={() => setV2Only(false)}
            className={`bans-filter__btn${!v2Only ? " bans-filter__btn--active" : ""}`}>With V1</button>
        </div>
        {dates.length > 0 && (
          <label className="demo-date">
            <span>Snapshot</span>
            <select value={date ?? dates[0]} onChange={(e) => reload(e.target.value === dates[0] ? null : e.target.value)}>
              {dates.map((d) => <option key={d} value={d}>{dateLabel(d)}</option>)}
            </select>
          </label>
        )}
        <button className="refresh-btn refresh-btn--refresh" aria-label="Refresh" onClick={() => reload()}>
          <IconRefresh /><span className="refresh-btn__label" aria-hidden="true"> Refresh</span>
        </button>
      </div>

      <ActivitySection authToken={authToken} reloads={reloads} />

      {loading && <p role="status">Loading...</p>}
      {error && <p role="alert" style={{ color: "#c0323a" }}>Error: {error}</p>}
      {!loading && !error && data && !snapshot && (
        <p className="economy__empty">No snapshot has been taken yet. The first is taken when wkserver starts with the servervault mounted.</p>
      )}

      {!loading && !error && data && snapshot && summary && bucket && (
        <>
          <section className="economy__section" aria-labelledby="demo-overview">
            <h3 id="demo-overview">Characters</h3>
            <p className="economy__sub">
              Every character in the servervault on {dateLabel(snapshot.date)}.
              {excludeNew
                ? ` Characters below level ${MIN_LEVEL}, most of them made and never played, are left out.`
                : " Every level is counted, including characters made and never played."}
              {v2Only && !noV2 && " V1 characters that have not logged in since V2 are left out too."}
            </p>
            {noV2 && (
              <p className="demo-warning" role="note">
                This snapshot is from before V1 and V2 characters were told apart, so every character is counted.
              </p>
            )}
            <div className="economy__stats">
              <div className="economy__stat">
                <span className="economy__stat-label">Characters</span>
                <span className="economy__stat-value economy__stat-value--hero">{fmt(bucket.characters)}</span>
                <span className="economy__stat-note">{excludeNew ? `Of ${fmt(allCharacters)} at any level` : "At every level"}</span>
              </div>
              <div className="economy__stat">
                <span className="economy__stat-label">Accounts</span>
                <span className="economy__stat-value">{fmt(accounts)}</span>
                <span className="economy__stat-note">{accounts ? `${(bucket.characters / accounts).toFixed(1)} characters each` : "–"}</span>
              </div>
              <div className="economy__stat">
                <span className="economy__stat-label">Median Level</span>
                <span className="economy__stat-value">{median ?? "–"}</span>
                <span className="economy__stat-note">Half are at or below it</span>
              </div>
              <div className="economy__stat">
                <span className="economy__stat-label">Multiclassed</span>
                <span className="economy__stat-value">{pct(bucket.multiclassed, bucket.characters)}</span>
                <span className="economy__stat-note">{fmt(bucket.multiclassed)} in two or more classes</span>
              </div>
            </div>

            <div className="economy__card">
              <h4>Levels</h4>
              {excludeNew && (
                <div className="economy__legend" aria-hidden="true">
                  <span><i className="demo-key--main" />Counted</span>
                  <span><i className="demo-key--excluded" />Left out, below level {MIN_LEVEL}</span>
                </div>
              )}
              <LevelColumns levels={summary.levels} minLevel={minLevel} />
            </div>

            <RacesCard bucket={bucket} labels={data.labels} />
          </section>

          <section className="economy__section" aria-labelledby="demo-classes">
            <h3 id="demo-classes">Classes and Archetypes</h3>
            <ClassesCard bucket={bucket} labels={data.labels} />
            <ArchetypesCard bucket={bucket} labels={data.labels} />
          </section>

          <section className="economy__section" aria-labelledby="demo-skills">
            <h3 id="demo-skills">Skills</h3>
            <SkillsCard bucket={bucket} labels={data.labels} />
          </section>

          <section className="economy__section" aria-labelledby="demo-history">
            <h3 id="demo-history">Over Time</h3>
            <div className="economy__card">
              <h4>Characters and Accounts per Day</h4>
              {data.history.length > 1 && (
                <div className="economy__legend" aria-hidden="true">
                  <span><i className="demo-key--characters" />Characters</span>
                  <span><i className="demo-key--accounts" />Accounts</span>
                </div>
              )}
              <HistoryChart history={data.history} minLevel={minLevel} v2Only={v2Only} />
            </div>
          </section>
        </>
      )}
    </div>
  );
}

export default DemographicsPage;

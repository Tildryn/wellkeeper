import { useState, useRef, useEffect } from "react";
import "./BanModal.css";
import "./PlayerListItem.css";
import "./LocationModal.css";
import pinUrl from "./assets/pin.png";
import pinTargetUrl from "./assets/pin_target.png";
import SearchPicker from "./SearchPicker";
import SpeakPanel from "./SpeakPanel";
import { API, authHeaders, readJson } from "./gameApi";
import { usePeople } from "./usePeople";
import type { DMChannelLine, CharacterLocation, GameArea, LocationView, MapPoint, NPCHere, PersonHere } from "./types";

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// How often the character's position is asked for while the window is open.
// Each ask is answered by the game itself within a frame, so this is cheap.
const POLL_MS = 3000;

// ── Map images ──────────────────────────────────────────────────────────────

// The maps are served only to DMs, so an <img> cannot ask for one itself: it
// has no way to send the token. Each is fetched once, kept as an object URL
// for the life of the page, and shared by every window that shows it.
const mapUrls = new Map<string, Promise<string>>();

function loadMapUrl(file: string, authToken: string | null): Promise<string> {
  let url = mapUrls.get(file);
  if (!url) {
    url = fetch(`${API}/maps/${file}`, { headers: authHeaders(authToken) })
      .then((res) => {
        if (!res.ok) throw new Error(`Server error (${res.status}).`);
        return res.blob();
      })
      .then((blob) => URL.createObjectURL(blob));
    // A failure is not kept, so that the next window tries again.
    url.catch(() => mapUrls.delete(file));
    mapUrls.set(file, url);
  }
  return url;
}

function useMapUrl(file: string | null, authToken: string | null): string | null {
  const [loaded, setLoaded] = useState<{ file: string, url: string } | null>(null);

  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    loadMapUrl(file, authToken)
      .then((url) => { if (!cancelled) setLoaded({ file, url }); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [file, authToken]);

  return loaded && loaded.file === file ? loaded.url : null;
}

// ── Helpers ─────────────────────────────────────────────────────────────────

// Two instances of an area share its name, so the instance number goes with it.
const areaLabel = (area: GameArea) => area.instance ? `${area.name} #${area.instance}` : area.name;

const formatPoint = (p: MapPoint) => `${p.x.toFixed(1)}, ${p.y.toFixed(1)}`;

// Where a point in the area falls on its map, which is drawn north up: x runs
// east from the left edge, and y runs north from the BOTTOM edge.
const mapPosition = (p: MapPoint, area: GameArea) => ({
  left: `${(p.x / (area.width * 10)) * 100}%`,
  top:  `${(1 - p.y / (area.height * 10)) * 100}%`,
});

const clamp = (v: number, max: number) => Math.min(Math.max(v, 0), max);

// ── Who is on the map ───────────────────────────────────────────────────────

type Filter = "players" | "dms" | "npcs";

const FILTERS: { key: Filter, label: string, dot: string }[] = [
  { key: "players", label: "Players", dot: "location-dot--player" },
  { key: "dms",     label: "DMs",     dot: "location-dot--dm" },
  { key: "npcs",    label: "NPCs",    dot: "location-dot--npc" },
];

// Which of them this DM had on last, kept in the browser. The NPCs start off:
// some areas have dozens, and the window is mostly opened to find a player.
const FILTERS_KEY = "wellkeeper.location-filters";
const FIRST_FILTERS: Record<Filter, boolean> = { players: true, dms: true, npcs: false };

function savedFilters(): Record<Filter, boolean> {
  try {
    return { ...FIRST_FILTERS, ...JSON.parse(localStorage.getItem(FILTERS_KEY) ?? "{}") };
  } catch {
    return FIRST_FILTERS;
  }
}

function saveFilters(filters: Record<Filter, boolean>) {
  // A browser set to keep nothing throws, and has them for this window only.
  try { localStorage.setItem(FILTERS_KEY, JSON.stringify(filters)); } catch { /* nothing to do */ }
}

const distance = (a: MapPoint, b: MapPoint) => Math.hypot(a.x - b.x, a.y - b.y);

// The NPCs as the picker lists them: nearest to the character first, or by
// name in an area they are not in.
const inOrder = (npcs: NPCHere[], from: MapPoint | null) =>
  [...npcs].sort((a, b) => (from ? distance(a, from) - distance(b, from) : 0) || a.name.localeCompare(b.name));

const areaText = (a: GameArea) => `${a.name} ${a.tag} ${a.resref}`;
const npcText = (n: NPCHere) => `${n.name} ${n.resref}`;

// ── The window ──────────────────────────────────────────────────────────────

interface LocationModalProps {
  view: LocationView;
  authToken: string | null;
  // The DM channel, shown among what an NPC being spoken through hears.
  channel?: DMChannelLine[];
  onClose: () => void;
}

const NO_LINES: DMChannelLine[] = [];

// Where an online character is, on a map of their area, kept up to date while
// the window is open; and a way to send them somewhere else. Clicking the map
// puts a second pin down, and Teleport sends the character to it. The picker
// swaps the map for any other area's, so the pin can go down there instead.
//
// The map also has everyone else in the area on it, and a DM can speak through
// any of the NPCs there (SpeakPanel), as though possessing it.
function LocationModal({ view, authToken, channel = NO_LINES, onClose }: LocationModalProps) {
  const [where, setWhere] = useState<CharacterLocation | null>(null);
  const [whereError, setWhereError] = useState<string | null>(null);
  const [areas, setAreas] = useState<GameArea[] | null>(null);
  const [areasError, setAreasError] = useState<string | null>(null);
  // The area picked to look at instead of the character's own. Null follows
  // the character from area to area.
  const [picked, setPicked] = useState<GameArea | null>(null);
  // The pin put down by a click, and the area it was put down in: a pin
  // belongs to its map, and is gone as soon as another map is shown.
  const [placed, setPlaced] = useState<(MapPoint & { areaId: string }) | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error", text: string } | null>(null);
  // Bumped to ask for the position again at once rather than at the next poll.
  const [refresh, setRefresh] = useState(0);
  const [filters, setFilters] = useState(savedFilters);
  // The NPC being spoken through, and what is typed for it to say. It stays
  // while the map shows somewhere else.
  const [speaker, setSpeaker] = useState<Pick<NPCHere, "id" | "resref" | "name"> | null>(null);
  const [draft, setDraft] = useState("");
  // The NPCs as they were when their picker was opened. Put in order again
  // every few seconds, they would move about under the pointer.
  const [listed, setListed] = useState<{ areaId: string, npcs: NPCHere[] } | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const confirmYesRef = useRef<HTMLButtonElement | null>(null);

  const name = view.name || "This character";

  useEffect(() => {
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    dialogRef.current?.querySelector<HTMLElement>(".ban-modal__cancel")?.focus();
    return () => prevFocusRef.current?.focus();
  }, []);

  useEffect(() => { if (confirming) confirmYesRef.current?.focus(); }, [confirming]);

  // The character's position, asked for now and then every few seconds. The
  // next ask is only scheduled once the last has come back, so a slow server
  // is never asked twice at once.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const ask = () => {
      fetch(`${API}/characters/${encodeURIComponent(view.pcid)}/location`, { cache: "no-store", headers: authHeaders(authToken) })
        .then((res) => readJson<CharacterLocation>(res))
        .then((data) => { if (!cancelled) { setWhere(data); setWhereError(null); } })
        .catch((err: Error) => { if (!cancelled) setWhereError(err.message); })
        .finally(() => { if (!cancelled) timer = setTimeout(ask, POLL_MS); });
    };
    ask();

    return () => { cancelled = true; clearTimeout(timer); };
  }, [view.pcid, authToken, refresh]);

  // Asked for each time the picker opens, so the instances and player counts
  // it lists are current. The server answers from a few seconds' cache.
  async function loadAreas(): Promise<GameArea[]> {
    try {
      const res = await fetch(`${API}/areas`, { cache: "no-store", headers: authHeaders(authToken) });
      const data = await readJson<{ areas: GameArea[] }>(res);
      setAreas(data.areas);
      setAreasError(null);
      return data.areas;
    } catch (err) {
      setAreasError((err as Error).message);
      return [];
    }
  }

  function showArea(area: GameArea) {
    setPicked(area);
    setConfirming(false);
    setNotice(null);
  }

  // The area the NPC being spoken through has gone to.
  async function showAreaById(id: string) {
    const area = (await loadAreas()).find((a) => a.id === id);
    if (area) showArea(area);
  }

  const own = where?.online ? where.area : null;
  const shown = picked ?? own;
  const onOwnMap = !!own && !!shown && own.id === shown.id;
  const here: MapPoint | null = where?.online && where.x !== undefined && where.y !== undefined ? { x: where.x, y: where.y } : null;
  const driving = where?.online ? where.driving : null;

  const target: MapPoint | null = placed && shown && placed.areaId === shown.id ? placed : null;

  const mapUrl = useMapUrl(shown?.map ?? null, authToken);

  // Everyone else in the area shown. When that cannot be had, the character's
  // own position still comes with the others around them.
  const people = usePeople(shown, filters.npcs, authToken);
  const others: PersonHere[] = people.pcs?.filter((p) => p.pcid !== view.pcid)
    ?? (onOwnMap && where?.online ? where.others ?? [] : []).map((o) => ({ ...o, pcid: "", driving: null }));
  const npcs = filters.npcs ? people.npcs : null;

  const counts: Record<Filter, number | null> = {
    players: others.filter((p) => !p.dm).length,
    dms: others.filter((p) => p.dm).length,
    npcs: npcs && npcs.length,
  };

  const from = onOwnMap ? here : null;
  const npcChoices = listed && listed.areaId === shown?.id ? listed.npcs : npcs && inOrder(npcs, from);

  function toggleFilter(key: Filter) {
    const next = { ...filters, [key]: !filters[key] };
    setFilters(next);
    saveFilters(next);
  }

  function speakThrough(npc: NPCHere) {
    setSpeaker({ id: npc.id, resref: npc.resref, name: npc.name });
  }

  // The focus was in what has just closed, and has to be somewhere in the
  // window for its keys to work.
  function stopSpeaking() {
    setSpeaker(null);
    setDraft("");
    dialogRef.current?.querySelector<HTMLElement>(".ban-modal__cancel")?.focus({ preventScroll: true });
  }

  function placeTarget(point: MapPoint) {
    if (!shown) return;
    setPlaced({ areaId: shown.id, x: clamp(point.x, shown.width * 10), y: clamp(point.y, shown.height * 10) });
    setConfirming(false);
    setNotice(null);
  }

  function handleMapClick(e: React.MouseEvent) {
    if (!shown || !mapRef.current) return;
    const box = mapRef.current.getBoundingClientRect();
    if (!box.width || !box.height) return;
    placeTarget({
      x: ((e.clientX - box.left) / box.width) * shown.width * 10,
      y: (1 - (e.clientY - box.top) / box.height) * shown.height * 10,
    });
  }

  // The keyboard's way of placing the pin: the arrows move it a metre at a
  // time, ten with Shift, starting from the character when they are on this
  // map and from the middle of it when they are not.
  function handleMapKeyDown(e: React.KeyboardEvent) {
    const step = e.shiftKey ? 10 : 1;
    const move: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step],
    };
    const delta = move[e.key];
    if (!delta || !shown) return;
    e.preventDefault();
    const from = target ?? (onOwnMap && here ? here : { x: shown.width * 5, y: shown.height * 5 });
    placeTarget({ x: from.x + delta[0], y: from.y + delta[1] });
  }

  async function teleport() {
    if (!shown || !target) return;
    setConfirming(false);
    setSending(true);
    setNotice(null);

    try {
      const res = await fetch(`${API}/characters/${encodeURIComponent(view.pcid)}/teleport`, {
        method: "POST",
        headers: { ...authHeaders(authToken), "Content-Type": "application/json" },
        body: JSON.stringify({ area: shown.id, resref: shown.resref, x: target.x, y: target.y }),
      });
      const result = await readJson<{ ok: boolean, walkable: boolean }>(res);

      setNotice({
        kind: "ok",
        text: `Sent ${name} to ${areaLabel(shown)}.`
          + (result.walkable ? "" : " That spot cannot be stood on, so the game has put them as near to it as it can."),
      });
      // Back to following them, and asked for again as the jump lands: at
      // once catches a move within the area, and a little later one into
      // another area, which waits on the player's client loading it.
      setPicked(null);
      setPlaced(null);
      setRefresh((n) => n + 1);
      setTimeout(() => setRefresh((n) => n + 1), 1500);
    } catch (err) {
      setNotice({ kind: "error", text: (err as Error).message });
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      // Out of the talk first, and not with a line half written.
      if (!speaker) onClose();
      else if (draft.trim() === "") stopSpeaking();
      return;
    }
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

  // ── What the status line says ─────────────────────────────────────────────

  let status: string;
  if (!where) status = whereError ? "" : `Finding ${name}…`;
  else if (!where.online) status = `${name} is not online.`;
  else if (!own) status = `${name} is between areas.`;
  else status = `${areaLabel(own)}${here ? ` · ${formatPoint(here)}` : ""}`;

  const dotClass = (p: MapPoint, kind: string) =>
    `location-map__dot location-dot--${kind}${shown && p.x > shown.width * 5 ? " location-map__dot--east" : ""}`;

  return (
    // A click that misses the window does not end a talk.
    <div className="ban-modal__overlay" onClick={speaker ? undefined : onClose}>
      <div
        className={`ban-modal location-modal${speaker ? " location-modal--speaking" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="location-modal-title"
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="location-modal__header">
          <div>
            <h2 className="ban-modal__title" id="location-modal-title">Location</h2>
            <p className="ban-modal__target location-modal__name">{view.name || "Unknown"}</p>
          </div>
          <div className="location-modal__badges">
            {where?.online && where.dead && <span className="location-modal__badge">Dead</span>}
            {driving && <span className="location-modal__badge">Possessing {driving}</span>}
          </div>
        </div>

        <p className="location-modal__status" role="status">
          <img className="location-modal__legend-pin" src={pinUrl} alt="" />
          {status}
        </p>
        {whereError && <p role="alert" className="location-modal__error">Error: {whereError}</p>}

        <div className="location-modal__body">
          <div className="location-modal__main">
            <div className="location-modal__pickers">
              <SearchPicker
                label="Show Another Area"
                placeholder="Search areas…"
                listLabel="Areas"
                noMatch="No area matches."
                items={areas}
                error={areasError}
                textOf={areaText}
                row={(area) => (
                  <>
                    <span className="search-picker__name">{areaLabel(area)}</span>
                    {!!area.players && <span className="search-picker__aside">{area.players} player{area.players === 1 ? "" : "s"}</span>}
                    <code className="search-picker__code">{area.resref}</code>
                  </>
                )}
                onOpen={loadAreas}
                onPick={showArea}
              />
              {filters.npcs && shown && !people.missing && (
                <SearchPicker
                  label="Speak Through an NPC"
                  placeholder="Click one on the map, or search…"
                  listLabel="NPCs"
                  noMatch={npcChoices?.length ? "No NPC matches." : "There are no NPCs here."}
                  items={npcChoices}
                  error={npcChoices ? null : people.error}
                  textOf={npcText}
                  row={(npc) => (
                    <>
                      <span className="search-picker__name">{npc.name}</span>
                      {npc.possessed && <span className="search-picker__aside">Possessed by a DM</span>}
                      <span className="search-picker__detail">{from ? `${Math.round(distance(npc, from))} m away` : formatPoint(npc)}</span>
                    </>
                  )}
                  onOpen={() => setListed(npcs && shown && { areaId: shown.id, npcs: inOrder(npcs, from) })}
                  onPick={speakThrough}
                />
              )}
            </div>

            {picked && !onOwnMap && (
              <p className="location-modal__viewing">
                <span>Showing {areaLabel(picked)}. {own ? `${name} is not here.` : ""}</span>
                <button className="location-modal__link" onClick={() => { setPicked(null); setConfirming(false); }}>Back to {name}</button>
              </p>
            )}

            {shown && (
              <div className="location-filters" role="group" aria-label="Show on the Map">
                {FILTERS.filter(({ key }) => key !== "npcs" || !people.missing).map(({ key, label, dot }) => (
                  <button
                    key={key}
                    type="button"
                    className={`location-filters__chip ${dot}${filters[key] ? " location-filters__chip--on" : ""}`}
                    aria-pressed={filters[key]}
                    onClick={() => toggleFilter(key)}
                  >
                    <span className="location-filters__key" aria-hidden="true" />
                    {label}
                    {counts[key] !== null && <>{" "}<span className="location-filters__count">{counts[key]}</span></>}
                  </button>
                ))}
              </div>
            )}

            {shown ? (
              <div className="location-modal__map-frame">
                <div
                  className={`location-map${shown.width <= 12 ? " location-map--small" : ""}`}
                  ref={mapRef}
                  role="application"
                  tabIndex={0}
                  aria-label={`Map of ${areaLabel(shown)}. Click to place a teleport target, or move it with the arrow keys.`}
                  style={{
                    aspectRatio: `${shown.width} / ${shown.height}`,
                    width: `min(100%, calc(var(--location-map-max-height) * ${shown.width / shown.height}))`,
                  }}
                  onClick={handleMapClick}
                  onKeyDown={handleMapKeyDown}
                >
                  {mapUrl
                    ? <img className="location-map__image" src={mapUrl} alt="" draggable={false} />
                    : (
                      // No image for this area (or not loaded yet): its 10m tile
                      // grid, which is still enough to place a pin by.
                      <div
                        className="location-map__grid"
                        style={{ backgroundSize: `${100 / shown.width}% ${100 / shown.height}%` }}
                      />
                    )}
                  {npcs?.map((npc) => (
                    // Out of the tab order, as there may be dozens: the picker is
                    // the keyboard's way to them.
                    <button
                      key={npc.id}
                      type="button"
                      tabIndex={-1}
                      className={`${dotClass(npc, "npc")}${npc.id === speaker?.id ? " location-map__dot--chosen" : ""}`}
                      style={mapPosition(npc, shown)}
                      onClick={(e) => { e.stopPropagation(); speakThrough(npc); }}
                    >
                      <span className="location-map__label">{npc.name}</span>
                    </button>
                  ))}
                  {others.filter((other) => filters[other.dm ? "dms" : "players"]).map((other, i) => (
                    <span key={other.pcid || i} className={dotClass(other, other.dm ? "dm" : "player")} style={mapPosition(other, shown)}>
                      <span className="location-map__label">{other.name}{other.driving && `, possessing ${other.driving}`}</span>
                    </span>
                  ))}
                  {onOwnMap && here && (
                    <img className="location-map__pin" src={pinUrl} style={mapPosition(here, shown)} alt={`${name} is here`} title={name} />
                  )}
                  {target && (
                    <img className="location-map__pin location-map__pin--target" src={pinTargetUrl} style={mapPosition(target, shown)} alt="Teleport target" />
                  )}
                </div>
              </div>
            ) : (
              where && <p className="location-modal__muted">Pick an area above to see its map.</p>
            )}

            {shown && !shown.map && <p className="location-modal__muted">There is no map of this area, only its grid of 10m tiles.</p>}

            <p className="location-modal__target">
              {target && shown
                ? <><img className="location-modal__legend-pin" src={pinTargetUrl} alt="" />Target: {areaLabel(shown)} · {formatPoint(target)}</>
                : shown ? "Click the map to choose where to send them." : ""}
            </p>

            {driving && (
              <p className="location-modal__muted">
                {name} is possessing {driving}, and cannot be moved until they are back in their own body.
              </p>
            )}
            {notice && (
              <p role={notice.kind === "error" ? "alert" : "status"} className={notice.kind === "error" ? "location-modal__error" : "location-modal__ok"}>
                {notice.text}
              </p>
            )}
          </div>

          {speaker && (
            <div className="location-modal__speak">
              <SpeakPanel
                key={speaker.id}
                npc={speaker}
                authToken={authToken}
                shownAreaId={shown?.id ?? null}
                draft={draft}
                onDraft={setDraft}
                channel={channel}
                onShowArea={showAreaById}
                onClose={stopSpeaking}
              />
            </div>
          )}
        </div>

        <div className="ban-modal__actions location-modal__actions">
          {confirming && target && shown && (
            <div className="cdkeys-confirm">
              <span className="cdkeys-confirm__label">Teleport {name}?</span>
              <button ref={confirmYesRef} className="cdkeys-confirm__yes" aria-label="Confirm teleport" onClick={teleport}>Yes</button>
              <button className="cdkeys-confirm__no" aria-label="Cancel teleport" onClick={() => setConfirming(false)}>No</button>
            </div>
          )}
          <button
            className="location-modal__teleport"
            disabled={!target || !shown || !where?.online || !!driving || sending || confirming}
            onClick={() => setConfirming(true)}
          >
            {sending ? "Teleporting…" : "Teleport Here"}
          </button>
          <button className="ban-modal__cancel" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

export default LocationModal;

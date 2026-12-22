import { Fragment, useLayoutEffect, useRef, useState } from "react";
import "./PlayerListItem.css";
import "./EavesdropPanel.css";
import NwnText from "./NwnText";
import { IconEar, IconX } from "./Icons";
import type { Eavesdrop, HeardLine } from "./useEavesdrop";

// What this DM is overhearing, docked along the bottom of every page while
// they are eavesdropping on anyone, and after it until they close it. Each line is
// drawn in the game's own colours, so it fades with distance and shows its
// emotes as it does for a DM eavesdropping in game.

const pad = (n: number) => String(n).padStart(2, "0");
const clock = (seconds: number) => {
  const d = new Date(seconds * 1000);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const HOW = { talk: "", whisper: "Whisper", shout: "Shout" } as const;

// Lines overheard through the same characters in the same area share one
// heading, given again only when either changes.
const heading = (line: HeardLine) => `Through ${line.through}${line.area ? ` in ${line.area}` : ""}`;

function EavesdropPanel({ eavesdrop }: { eavesdrop: Eavesdrop }) {
  const { listening, lines, received, ended, readError, changeError, stop, stopAll, clear } = eavesdrop;

  // How many lines had arrived when it was minimised, or null while open.
  const [minimisedAt, setMinimisedAt] = useState<number | null>(null);
  const open = minimisedAt === null;
  const unread = open ? 0 : received - minimisedAt;

  // The log follows the newest line, unless the DM has scrolled back up.
  const logRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const newest = lines[lines.length - 1]?.key;

  useLayoutEffect(() => {
    const log = logRef.current;
    if (log && following.current) log.scrollTop = log.scrollHeight;
  }, [newest, open]);

  function handleScroll() {
    const log = logRef.current;
    if (log) following.current = log.scrollHeight - log.scrollTop - log.clientHeight < 24;
  }

  if (listening.length === 0 && lines.length === 0 && !ended && !changeError) return null;

  return (
    <section className={`eavesdrop${open ? " eavesdrop--open" : ""}`} aria-labelledby="eavesdrop-title">
      <div className="eavesdrop__head">
        <h2 className="eavesdrop__title" id="eavesdrop-title"><IconEar /> Eavesdropping</h2>
        <ul className="eavesdrop__listening" aria-label="Eavesdropping On">
          {listening.map((who) => (
            <li key={who.pcid} className={`eavesdrop__who${who.online ? "" : " eavesdrop__who--offline"}`}
              title={who.online ? undefined : `${who.name} is not online. You will hear them again when they are.`}>
              {who.name}{!who.online && " (Offline)"}
              <button type="button" className="eavesdrop__stop" aria-label={`Stop eavesdropping on ${who.name}`}
                title={`Stop eavesdropping on ${who.name}`} onClick={() => stop(who.pcid)}><IconX /></button>
            </li>
          ))}
          {listening.length === 0 && <li className="eavesdrop__muted">No one</li>}
        </ul>
        {unread > 0 && <span className="eavesdrop__unread" role="status">{unread} new</span>}
        <div className="eavesdrop__controls">
          {listening.length > 1 && <button type="button" className="refresh-btn" onClick={stopAll}>Stop All</button>}
          {listening.length === 0 && (
            <button type="button" className="refresh-btn" title="Close this and clear what was overheard" onClick={clear}>Close</button>
          )}
          <button type="button" className="refresh-btn" aria-expanded={open} aria-controls="eavesdrop-log"
            onClick={() => { following.current = true; setMinimisedAt(open ? received : null); }}>
            {open ? "Minimise" : "Expand"}
          </button>
        </div>
      </div>

      {changeError && <p role="alert" className="eavesdrop__error">{changeError}</p>}
      {readError && listening.length > 0 && <p role="alert" className="eavesdrop__error">{readError} Trying again…</p>}
      {ended && <p role="status" className="eavesdrop__note">The game has restarted, which ended every eavesdrop. Start them again from Online Players.</p>}

      {/* Focusable, so that it can be scrolled from the keyboard. */}
      <div id="eavesdrop-log" className="eavesdrop__log" role="log" aria-label="Overheard" tabIndex={0} hidden={!open}
        ref={logRef} onScroll={handleScroll}>
        {lines.length === 0 && listening.length > 0 && <p className="eavesdrop__muted">Nothing overheard yet.</p>}
        {lines.map((line, i) => (
          <Fragment key={line.key}>
            {(i === 0 || heading(line) !== heading(lines[i - 1])) && <p className="eavesdrop__through">{heading(line)}</p>}
            <p className="eavesdrop__line">
              <time className="eavesdrop__time" dateTime={new Date(line.at * 1000).toISOString()}
                title={new Date(line.at * 1000).toLocaleString()}>{clock(line.at)}</time>
              <span>
                <b className="eavesdrop__speaker">{line.speaker}</b>
                {HOW[line.how] && <span className="eavesdrop__how"> ({HOW[line.how]})</span>}
                {": "}<NwnText text={line.text} />
              </span>
            </p>
          </Fragment>
        ))}
      </div>
    </section>
  );
}

export default EavesdropPanel;

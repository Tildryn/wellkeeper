import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Eavesdropped, EavesdropState, OverheardLine } from "./types";

// Eavesdropping from Wellkeeper: who this DM is listening to in game, and
// what has been said within their earshot, asked of the game through
// wkserver's /eavesdrop. The game does the listening, and holds what it hears
// until it is asked, so an eavesdrop goes on with the page closed and picks up
// from there when the DM is back. It ends when they stop it or the game
// restarts, as one placed in game does.

const API = import.meta.env.VITE_API_URL;

// How often the game is asked for new lines while listening to anyone, and
// how long to leave it after an ask that failed. Listening to nobody, it is
// asked once, at login, in case an eavesdrop was left running.
const POLL_MS = 2000;
const RETRY_MS = 10000;

// As many lines as the page holds on to, the same as the game keeps.
const MAX_LINES = 500;

// Line ids begin again when the game restarts, so the run is part of the key.
export type HeardLine = OverheardLine & { key: string };

export interface Eavesdrop {
  // False until the server has answered, and with a server too old to have
  // /eavesdrop, which leaves the buttons off the player list.
  available: boolean;
  listening: Eavesdropped[];
  lines: HeardLine[];
  // How many lines have arrived altogether, for counting the unread.
  received: number;
  // The game restarted, and took this DM's eavesdrops with it.
  ended: boolean;
  // Why the last ask for new lines failed, and why the last start or stop did.
  readError: string | null;
  changeError: string | null;
  start: (pcid: string) => void;
  stop: (pcid: string) => void;
  stopAll: () => void;
  // Put the transcript away.
  clear: () => void;
}

type State = Omit<Eavesdrop, "start" | "stop" | "stopAll" | "clear"> & { token: string | null };

const fresh = (token: string | null): State => ({
  token, available: false, listening: [], lines: [], received: 0, ended: false, readError: null, changeError: null,
});

class HttpError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

async function ask(token: string, path: string, method = "GET"): Promise<EavesdropState> {
  const res = await fetch(`${API}${path}`, { method, cache: "no-store", headers: { Authorization: `Bearer ${token}` } });
  const body = await res.json().catch(() => null);
  if (!res.ok || body === null) {
    throw new HttpError(typeof body?.error === "string" ? body.error : `Server error (${res.status}).`, res.status);
  }
  return body as EavesdropState;
}

export function useEavesdrop(authToken: string | null, enabled: boolean): Eavesdrop {
  const [state, setState] = useState<State>(() => fresh(authToken));

  // Logged out, or in as someone else: nothing of the last DM's is kept.
  if (state.token !== authToken) setState(fresh(authToken));

  // The last line the page has, and the run of the game it came from.
  const position = useRef({ token: authToken, run: "", after: 0 });

  // Counts the starts and stops, so that an answer from before one of them
  // does not put back who was being listened to then.
  const changes = useRef(0);

  // An answer that comes back after logging out is dropped.
  const update = useCallback((token: string, change: (prev: State) => State) => {
    setState((prev) => (prev.token === token ? change(prev) : prev));
  }, []);

  // Ask for what is new. Answers whether it worked.
  const read = useCallback(async (token: string): Promise<boolean> => {
    if (position.current.token !== token) position.current = { token, run: "", after: 0 };
    const asked = position.current;
    const changesThen = changes.current;

    let data: EavesdropState;
    try {
      data = await ask(token, `/eavesdrop?${new URLSearchParams({ run: asked.run, after: String(asked.after) })}`);
    } catch (err) {
      const missing = err instanceof HttpError && err.status === 404;
      update(token, (prev) => ({ ...prev, available: !missing, readError: missing ? null : (err as Error).message }));
      return false;
    }

    const at = position.current;
    if (at.token !== token) return false;

    const restarted = at.run !== "" && data.run !== at.run;
    // Two asks can overlap, so what the other one brought is left out.
    const lines = data.run === at.run ? data.lines.filter((line) => line.id > at.after) : data.lines;
    position.current = { token, run: data.run, after: lines[lines.length - 1]?.id ?? (data.run === at.run ? at.after : 0) };

    // At login with nobody being listened to, the game may still hold what an
    // eavesdrop stopped earlier had heard. That was put away then.
    const wanted = at.run === "" && data.listening.length === 0 ? [] : lines;
    const current = changes.current === changesThen;

    update(token, (prev) => ({
      ...prev,
      available: true,
      readError: null,
      listening: current ? data.listening : prev.listening,
      ended: data.listening.length > 0 ? false : prev.ended || (restarted && prev.listening.length > 0),
      lines: wanted.length === 0 ? prev.lines
        : [...prev.lines, ...wanted.map((line) => ({ ...line, key: `${data.run}:${line.id}` }))].slice(-MAX_LINES),
      received: prev.received + wanted.length,
    }));
    return true;
  }, [update]);

  const active = enabled && state.listening.length > 0;

  // Read at once, and then again and again while listening to anyone. It is
  // also read once more on stopping, for what was said since the last time.
  useEffect(() => {
    if (!enabled || !authToken) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      const worked = await read(authToken);
      if (!cancelled && active) timer = setTimeout(tick, worked ? POLL_MS : RETRY_MS);
    };
    tick();

    return () => { cancelled = true; clearTimeout(timer); };
  }, [enabled, authToken, active, read]);

  const change = useCallback(async (method: "POST" | "DELETE", path: string) => {
    if (!authToken) return;
    const mine = ++changes.current;
    try {
      const data = await ask(authToken, path, method);
      update(authToken, (prev) => ({
        ...prev,
        changeError: null,
        ended: false,
        listening: changes.current === mine ? data.listening : prev.listening,
      }));
    } catch (err) {
      update(authToken, (prev) => ({ ...prev, changeError: (err as Error).message }));
    }
  }, [authToken, update]);

  const start = useCallback((pcid: string) => { change("POST", `/characters/${encodeURIComponent(pcid)}/eavesdrop`); }, [change]);
  const stop = useCallback((pcid: string) => { change("DELETE", `/characters/${encodeURIComponent(pcid)}/eavesdrop`); }, [change]);
  const stopAll = useCallback(() => { change("DELETE", "/eavesdrop"); }, [change]);
  const clear = useCallback(() => {
    setState((prev) => ({ ...prev, lines: [], ended: false, changeError: null }));
  }, []);

  return useMemo(() => ({ ...state, start, stop, stopAll, clear }), [state, start, stop, stopAll, clear]);
}

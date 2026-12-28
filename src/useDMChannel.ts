import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { API, RequestError, authHeaders, readJson } from "./gameApi";
import type { DMChannelLine, DMChannelLines, ToldLine } from "./types";

// The game's DM channel, which players write to and DMs answer each other on,
// with DMs' shouts to everyone, from wkserver's /dm_channel; and a DM's own tells
// and shouts, sent from here. It is read for as long as a DM is logged in,
// whether or not they are eavesdropping on anyone.

// How often it is asked for what is new, and how long to leave it after an ask
// that failed.
const POLL_MS = 3000;
const RETRY_MS = 10000;

// As many lines, and as many of the DM's own tells, as the page holds on to.
const MAX_LINES = 500;

export interface DMChannel {
  // False until the server has answered, and with one too old to have it, which
  // also cannot send a tell or a shout.
  available: boolean;
  lines: DMChannelLine[];
  // How many lines have arrived since the page was opened, for counting the
  // unread. What was already said then is not among them.
  received: number;
  told: ToldLine[];
  // Why the last ask for new lines failed.
  error: string | null;
  // Both reject with the game's reason for refusing.
  tell: (pcid: string, name: string, text: string) => Promise<void>;
  shout: (text: string) => Promise<void>;
}

type State = Omit<DMChannel, "tell" | "shout"> & { token: string | null };

const fresh = (token: string | null): State => ({ token, available: false, lines: [], received: 0, told: [], error: null });

async function send<T>(token: string | null, path: string, text: string): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { ...authHeaders(token), "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  return readJson<T>(res);
}

export function useDMChannel(authToken: string | null, enabled: boolean): DMChannel {
  const [state, setState] = useState<State>(() => fresh(authToken));
  // Bumped to ask at once rather than at the next poll.
  const [asked, setAsked] = useState(0);

  // Logged out, or in as someone else: nothing of the last DM's is kept.
  if (state.token !== authToken) setState(fresh(authToken));

  // Up to where the page has read, or null before the first answer.
  const position = useRef<{ token: string | null, upto: number | null }>({ token: authToken, upto: null });

  // An answer that comes back after logging out is dropped.
  const update = useCallback((token: string, change: (prev: State) => State) => {
    setState((prev) => (prev.token === token ? change(prev) : prev));
  }, []);

  useEffect(() => {
    if (!enabled || !authToken) return;
    if (position.current.token !== authToken) position.current = { token: authToken, upto: null };
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const ask = () => {
      const { upto } = position.current;
      let wait: number | null = POLL_MS;

      fetch(`${API}/dm_channel${upto === null ? "" : `?after=${upto}`}`, { cache: "no-store", headers: authHeaders(authToken) })
        .then((res) => readJson<DMChannelLines>(res))
        .then((data) => {
          // One that a later ask has overtaken is dropped whole, and the later
          // one brings its lines again.
          if (cancelled) return;
          position.current = { token: authToken, upto: data.upto };
          update(authToken, (prev) => ({
            ...prev,
            available: true,
            error: null,
            lines: data.lines.length === 0 ? prev.lines : [...prev.lines, ...data.lines].slice(-MAX_LINES),
            received: upto === null ? prev.received : prev.received + data.lines.length,
          }));
        })
        .catch((err: Error) => {
          if (cancelled) return;
          const missing = err instanceof RequestError && err.status === 404;
          wait = missing ? null : RETRY_MS;
          update(authToken, (prev) => ({ ...prev, available: prev.available && !missing, error: missing ? null : err.message }));
        })
        .finally(() => { if (!cancelled && wait !== null) timer = setTimeout(ask, wait); });
    };
    ask();

    return () => { cancelled = true; clearTimeout(timer); };
  }, [enabled, authToken, asked, update]);

  const tell = useCallback(async (pcid: string, name: string, text: string) => {
    if (!authToken) return;
    const sent = await send<{ name: string, at: number }>(authToken, `/characters/${encodeURIComponent(pcid)}/tell`, text);
    update(authToken, (prev) => ({
      ...prev,
      told: [...prev.told, { key: `told:${crypto.randomUUID()}`, at: sent.at, pcid, name: sent.name || name, text }].slice(-MAX_LINES),
    }));
  }, [authToken, update]);

  const shout = useCallback(async (text: string) => {
    if (!authToken) return;
    await send(authToken, "/shout", text);
    // It comes back among the lines, so that is what shows it.
    setAsked((n) => n + 1);
  }, [authToken]);

  return useMemo(() => ({ ...state, tell, shout }), [state, tell, shout]);
}

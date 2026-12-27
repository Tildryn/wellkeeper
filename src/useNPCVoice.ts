import { useCallback, useEffect, useRef, useState } from "react";
import { API, authHeaders, readJson } from "./gameApi";
import type { HeardByNPC, HeardLine, HowSaid } from "./types";

// Speaking through an NPC, and hearing what it hears. The game listens for as
// long as it goes on being asked, and for three minutes after, so there is
// nothing to stop when the window closes, and an NPC gone back to in that time
// still has the conversation so far.

// How often the game is asked for new lines, and how long to leave it after an
// ask that failed.
const POLL_MS = 2000;
const RETRY_MS = 10000;

// As many lines as are held on to, the same as the game keeps.
const MAX_LINES = 500;

export interface NPCVoice {
  // How the NPC was when last asked about, or null until the first answer.
  now: Omit<HeardByNPC, "lines" | "run"> | null;
  lines: HeardLine[];
  // Why the last ask for new lines failed.
  error: string | null;
  // Rejects with the game's reason for refusing.
  say: (how: HowSaid, text: string) => Promise<void>;
}

export function useNPCVoice(id: string, resref: string, authToken: string | null): NPCVoice {
  const [now, setNow] = useState<NPCVoice["now"]>(null);
  const [lines, setLines] = useState<HeardLine[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Bumped to ask at once rather than at the next poll.
  const [asked, setAsked] = useState(0);

  // The last line there is here, and the run of the game it came from: line
  // ids begin again with each.
  const position = useRef({ run: "", after: 0 });

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const ask = () => {
      const { run, after } = position.current;
      let wait = POLL_MS;

      fetch(`${API}/npcs/${encodeURIComponent(id)}/heard?${new URLSearchParams({ resref, run, after: String(after) })}`,
        { cache: "no-store", headers: authHeaders(authToken) })
        .then((res) => readJson<HeardByNPC>(res))
        .then(({ lines: heard, run: runNow, ...rest }) => {
          // An answer that a later ask has overtaken is dropped whole, and the
          // later one brings its lines again.
          if (cancelled) return;
          position.current = { run: runNow, after: heard[heard.length - 1]?.id ?? (runNow === run ? after : 0) };
          setNow(rest);
          setError(null);
          if (heard.length > 0) {
            setLines((prev) => [...prev, ...heard.map((line) => ({ ...line, key: `${runNow}:${line.id}` }))].slice(-MAX_LINES));
          }
        })
        .catch((err: Error) => {
          wait = RETRY_MS;
          if (!cancelled) setError(err.message);
        })
        .finally(() => { if (!cancelled) timer = setTimeout(ask, wait); });
    };
    ask();

    return () => { cancelled = true; clearTimeout(timer); };
  }, [id, resref, authToken, asked]);

  const say = useCallback(async (how: HowSaid, text: string) => {
    const res = await fetch(`${API}/npcs/${encodeURIComponent(id)}/say`, {
      method: "POST",
      headers: { ...authHeaders(authToken), "Content-Type": "application/json" },
      body: JSON.stringify({ resref, how, text }),
    });
    await readJson(res);
    // What it said is among what it hears, so that is what shows it.
    setAsked((n) => n + 1);
  }, [id, resref, authToken]);

  return { now, lines, error, say };
}

import { useEffect, useState } from "react";
import { API, RequestError, authHeaders, readJson } from "./gameApi";
import type { GameArea, NPCHere, PeopleHere, PersonHere } from "./types";

// How often it is asked who is in the area, as often as the character's own
// position is.
const POLL_MS = 3000;

interface People {
  // Null until the game has answered, and for as long as it cannot.
  pcs: PersonHere[] | null;
  npcs: NPCHere[] | null;
  error: string | null;
  // The server is too old to say who is in an area.
  missing: boolean;
}

const NOBODY_YET: People = { pcs: null, npcs: null, error: null, missing: false };

// Everyone in an area, kept up to date. Its NPCs are asked for only when
// `npcs` is true, as there can be dozens of them and most looks at the map are
// for the players.
export function usePeople(area: GameArea | null, npcs: boolean, authToken: string | null): People {
  const [answer, setAnswer] = useState<{ areaId: string, people: People } | null>(null);

  // The area is a new object at every poll of the character, and is told apart
  // by these two.
  const areaId = area?.id;
  const resref = area?.resref;

  useEffect(() => {
    if (areaId === undefined || resref === undefined) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const ask = () => {
      let again = true;
      const query = new URLSearchParams({ resref, ...(npcs ? { npcs: "1" } : {}) });

      fetch(`${API}/areas/${encodeURIComponent(areaId)}/people?${query}`, { cache: "no-store", headers: authHeaders(authToken) })
        .then((res) => readJson<PeopleHere>(res))
        .then((data) => {
          if (!cancelled) setAnswer({ areaId, people: { pcs: data.pcs, npcs: npcs ? data.npcs : null, error: null, missing: false } });
        })
        .catch((err: Error) => {
          if (cancelled) return;
          again = !(err instanceof RequestError && err.status === 404);
          // Whoever was there last is left on the map, as the character is.
          setAnswer((prev) => ({
            areaId,
            people: { ...(prev?.areaId === areaId ? prev.people : NOBODY_YET), error: err.message, missing: !again },
          }));
        })
        .finally(() => { if (!cancelled && again) timer = setTimeout(ask, POLL_MS); });
    };
    ask();

    return () => { cancelled = true; clearTimeout(timer); };
  }, [areaId, resref, npcs, authToken]);

  return answer && answer.areaId === areaId ? answer.people : NOBODY_YET;
}

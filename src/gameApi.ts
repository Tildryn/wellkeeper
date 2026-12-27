// Asking wkserver, for the Location window and what is in it.

export const API = import.meta.env.VITE_API_URL;

export const authHeaders = (authToken: string | null) => ({ Authorization: `Bearer ${authToken ?? ""}` });

export class RequestError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

// The reply's JSON, or an error carrying the reason the server gave: the
// game's own refusals ("That character is not online.") come back in `error`
// and are written to be shown as they are.
export async function readJson<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new RequestError(typeof body?.error === "string" ? body.error : `Server error (${res.status}).`, res.status);
  return body as T;
}

/** A verification result tied to the signature it was checked for. */
export type Checked<T> = { signature: string; value: T };

/** The result to show: only when it was produced for the signature now in the input. */
export function shownFor<T>(checked: Checked<T> | null, current: string): T | null {
  return checked && checked.signature === current.trim() ? checked.value : null;
}

export type JsonResult<T> = { ok: true; body: T } | { ok: false; error: string };

/** fetch + JSON parse that never rejects: network and non-JSON failures become a retryable error. */
export async function fetchJson<T>(
  url: string,
  init: RequestInit | undefined,
  doFetch: typeof fetch = fetch,
): Promise<JsonResult<T>> {
  try {
    const res = await doFetch(url, init);
    return { ok: true, body: (await res.json()) as T };
  } catch {
    return { ok: false, error: "Could not reach the server. Check your connection and try again." };
  }
}

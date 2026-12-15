/** Parses a request body as a JSON object. Null, arrays, scalars and bad JSON give undefined (caller answers 400). */
export async function readJsonObject(req: {
  json(): Promise<unknown>;
}): Promise<Record<string, unknown> | undefined> {
  const body: unknown = await req.json().catch(() => undefined);
  return typeof body === "object" && body !== null && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : undefined;
}

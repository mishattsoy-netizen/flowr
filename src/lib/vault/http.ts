/** Tiny helpers so every /api/vault route handler looks the same. */

export function ok(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

export function fail(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

export const noVault = () => fail(503, 'no vault configured');

export function fromError(err: unknown): Response {
  const message = err instanceof Error ? err.message : String(err);
  if (/not found/i.test(message)) return fail(404, message);
  if (/invalid|required|escapes|already exists|unknown action/i.test(message)) return fail(400, message);
  return fail(500, message);
}

export async function readJson<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new Error('invalid JSON body');
  }
}

export type IdContext = { params: Promise<{ id: string }> };

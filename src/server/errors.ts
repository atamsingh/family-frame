/** An error whose message is meant for the person using the app. */
export class Problem extends Error {
  constructor(message: string, public status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 422 | 429 | 502 | 503 = 400) {
    super(message);
  }
}

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

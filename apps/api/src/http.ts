import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

/** Throws an HTTP error whose JSON body is `{ reason }`. */
export function fail(status: ContentfulStatusCode, reason: string): never {
  throw new HTTPException(status, { res: Response.json({ reason }, { status }) });
}

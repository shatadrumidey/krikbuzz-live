export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public headers: Record<string, string> = {}) {
    super(message);
  }
}
export const bad = (message: string) => new HttpError(400, "bad_request", message);
export const unauthorized = (message = "Sign in to do that.") => new HttpError(401, "unauthorized", message);
export const forbidden = (message = "You do not have permission to do that.") => new HttpError(403, "forbidden", message);
export const notFound = (message = "Not found.") => new HttpError(404, "not_found", message);

/** Stable error codes, so a screenshot of an error is enough to find the cause. Default comes from the HTTP status. */
const STATUS_CODES: Record<number, string> = {
  400: 'E_BAD_REQUEST',
  401: 'E_UNAUTHENTICATED',
  403: 'E_FORBIDDEN',
  404: 'E_NOT_FOUND',
  409: 'E_CONFLICT',
  415: 'E_BAD_CONTENT_TYPE',
  429: 'E_RATE_LIMITED',
  500: 'E_INTERNAL',
  502: 'E_UPSTREAM',
};
export const codeForStatus = (status: number): string => STATUS_CODES[status] ?? `E_HTTP_${status}`;

export class HttpError extends Error {
  public code: string;
  constructor(
    public status: number,
    message: string,
    code?: string,
  ) {
    super(message);
    this.code = code ?? codeForStatus(status);
  }
}

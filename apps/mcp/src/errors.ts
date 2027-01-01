/** A tool could not do its work. The text is for the caller, so it never contains details or secrets. */
export class ToolError extends Error {
  /** Set when GitHub asks us to slow down. */
  readonly retryAfterSeconds: number | undefined;
  /** True when a writing request may have worked although we got no clear answer. */
  readonly uncertain: boolean;

  constructor(
    message: string,
    options: { retryAfterSeconds?: number | undefined; uncertain?: boolean } = {},
  ) {
    super(message);
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.uncertain = options.uncertain ?? false;
  }
}

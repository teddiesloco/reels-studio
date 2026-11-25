// Reels Studio v2.0 — Structured Error Matrix (E-reels-studio-001..006)

export const ERROR_CODES = Object.freeze({
  TOOL_MISSING: 'E-reels-studio-001',
  SOURCE_INVALID: 'E-reels-studio-002',
  INPUT_INVALID: 'E-reels-studio-003',
  RENDER_FAILED: 'E-reels-studio-004',
  PATH_FORBIDDEN: 'E-reels-studio-005',
  NETWORK_OR_REMOTE: 'E-reels-studio-006',
});

const DEFAULT_EXIT_CODES = Object.freeze({
  'E-reels-studio-001': 2,
  'E-reels-studio-002': 2,
  'E-reels-studio-003': 2,
  'E-reels-studio-004': 1,
  'E-reels-studio-005': 2,
  'E-reels-studio-006': 1,
});

export class ReelsStudioError extends Error {
  constructor(code, message, options = {}) {
    super(message);
    this.name = 'ReelsStudioError';
    this.code = code || ERROR_CODES.RENDER_FAILED;
    this.exitCode = Number.isInteger(options.exitCode)
      ? options.exitCode
      : (DEFAULT_EXIT_CODES[this.code] ?? 1);
    this.hint = options.hint || '';
    if (options.detail !== undefined) {
      this.detail = options.detail;
    }
  }

  toJSON() {
    const out = {
      code: this.code,
      message: this.message,
      hint: this.hint,
    };
    if (this.detail !== undefined) {
      out.detail = this.detail;
    }
    return out;
  }
}

export function asReelsStudioError(err, fallbackCode = ERROR_CODES.RENDER_FAILED) {
  if (err instanceof ReelsStudioError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  return new ReelsStudioError(fallbackCode, msg);
}

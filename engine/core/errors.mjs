// AgentCut v2.0 — Structured Error Matrix (E-agentcut-v2-001..006)

export const ERROR_CODES = Object.freeze({
  TOOL_MISSING: 'E-agentcut-v2-001',
  SOURCE_INVALID: 'E-agentcut-v2-002',
  INPUT_INVALID: 'E-agentcut-v2-003',
  RENDER_FAILED: 'E-agentcut-v2-004',
  PATH_FORBIDDEN: 'E-agentcut-v2-005',
  NETWORK_OR_REMOTE: 'E-agentcut-v2-006',
});

const DEFAULT_EXIT_CODES = Object.freeze({
  'E-agentcut-v2-001': 2,
  'E-agentcut-v2-002': 2,
  'E-agentcut-v2-003': 2,
  'E-agentcut-v2-004': 1,
  'E-agentcut-v2-005': 2,
  'E-agentcut-v2-006': 1,
});

export class AgentCutError extends Error {
  constructor(code, message, options = {}) {
    super(message);
    this.name = 'AgentCutError';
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

export function asAgentCutError(err, fallbackCode = ERROR_CODES.RENDER_FAILED) {
  if (err instanceof AgentCutError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  return new AgentCutError(fallbackCode, msg);
}

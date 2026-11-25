"""AgentCut — Open-source Multi-Agent Video Production CLI (MIT)."""

from __future__ import annotations

__version__ = "0.1.0"


class AgentCutError(Exception):
    """Structured error carrying an SRS error code and CLI exit status."""

    def __init__(self, code: str, message: str, exit_code: int = 2, detail: str | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.exit_code = exit_code
        self.detail = detail

    def to_dict(self, command: str) -> dict[str, object]:
        payload: dict[str, object] = {
            "ok": False,
            "command": command,
            "error": self.code,
            "message": self.message,
        }
        if self.detail:
            payload["detail"] = self.detail[:600]
        return payload

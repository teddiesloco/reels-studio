"""Multi-agent skill installer (Claude Code, Codex, Antigravity, DSH) and remote VPS runner."""

from __future__ import annotations

import json
import shlex
import shutil
from pathlib import Path
from typing import Any

from . import AgentCutError
from .media import run_cmd, validate_ssh_host

SKILL_TARGETS: dict[str, list[str]] = {
    "claude": [".claude/skills/agentcut"],
    "codex": [".codex/skills/agentcut"],
    "antigravity": [".agents/skills/agentcut", ".gemini/skills/agentcut"],
    "dsh": [".dsh/skills/agentcut"],
}

ALLOWED_REMOTE_SUBCOMMANDS = frozenset(
    {
        "doctor",
        "probe",
        "ingest",
        "transcribe",
        "viral-score",
        "split-podcast",
        "broll",
        "voice",
        "sub",
        "compose",
        "remotion-init",
        "qc",
    }
)


def _skill_assets_dir() -> Path:
    here = Path(__file__).resolve().parent / "skill_assets"
    if not here.is_dir():
        raise AgentCutError("E-agentcut-core-005", f"Bundled skill assets missing at {here}", exit_code=2)
    return here


def _ensure_contained_non_symlink(path: Path, root: Path) -> None:
    """Reject symlinked path components and verify resolved path remains within root."""
    check = path
    while True:
        if check.is_symlink():
            raise AgentCutError(
                "E-agentcut-core-005",
                f"Refusing to traverse or write through symlink: {check}",
                exit_code=2,
            )
        if check == root or check == check.parent:
            break
        check = check.parent
    resolved = path.resolve()
    if not resolved.is_relative_to(root):
        raise AgentCutError(
            "E-agentcut-core-005",
            f"Destination {resolved} escapes allowed base directory {root}",
            exit_code=2,
        )


def install_skills(
    targets: list[str],
    base_home: Path | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Install AgentCut SKILL.md + PLAYBOOK.md into Claude Code, Codex, Antigravity, and/or DSH."""
    home = (base_home or Path.home()).expanduser().resolve()
    assets = _skill_assets_dir()
    files_to_copy = sorted(p for p in assets.iterdir() if p.is_file() and p.suffix == ".md")
    if not files_to_copy:
        raise AgentCutError("E-agentcut-core-005", "No skill markdown files found to install.", exit_code=2)

    expanded: list[str] = []
    for t in targets:
        key = t.strip().lower()
        if key == "all":
            expanded.extend(SKILL_TARGETS.keys())
        elif key in SKILL_TARGETS:
            expanded.append(key)
        else:
            raise AgentCutError(
                "E-agentcut-core-005",
                f"Unknown skill target '{t}'. Allowed: claude, codex, antigravity, dsh, all.",
                exit_code=2,
            )

    installed: list[dict[str, Any]] = []
    seen: set[Path] = set()
    for agent_name in dict.fromkeys(expanded):
        for rel in SKILL_TARGETS[agent_name]:
            raw_dest_dir = home / rel
            _ensure_contained_non_symlink(raw_dest_dir, home)
            dest_dir = raw_dest_dir.resolve()
            if dest_dir in seen:
                continue
            seen.add(dest_dir)
            copied: list[str] = []
            if not dry_run:
                try:
                    dest_dir.mkdir(parents=True, exist_ok=True)
                    for src_file in files_to_copy:
                        dst_file = dest_dir / src_file.name
                        _ensure_contained_non_symlink(dst_file, dest_dir)
                        shutil.copy2(src_file, dst_file)
                        copied.append(str(dst_file))
                except OSError as exc:
                    raise AgentCutError(
                        "E-agentcut-core-005",
                        f"Failed installing skill into {dest_dir}: {exc}",
                        exit_code=2,
                    ) from exc
            else:
                copied = [str(dest_dir / f.name) for f in files_to_copy]
            installed.append({"agent": agent_name, "dir": str(dest_dir), "files": copied, "dry_run": dry_run})

    return {
        "ok": True,
        "command": "install-skills",
        "dry_run": dry_run,
        "base_home": str(home),
        "installed": installed,
    }


def _build_safe_remote_command(remote_workdir: str, remote_cmd: str) -> str:
    """Parse remote_cmd into argv, validate subcommand allowlist, and shlex-quote every token."""
    try:
        tokens = shlex.split(remote_cmd)
    except ValueError as exc:
        raise AgentCutError("E-agentcut-core-003", f"Malformed --cmd string: {exc}", exit_code=2) from exc
    if not tokens or tokens[0] not in ALLOWED_REMOTE_SUBCOMMANDS:
        raise AgentCutError(
            "E-agentcut-core-003",
            f"Remote subcommand must start with one of {sorted(ALLOWED_REMOTE_SUBCOMMANDS)}",
            exit_code=2,
        )
    quoted_argv = " ".join(shlex.quote(tok) for tok in tokens)
    return f"cd {shlex.quote(remote_workdir)} && agentcut {quoted_argv}"


def run_remote(
    host: str,
    remote_cmd: str,
    upload_path: Path | None = None,
    pull_remote_path: str | None = None,
    pull_local_dir: Path | None = None,
    remote_workdir: str = "/tmp/agentcut-remote",
) -> dict[str, Any]:
    """Offload heavy AgentCut render/transcribe jobs to a remote Linux/VPS host over SSH/SCP."""
    ssh = shutil.which("ssh")
    scp = shutil.which("scp")
    if not ssh or not scp:
        raise AgentCutError("E-agentcut-core-006", "ssh and scp binaries are required for remote mode.", exit_code=1)
    safe_host = validate_ssh_host(host)
    full_remote = _build_safe_remote_command(remote_workdir, remote_cmd)

    mk = run_cmd(
        [ssh, "-o", "ConnectTimeout=8", "-o", "BatchMode=yes", "--", safe_host, f"mkdir -p -- {shlex.quote(remote_workdir)}"],
        timeout=20,
        timeout_error_code="E-agentcut-core-006",
    )
    if mk.returncode != 0:
        raise AgentCutError("E-agentcut-core-006", f"Cannot reach SSH host '{safe_host}'", exit_code=1, detail=mk.stderr)

    uploaded: str | None = None
    if upload_path is not None:
        up = upload_path.expanduser().resolve()
        if not up.exists():
            raise AgentCutError("E-agentcut-core-002", f"Upload path not found: {up}", exit_code=2)
        uproc = run_cmd(
            [scp, "-r", "-o", "ConnectTimeout=10", "-o", "BatchMode=yes", "--", str(up), f"{safe_host}:{remote_workdir}/"],
            timeout=300,
            timeout_error_code="E-agentcut-core-006",
        )
        if uproc.returncode != 0:
            raise AgentCutError("E-agentcut-core-006", "SCP upload failed.", exit_code=1, detail=uproc.stderr)
        uploaded = f"{remote_workdir}/{up.name}"

    rproc = run_cmd(
        [ssh, "-o", "ConnectTimeout=10", "-o", "BatchMode=yes", "--", safe_host, full_remote],
        timeout=600,
        timeout_error_code="E-agentcut-core-006",
    )
    if rproc.returncode != 0:
        raise AgentCutError("E-agentcut-core-006", "Remote agentcut command failed.", exit_code=1, detail=(rproc.stderr or rproc.stdout))

    pulled: str | None = None
    if pull_remote_path and pull_local_dir is not None:
        ldir = pull_local_dir.expanduser().resolve()
        try:
            ldir.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            raise AgentCutError("E-agentcut-core-005", f"Cannot create pull directory: {exc}", exit_code=2) from exc
        src_spec = pull_remote_path if pull_remote_path.startswith("/") else f"{remote_workdir}/{pull_remote_path}"
        pproc = run_cmd(
            [scp, "-r", "-o", "ConnectTimeout=10", "-o", "BatchMode=yes", "--", f"{safe_host}:{src_spec}", str(ldir) + "/"],
            timeout=300,
            timeout_error_code="E-agentcut-core-006",
        )
        if pproc.returncode != 0:
            raise AgentCutError("E-agentcut-core-006", "SCP pull failed.", exit_code=1, detail=pproc.stderr)
        pulled = str(ldir / Path(pull_remote_path).name)

    parsed_stdout: Any = rproc.stdout.strip()
    try:
        parsed_stdout = json.loads(parsed_stdout)
    except Exception:
        pass

    return {
        "ok": True,
        "command": "remote",
        "host": safe_host,
        "remote_workdir": remote_workdir,
        "uploaded": uploaded,
        "pulled": pulled,
        "remote_output": parsed_stdout,
    }

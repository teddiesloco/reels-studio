// Reels Studio v4.0 — Orphan Process Reaper & Human-Friendly Error Normalizer (MIT · Zero-Deps)

import { ERROR_CODES, ReelsStudioError } from './errors.mjs';
import { trimStderr } from './exec.mjs';
import { redactText } from './paths.mjs';

function scrubSecrets(text) {
  let out = redactText(String(text || ''));
  out = out.replace(/(\b(?:api[_-]?key|token|secret|password|authorization)\s*[:=]\s*)(["']?)([^\s"'&;,]{6,})\2/gi, '$1[REDACTED]');
  out = out.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [REDACTED]');
  out = out.replace(/\b(?:sk-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{16,})\b/g, '[REDACTED]');
  return out;
}

export function formatUserError(err) {
  const code = err instanceof ReelsStudioError ? err.code : ERROR_CODES.RENDER_FAILED;
  const rawMessage = scrubSecrets(err instanceof Error ? err.message : String(err || 'Unknown error'));
  const detailStderr = err?.detail?.stderr ? scrubSecrets(trimStderr(err.detail.stderr, 1200)) : '';
  const detailStdout = err?.detail?.stdout ? scrubSecrets(trimStderr(err.detail.stdout, 600)) : '';
  const stderrTail = scrubSecrets(trimStderr(detailStderr || rawMessage || detailStdout, 1200));
  const haystack = `${rawMessage}\n${detailStderr}`.toLowerCase();

  if (
    code === ERROR_CODES.TOOL_MISSING ||
    /\b(ffmpeg|ffprobe)\b.*(not found|enoent|missing)/i.test(haystack) ||
    /required media tools missing/i.test(haystack)
  ) {
    if (/python|playwright|vieneu|whisper|demucs/i.test(haystack)) {
      return {
        code: ERROR_CODES.TOOL_MISSING,
        error_user: 'Thiếu môi trường Python hoặc gói giọng đọc / AI cục bộ (VieNeu / Playwright).',
        fix_step: 'Chạy ./scripts/install.sh trong thư mục reels-studio hoặc kiểm tra lại bằng lệnh: reels doctor --pretty',
        stderr_tail: stderrTail,
        recoverable: true,
      };
    }
    return {
      code: ERROR_CODES.TOOL_MISSING,
      error_user: 'Máy chưa có công cụ FFmpeg / FFprobe để xử lý video và âm thanh.',
      fix_step: 'Cài FFmpeg trên macOS bằng: brew install ffmpeg (hoặc Windows: winget install Gyan.FFmpeg), sau đó bấm Làm mới.',
      stderr_tail: stderrTail,
      recoverable: true,
    };
  }

  if (/(api key|unauthorized|invalid_api_key|quota|rate limit|429|401|403)/i.test(haystack)) {
    return {
      code: ERROR_CODES.NETWORK_OR_REMOTE,
      error_user: 'API key chưa được cấu hình, đã hết hạn mức hoặc bị từ chối truy cập.',
      fix_step: 'Cập nhật lại khóa bằng lệnh: printf "%s" "$KEY" | reels keys set GEMINI_API_KEY (hoặc chuyển sang chế độ chạy cục bộ 0 key).',
      stderr_tail: stderrTail,
      recoverable: true,
    };
  }

  if (code === ERROR_CODES.PATH_FORBIDDEN || /symlink|traversal|overwrite source/i.test(haystack)) {
    return {
      code: ERROR_CODES.PATH_FORBIDDEN,
      error_user: 'Đường dẫn tệp không hợp lệ hoặc đang trỏ đè lên tệp gốc / liên kết ngoài dự án.',
      fix_step: 'Chọn đường dẫn xuất mới nằm trong thư mục dự án và khác tên tệp video nguồn.',
      stderr_tail: stderrTail,
      recoverable: true,
    };
  }

  if (code === ERROR_CODES.SOURCE_INVALID || /not found|enoent|no video stream|invalid data found/i.test(haystack)) {
    return {
      code: ERROR_CODES.SOURCE_INVALID,
      error_user: 'Không tìm thấy tệp nguồn hoặc tệp video/âm thanh bị hỏng định dạng.',
      fix_step: 'Kiểm tra lại tệp nguồn trong thư mục dự án và bảo đảm định dạng MP4/MOV/WAV đọc được bình thường.',
      stderr_tail: stderrTail,
      recoverable: true,
    };
  }

  if (/cancel|hủy|interrupted|sigterm|sigkill|timed out|timeout/i.test(haystack)) {
    return {
      code: ERROR_CODES.RENDER_FAILED,
      error_user: 'Tác vụ đã bị dừng giữa chừng hoặc quá thời gian xử lý cho phép.',
      fix_step: 'Thử chạy lại với đoạn video ngắn hơn hoặc kiểm tra mức tải CPU/RAM trên máy.',
      stderr_tail: stderrTail,
      recoverable: true,
    };
  }

  if (code === ERROR_CODES.INPUT_INVALID) {
    return {
      code: ERROR_CODES.INPUT_INVALID,
      error_user: `Tham số đầu vào chưa đúng: ${rawMessage.slice(0, 200)}`,
      fix_step: 'Kiểm tra lại thông số thời gian, tỷ lệ khung hình hoặc tệp đã chọn rồi chạy lại.',
      stderr_tail: stderrTail,
      recoverable: true,
    };
  }

  return {
    code,
    error_user: 'Quá trình xử lý video gặp sự cố kỹ thuật. Tệp gốc của bạn vẫn an toàn.',
    fix_step: 'Mở chi tiết nhật ký kỹ thuật bên dưới hoặc chạy reels doctor --pretty để kiểm tra môi trường.',
    stderr_tail: stderrTail,
    recoverable: true,
  };
}

export function isProcessAlive(pid) {
  const num = Number(pid);
  if (!Number.isInteger(num) || num <= 1 || num === process.pid) return false;
  try {
    process.kill(num, 0);
    return true;
  } catch (err) {
    if (err && err.code === 'EPERM') return true;
    return false;
  }
}

export async function terminatePid(pid, { graceMs = 250 } = {}) {
  const num = Number(pid);
  if (!Number.isInteger(num) || num <= 1 || num === process.pid) {
    return { pid: num, terminated: false, reason: 'invalid_or_self_pid' };
  }
  if (!isProcessAlive(num)) {
    return { pid: num, terminated: false, reason: 'already_exited' };
  }
  try {
    process.kill(num, 'SIGTERM');
  } catch (err) {
    if (err && err.code === 'ESRCH') {
      return { pid: num, terminated: false, reason: 'already_exited' };
    }
    return { pid: num, terminated: false, reason: err?.code || 'sigterm_failed' };
  }

  const deadline = Date.now() + Math.max(50, Number(graceMs) || 250);
  while (Date.now() < deadline) {
    if (!isProcessAlive(num)) {
      return { pid: num, terminated: true, signal: 'SIGTERM' };
    }
    await new Promise((r) => setTimeout(r, 30));
  }

  if (isProcessAlive(num)) {
    try {
      process.kill(num, 'SIGKILL');
      return { pid: num, terminated: true, signal: 'SIGKILL' };
    } catch {
      return { pid: num, terminated: !isProcessAlive(num), signal: 'SIGKILL' };
    }
  }
  return { pid: num, terminated: true, signal: 'SIGTERM' };
}

export function createOrphanReaper({ db = null } = {}) {
  const active = new Map();

  const extractPid = (childOrPid) => {
    if (typeof childOrPid === 'number') return childOrPid;
    if (childOrPid && typeof childOrPid === 'object' && Number.isInteger(childOrPid.pid)) {
      return childOrPid.pid;
    }
    return null;
  };

  return {
    registerChild(taskId, childOrPid, label = '') {
      const id = String(taskId || '');
      const pid = extractPid(childOrPid);
      if (!id || !Number.isInteger(pid) || pid <= 1) return null;
      const entry = {
        taskId: id,
        pid,
        child: typeof childOrPid === 'object' ? childOrPid : null,
        label: String(label || ''),
        registeredAt: new Date().toISOString(),
      };
      active.set(id, entry);
      if (db && typeof db.setTaskPid === 'function') {
        try {
          db.setTaskPid(id, pid);
        } catch {}
      }
      if (entry.child && typeof entry.child.once === 'function') {
        entry.child.once('exit', () => {
          if (active.get(id)?.pid === pid) {
            active.delete(id);
            if (db && typeof db.setTaskPid === 'function') {
              try {
                db.setTaskPid(id, null);
              } catch {}
            }
          }
        });
      }
      return entry;
    },

    unregisterChild(taskId) {
      const id = String(taskId || '');
      const existed = active.delete(id);
      if (db && typeof db.setTaskPid === 'function') {
        try {
          db.setTaskPid(id, null);
        } catch {}
      }
      return existed;
    },

    listActive() {
      return [...active.values()].map(({ taskId, pid, label, registeredAt }) => ({
        taskId,
        pid,
        label,
        registeredAt,
        alive: isProcessAlive(pid),
      }));
    },

    async cancelTask(taskId, reason = 'Người dùng đã hủy tác vụ') {
      const id = String(taskId || '');
      const tracked = active.get(id);
      const dbTask = db && typeof db.getRenderTask === 'function' ? db.getRenderTask(id) : null;
      const targetPid = tracked?.pid ?? dbTask?.pid ?? null;

      let killResult = null;
      if (Number.isInteger(targetPid) && targetPid > 1 && targetPid !== process.pid) {
        killResult = await terminatePid(targetPid);
      }
      active.delete(id);

      let updatedTask = null;
      if (db && typeof db.cancelRenderTask === 'function' && dbTask) {
        updatedTask = db.cancelRenderTask(id, reason);
      }
      return {
        canceled: Boolean(tracked || dbTask),
        taskId: id,
        killedPid: killResult?.terminated ? targetPid : null,
        killResult,
        task: updatedTask,
      };
    },

    async reapFromDb({
      markState = 'interrupted',
      reason = 'Phiên trước đã dừng đột ngột khi tác vụ đang chạy. Tiến trình cũ đã được thu dọn tự động.',
    } = {}) {
      if (!db || typeof db.recoverInterruptedTasks !== 'function') {
        return { recoveredCount: 0, reapedPids: [], tasks: [] };
      }
      const recovered = db.recoverInterruptedTasks({ targetState: markState, reason });
      const reapedPids = [];
      for (const task of recovered) {
        if (Number.isInteger(task.previous_pid) && task.previous_pid > 1 && task.previous_pid !== process.pid) {
          const res = await terminatePid(task.previous_pid);
          if (res.terminated) {
            reapedPids.push(task.previous_pid);
          }
        }
      }
      return {
        recoveredCount: recovered.length,
        reapedPids,
        tasks: recovered,
      };
    },

    async reapAllActive({
      reason = 'Workbench đã đóng trước khi tác vụ hoàn tất.',
      markState = 'interrupted',
    } = {}) {
      const entries = [...active.values()];
      active.clear();
      const reapedPids = [];
      for (const entry of entries) {
        const res = await terminatePid(entry.pid);
        if (res.terminated) reapedPids.push(entry.pid);
        if (db && typeof db.updateRenderTask === 'function') {
          try {
            db.updateRenderTask(entry.taskId, {
              state: markState,
              pid: null,
              error_user: reason,
            });
          } catch {}
        }
      }
      return { count: entries.length, reapedPids };
    },
  };
}

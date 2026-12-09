// Reels Studio v4.0.0 — Comprehensive Test Suite:
// reels.db (5 tables + WAL + crash recovery + soft delete + JSON fallback),
// ProcessorContract v1, hardware-profile, orphan-reaper, autoclip-vn + CapCut Draft,
// Workbench REST APIs + studio.html 3-Mode Quick Bar & UnifiedStatusBar,
// Launchers, .claude-plugin, .mcp.json, .gitignore & Zero-CJK verification.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  REQUIRED_TABLES,
  isNodeSqliteAvailable,
  openReelsDb,
} from '../engine/core/db.mjs';
import { ERROR_CODES, ReelsStudioError } from '../engine/core/errors.mjs';
import {
  detectHardwareProfile,
  recommendProfileForSpecs,
} from '../engine/core/hardware-profile.mjs';
import { createKernel, VERSION } from '../engine/core/kernel.mjs';
import {
  createOrphanReaper,
  formatUserError,
  isProcessAlive,
} from '../engine/core/orphan-reaper.mjs';
import {
  CONTRACT_VERSION,
  TRANSCRIPT_SCHEMA,
  createLocalProcessorAdapter,
  normalizeCanonicalTranscriptV1,
  reuseExistingTranscript,
  validateClipBatchRequest,
  validateIngestRequest,
} from '../engine/core/processor-contract.mjs';
import { createStudioServer } from '../engine/modules/workbench.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

let TMP_ROOT = '';

function makeSyntheticVideo(outPath) {
  const res = spawnSync(
    'ffmpeg',
    [
      '-hide_banner', '-nostats', '-y',
      '-f', 'lavfi', '-i', 'testsrc2=size=640x360:duration=4.2:rate=24',
      '-f', 'lavfi', '-i', 'sine=frequency=320:sample_rate=48000:duration=1.4',
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=1.2',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1.6',
      '-filter_complex',
      '[1:a]aformat=channel_layouts=stereo,volume=-10dB[a1];[2:a]aformat=channel_layouts=stereo[a2];[3:a]aformat=channel_layouts=stereo,volume=-10dB[a3];[a1][a2][a3]concat=n=3:v=0:a=1[aout]',
      '-map', '0:v', '-map', '[aout]',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-ar', '48000', '-ac', '2',
      outPath,
    ],
    { encoding: 'utf8', timeout: 30_000 },
  );
  assert.equal(res.status, 0, `ffmpeg synthetic video failed: ${res.stderr}`);
}

before(() => {
  TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-v4-test-'));
});

after(() => {
  if (TMP_ROOT && fs.existsSync(TMP_ROOT)) {
    fs.rmSync(TMP_ROOT, { recursive: true, force: true });
  }
});

describe('Reels Studio v4.0.0 — Suite 1: reels.db (5 Tables, WAL, Crash Recovery, Soft Delete & Atomic JSON Fallback)', () => {
  test('1. SQLite backend creates all 5 normalized tables with WAL + busy_timeout=5000, soft delete & crash recovery', () => {
    assert.equal(VERSION, '4.2.0');
    const dbFile = path.join(TMP_ROOT, 's1-reels.db');
    const db = openReelsDb({ dbPath: dbFile });
    try {
      if (isNodeSqliteAvailable()) {
        assert.equal(db.backend, 'sqlite');
        const pragmas = db.getPragmas();
        assert.equal(pragmas.journal_mode, 'wal');
        assert.equal(pragmas.busy_timeout, 5000);
        assert.equal(pragmas.foreign_keys, 1);
      }

      const tables = db.getTableNames();
      for (const t of REQUIRED_TABLES) {
        assert.ok(tables.includes(t), `Missing table ${t}`);
      }

      // Projects + soft delete + restore
      const prj = db.upsertProject({
        id: 'prj-vn-01',
        title: 'Chiến dịch Reels Quý 4',
        source_type: 'file',
        source_path: '/tmp/demo.mp4',
        duration_sec: 120.5,
        aspect: '9:16',
        status: 'ready',
      });
      assert.equal(prj.id, 'prj-vn-01');
      assert.equal(prj.deleted_at, null);

      const deleted = db.softDeleteProject('prj-vn-01');
      assert.ok(deleted.deleted_at);
      assert.equal(db.getProject('prj-vn-01'), null);
      assert.equal(db.listProjects().length, 0);
      assert.equal(db.listProjects({ includeDeleted: true }).length, 1);

      const restored = db.restoreProject('prj-vn-01');
      assert.equal(restored.deleted_at, null);
      assert.equal(db.listProjects().length, 1);

      // Media assets
      const asset = db.upsertMediaAsset({
        project_id: 'prj-vn-01',
        role: 'source',
        path: '/tmp/demo.mp4',
        size_bytes: 204800,
        sha256: 'abc123def456',
        meta: { fps: 30 },
      });
      assert.equal(asset.role, 'source');
      assert.equal(db.findMediaAssetBySha256('prj-vn-01', 'abc123def456')?.id, asset.id);

      // Transcript cache (CanonicalTranscript v1)
      const canonical = normalizeCanonicalTranscriptV1([
        { start: 0, end: 2.5, text: '3 sai lầm khiến video mất view ngay 2 giây đầu!' },
      ]);
      const cached = db.saveTranscriptCache({
        project_id: 'prj-vn-01',
        lang: 'vi',
        origin: 'existing_sub',
        canonical,
      });
      assert.equal(cached.canonical.schema, TRANSCRIPT_SCHEMA);
      assert.equal(db.getTranscriptCache('prj-vn-01', 'vi').canonical.segments.length, 1);

      // Clip jobs
      db.upsertClipJob({
        id: 'clip-a',
        project_id: 'prj-vn-01',
        collection_id: 'col-1',
        title: 'Hook 3 sai lầm',
        hook_score: 92.5,
        start_sec: 0,
        end_sec: 18.5,
        trim_start: 0.2,
        fit_mode: 'crop',
        caption_style: 'karaoke',
        status: 'done',
        output_mp4: '/tmp/clip-a.mp4',
        capcut_draft_dir: '/tmp/capcut-a',
      });
      const clips = db.listClipJobs('prj-vn-01');
      assert.equal(clips.length, 1);
      assert.equal(clips[0].hook_score, 92.5);
      assert.equal(clips[0].capcut_draft_dir, '/tmp/capcut-a');

      // Render task stuck in running before simulated crash
      db.createRenderTask({
        id: 'task-crash-1',
        project_id: 'prj-vn-01',
        job_type: 'autoclip-vn',
        payload: { file: 'demo.mp4' },
        state: 'running',
        progress_pct: 42,
        attempts: 1,
        pid: 999999,
      });
    } finally {
      db.close();
    }

    // Reopen DB -> verify persistence + crash recovery
    const db2 = openReelsDb({ dbPath: dbFile });
    try {
      const recovered = db2.recoverInterruptedTasks({ targetState: 'interrupted' });
      assert.equal(recovered.length, 1);
      assert.equal(recovered[0].id, 'task-crash-1');
      assert.equal(recovered[0].state, 'interrupted');
      assert.equal(recovered[0].previous_pid, 999999);

      const taskAfter = db2.getRenderTask('task-crash-1');
      assert.equal(taskAfter.state, 'interrupted');
      assert.equal(taskAfter.pid, null);
      assert.ok(taskAfter.error_user.includes('Phiên trước'));
    } finally {
      db2.close();
    }
  });

  test('2. Atomic JSON fallback supports identical 5-table persistence, soft delete & crash recovery + rejects symlink DB', () => {
    const jsonDbPath = path.join(TMP_ROOT, 'fallback-store.db');
    const fb = openReelsDb({ dbPath: jsonDbPath, forceJsonFallback: true });
    try {
      assert.equal(fb.backend, 'json-atomic');
      assert.deepEqual(fb.getTableNames(), [...REQUIRED_TABLES].sort());
      fb.upsertProject({ id: 'p-fb', title: 'Dự án JSON Fallback' });
      fb.createRenderTask({ id: 't-fb', project_id: 'p-fb', job_type: 'cut-silence', state: 'running', pid: 888888 });
      fb.softDeleteProject('p-fb');
      assert.equal(fb.listProjects().length, 0);
      assert.equal(fb.listProjects({ includeDeleted: true }).length, 1);
    } finally {
      fb.close();
    }

    const fb2 = openReelsDb({ dbPath: jsonDbPath, forceJsonFallback: true });
    try {
      const rec = fb2.recoverInterruptedTasks({ targetState: 'failed' });
      assert.equal(rec.length, 1);
      assert.equal(fb2.getRenderTask('t-fb').state, 'failed');
    } finally {
      fb2.close();
    }

    // Symlink guard on dbPath
    const target = path.join(TMP_ROOT, 'real-outside.db');
    const link = path.join(TMP_ROOT, 'sym-reels.db');
    fs.writeFileSync(target, '');
    fs.symlinkSync(target, link);
    assert.throws(
      () => openReelsDb({ dbPath: link }),
      (err) => err instanceof ReelsStudioError && err.code === ERROR_CODES.PATH_FORBIDDEN,
    );
  });
});

describe('Reels Studio v4.0.0 — Suite 2: ProcessorContract v1, Hardware Profile & Orphan Reaper', () => {
  test('3. ProcessorContract v1 validates requests, normalizes CanonicalTranscriptV1 & reuses existing subtitles before Whisper', async () => {
    const subDir = path.join(TMP_ROOT, 'contract-test');
    fs.mkdirSync(subDir, { recursive: true });
    const fakeVideo = path.join(subDir, 'bai-giang.mp4');
    const sidecarSrt = path.join(subDir, 'bai-giang.vi.srt');
    fs.writeFileSync(fakeVideo, 'fake-mp4-bytes');
    fs.writeFileSync(
      sidecarSrt,
      [
        '1',
        '00:00:00,000 --> 00:00:02,200',
        '3 bí mật tăng x3 lượt xem cho video ngắn tiếng Việt!',
        '',
        '2',
        '00:00:02,400 --> 00:00:04,500',
        'Đừng bao giờ bỏ qua 2 giây mở đầu đầy cảm xúc.',
        '',
      ].join('\n'),
      'utf8',
    );

    // Validation guards
    assert.throws(
      () => validateIngestRequest({ source_type: 'file', source_path: '../escape.mp4' }),
      (err) => err.code === ERROR_CODES.PATH_FORBIDDEN,
    );
    assert.throws(
      () => validateClipBatchRequest({ project_id: 'p1', clips: [{ start_sec: 10, end_sec: 5 }] }),
      (err) => err.code === ERROR_CODES.INPUT_INVALID,
    );

    const db = openReelsDb({ dbPath: ':memory:' });
    try {
      let whisperCalls = 0;
      const adapter = createLocalProcessorAdapter({
        db,
        whisperRunner: async () => {
          whisperCalls++;
          return [{ start: 0, end: 2, text: 'Fallback từ Whisper' }];
        },
      });

      // Sidecar .vi.srt exists -> must reuse WITHOUT invoking Whisper
      const ingest1 = await adapter.ingest({
        source_type: 'file',
        source_path: fakeVideo,
        aspect: '9:16',
        lang: 'vi',
      });
      assert.equal(ingest1.contract_version, CONTRACT_VERSION);
      assert.equal(ingest1.transcript_reused, true);
      assert.equal(ingest1.transcript_source, 'sidecar_subtitles');
      assert.equal(ingest1.whisper_invoked, false);
      assert.equal(whisperCalls, 0);
      assert.equal(ingest1.transcript.schema, TRANSCRIPT_SCHEMA);
      assert.equal(ingest1.transcript.segments.length, 2);
      assert.ok(ingest1.transcript.segments[0].words.length >= 6);
      assert.ok(ingest1.transcript.text.includes('tiếng Việt'));

      // Second call hits DB transcript_cache directly
      const reusedCache = reuseExistingTranscript({ db, projectId: ingest1.project.id, lang: 'vi' });
      assert.equal(reusedCache.reused, true);
      assert.equal(reusedCache.source, 'db_cache');

      // Video without subtitles -> invokes Whisper once, caches in DB, then reuses on next call
      const noSubVideo = path.join(subDir, 'no-sub.mp4');
      fs.writeFileSync(noSubVideo, 'no-sub-bytes');
      const ingest2 = await adapter.ingest({ source_type: 'file', source_path: noSubVideo, lang: 'vi' });
      assert.equal(ingest2.whisper_invoked, true);
      assert.equal(whisperCalls, 1);

      const ingest2Again = await adapter.ingest({ source_type: 'file', source_path: noSubVideo, lang: 'vi' });
      assert.equal(ingest2Again.transcript_reused, true);
      assert.equal(ingest2Again.transcript_source, 'db_cache');
      assert.equal(ingest2Again.whisper_invoked, false);
      assert.equal(whisperCalls, 1);
    } finally {
      db.close();
    }
  });

  test('4. hardware-profile detects live machine & recommends safe concurrency and codec across profiles', () => {
    const live = detectHardwareProfile({ probeFfmpeg: true });
    assert.ok(live.cpuCount >= 1);
    assert.ok(live.totalRamGb > 0);
    assert.ok([1, 2].includes(live.recommendedConcurrency));
    assert.ok(typeof live.videoCodec === 'string' && live.videoCodec.length > 0);
    assert.equal(live.ffmpegAvailable, true);

    const mac = recommendProfileForSpecs({
      platform: 'darwin',
      arch: 'arm64',
      cpuCount: 10,
      totalRamGb: 32,
      freeRamGb: 12,
      encoders: ['h264_videotoolbox', 'libx264'],
    });
    assert.equal(mac.appleSilicon, true);
    assert.equal(mac.metalSupported, true);
    assert.equal(mac.videoCodec, 'h264_videotoolbox');
    assert.equal(mac.recommendedConcurrency, 2);
    assert.equal(mac.recommendedGlBackend, 'metal');

    const lowRam = recommendProfileForSpecs({
      platform: 'linux',
      arch: 'x64',
      cpuCount: 2,
      totalRamGb: 4,
      freeRamGb: 1.2,
      encoders: ['libx264'],
    });
    assert.equal(lowRam.recommendedConcurrency, 1);
    assert.equal(lowRam.videoCodec, 'libx264');
    assert.equal(lowRam.recommendedGlBackend, 'llvmpipe');
    assert.equal(lowRam.tier, 'constrained');

    const nvenc = recommendProfileForSpecs({
      platform: 'linux',
      arch: 'x64',
      cpuCount: 12,
      totalRamGb: 24,
      freeRamGb: 10,
      encoders: ['h264_nvenc', 'libx264'],
    });
    assert.equal(nvenc.videoCodec, 'h264_nvenc');
    assert.equal(nvenc.hwAccel, 'cuda');
  });

  test('5. orphan-reaper tracks child PID in render_tasks, reaps lingering orphan process & formats human Vietnamese errors', async () => {
    const db = openReelsDb({ dbPath: ':memory:' });
    try {
      db.createRenderTask({ id: 'task-orphan-live', job_type: 'ffmpeg-clip', state: 'running' });
      const reaper = createOrphanReaper({ db });
      const sleeper = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      assert.ok(Number.isInteger(sleeper.pid) && sleeper.pid > 1);

      reaper.registerChild('task-orphan-live', sleeper, 'synthetic-ffmpeg');
      assert.equal(db.getRenderTask('task-orphan-live').pid, sleeper.pid);
      assert.equal(isProcessAlive(sleeper.pid), true);

      // Simulate restart recovery reaping orphan PID from reels.db
      const reaped = await reaper.reapFromDb({ markState: 'interrupted' });
      assert.equal(reaped.recoveredCount, 1);
      assert.ok(reaped.reapedPids.includes(sleeper.pid));
      assert.equal(isProcessAlive(sleeper.pid), false);
      assert.equal(db.getRenderTask('task-orphan-live').state, 'interrupted');
      assert.equal(db.getRenderTask('task-orphan-live').pid, null);

      // formatUserError separates human Vietnamese message + 1-step fix from technical stderr_tail
      const ffErr = formatUserError(
        new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'Required tool not found: ffmpeg'),
      );
      assert.ok(ffErr.error_user.includes('FFmpeg'));
      assert.ok(ffErr.fix_step.includes('brew install ffmpeg'));
      assert.ok(ffErr.stderr_tail.length > 0);

      const pyErr = formatUserError(
        new ReelsStudioError(ERROR_CODES.TOOL_MISSING, 'Python runtime missing vieneu package'),
      );
      assert.ok(pyErr.error_user.includes('Python'));
      assert.ok(pyErr.fix_step.includes('install.sh'));

      const syntheticSecret = ['sk', 'dummytest', '1234567890'].join('-');
      const keyErr = formatUserError(new Error(`HTTP 401 Unauthorized invalid_api_key token=${syntheticSecret}`));
      assert.ok(keyErr.error_user.includes('API key'));
      assert.ok(!keyErr.stderr_tail.includes(syntheticSecret), 'Secret must be redacted from stderr_tail');
    } finally {
      db.close();
    }
  });
});

describe('Reels Studio v4.0.0 — Suite 3: AutoClip VN + CapCut Draft, Workbench REST & 3-Mode UI', () => {
  test('6. autoclip-vn slices real video with sidecar Vietnamese subtitles, renders 9:16 clips, exports CapCut Draft & persists in reels.db', async () => {
    const kernel = await createKernel();
    assert.equal(kernel.version, '4.2.0');
    assert.equal(kernel.plugins.length, 40);
    assert.ok(kernel.commands.has('autoclip-vn'));
    assert.ok(kernel.mcpTools.some((t) => t.name === 'reels_autoclip_vn'));

    const workDir = path.join(TMP_ROOT, 'autoclip-real');
    fs.mkdirSync(workDir, { recursive: true });
    const srcVideo = path.join(workDir, 'podcast-viet.mp4');
    const srcSrt = path.join(workDir, 'podcast-viet.vi.srt');
    makeSyntheticVideo(srcVideo);
    fs.writeFileSync(
      srcSrt,
      [
        '1',
        '00:00:00,000 --> 00:00:01,400',
        '3 bí mật làm Reels triệu view không cần đội quay dựng!',
        '',
        '2',
        '00:00:02,600 --> 00:00:04,100',
        'Cách cắt khoảng lặng và xuất thẳng sang CapCut Desktop.',
        '',
      ].join('\n'),
      'utf8',
    );

    const outDir = path.join(workDir, 'out-clips');
    const res = await kernel.runCommand('autoclip-vn', [srcVideo], {
      'out-dir': outDir,
      top: '2',
      'clip-sec': '2',
      fit: 'crop',
      'caption-style': 'karaoke',
      capcut: true,
    });

    assert.equal(res.watermark, false);
    assert.equal(res.transcript_reused, true);
    assert.equal(res.transcript_source, 'sidecar_subtitles');
    assert.ok(res.silences_detected >= 1);
    assert.ok(res.clips.length >= 1);
    assert.equal(res.karaoke_preset.diacritics_safe, true);

    for (const c of res.clips) {
      assert.ok(c.hook_score >= 40 && c.hook_score <= 100);
      assert.ok(c.output_mp4 && fs.existsSync(c.output_mp4), `Missing rendered clip ${c.output_mp4}`);
      assert.ok(c.capcut_draft_dir && fs.existsSync(path.join(c.capcut_draft_dir, 'draft_content.json')));
      assert.ok(fs.existsSync(path.join(c.capcut_draft_dir, 'draft_meta_info.json')));
    }

    // Verify DB records directly via CLI subcommands
    const prjList = await kernel.runCommand('autoclip-vn', ['projects'], { db: res.db_path });
    assert.equal(prjList.projects.length, 1);
    const clipList = await kernel.runCommand('autoclip-vn', ['clips'], {
      project: res.project.id,
      db: res.db_path,
    });
    assert.equal(clipList.clips.length, res.clips.length);
  });

  test('7. Workbench persists render_tasks across restart, recovers crashed tasks, serves /api/projects, /clips, /tasks/:id/cancel & 3-Mode UI', async () => {
    const projDir = path.join(TMP_ROOT, 'workbench-v4');
    fs.mkdirSync(projDir, { recursive: true });
    const sampleVid = path.join(projDir, 'demo-long.mp4');
    makeSyntheticVideo(sampleVid);

    const kernel = await createKernel();

    // First run: seed a simulated crashed running task & clip job in reels.db, then close
    const studio1 = await createStudioServer({ projectDir: projDir, port: 0, kernel });
    const dbPath = studio1.db.dbPath;
    const defProjId = studio1.defaultProjectId;
    studio1.db.upsertClipJob({
      id: 'clip-wb-1',
      project_id: defProjId,
      title: 'Đoạn mở đầu giữ chân',
      hook_score: 88.5,
      start_sec: 0,
      end_sec: 3.5,
      status: 'done',
    });
    studio1.db.createRenderTask({
      id: 'task-crashed-prev',
      project_id: defProjId,
      job_type: 'autoclip-vn',
      state: 'running',
      progress_pct: 55,
      attempts: 1,
      pid: 999998,
    });
    await studio1.close();

    // Second run (restart): verifies crash recovery + all new REST APIs + studio.html v4 markers
    const studio2 = await createStudioServer({ projectDir: projDir, port: 0, kernel, dbPath });
    try {
      const base = `http://${studio2.host}:${studio2.port}`;
      const auth = { Authorization: `Bearer ${studio2.token}` };
      const authJson = { ...auth, 'Content-Type': 'application/json' };

      // Unauthenticated request to new endpoints must still return 401
      const unauth = await fetch(`${base}/api/projects`);
      assert.equal(unauth.status, 401);

      // Crash recovery on startup
      assert.equal(studio2.startupRecovery.recoveredCount, 1);
      const tasksRes = await fetch(`${base}/api/tasks`, { headers: auth });
      assert.equal(tasksRes.status, 200);
      const tasksData = await tasksRes.json();
      const recoveredTask = tasksData.tasks.find((t) => t.id === 'task-crashed-prev');
      assert.ok(recoveredTask);
      assert.equal(recoveredTask.state, 'interrupted');
      assert.ok(recoveredTask.error_user.includes('Phiên trước'));

      // GET /api/projects + POST /api/projects + GET /api/projects/:id/clips
      const prjRes = await fetch(`${base}/api/projects`, { headers: auth });
      assert.equal(prjRes.status, 200);
      const prjData = await prjRes.json();
      assert.ok(prjData.projects.some((p) => p.id === defProjId));

      const clipsRes = await fetch(`${base}/api/projects/${encodeURIComponent(defProjId)}/clips`, { headers: auth });
      assert.equal(clipsRes.status, 200);
      const clipsData = await clipsRes.json();
      assert.equal(clipsData.clips.length, 1);
      assert.equal(clipsData.clips[0].id, 'clip-wb-1');

      const createdRes = await fetch(`${base}/api/projects`, {
        method: 'POST',
        headers: authJson,
        body: JSON.stringify({ title: 'Dự án test xóa mềm', aspect: '9:16' }),
      });
      assert.equal(createdRes.status, 201);
      const createdPrj = (await createdRes.json()).project;
      const delRes = await fetch(`${base}/api/projects/${encodeURIComponent(createdPrj.id)}`, {
        method: 'DELETE',
        headers: auth,
      });
      assert.equal(delRes.status, 200);
      assert.ok((await delRes.json()).project.deleted_at);

      // POST /api/tasks/:id/cancel
      studio2.db.createRenderTask({
        id: 'task-to-cancel',
        project_id: defProjId,
        job_type: 'autoclip-vn',
        state: 'queued',
      });
      const cancelRes = await fetch(`${base}/api/tasks/task-to-cancel/cancel`, {
        method: 'POST',
        headers: authJson,
        body: JSON.stringify({ reason: 'Hủy để đổi preset' }),
      });
      assert.equal(cancelRes.status, 200);
      const cancelData = await cancelRes.json();
      assert.equal(cancelData.ok, true);
      assert.equal(cancelData.state, 'canceled');
      assert.equal(studio2.db.getRenderTask('task-to-cancel').state, 'canceled');

      // studio.html preserves legacy markers AND renders v4.0 3-Mode Quick Bar + UnifiedStatusBar
      const htmlRes = await fetch(`${base}/?token=${encodeURIComponent(studio2.token)}`);
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      for (const marker of [
        'data-testid="v4-task-quickbar"',
        'id="btn-mode-autoclip"',
        'id="btn-mode-vidub"',
        'id="btn-mode-prostudio"',
        'Cắt Clip Ngắn + CapCut Draft',
        'Thuyết Minh Tiếng Việt (VieNeu 48kHz)',
        'Xưởng Motion &amp; 3D (Pro Studio)',
        'data-testid="unified-status-bar"',
        'id="btn-cancel-active-task"',
        'data-testid="env-fix-card"',
        'data-testid="studio-gate-bar"',
        'data-testid="studio-video-player"',
        'data-testid="studio-qc-panel"',
        'data-testid="studio-comment-form"',
        'v3.0 · MIT Local',
      ]) {
        assert.ok(html.includes(marker), `studio.html missing marker: ${marker}`);
      }
    } finally {
      await studio2.close();
    }
  });
});

describe('Reels Studio v4.0.0 — Suite 4: Community Packaging, Launchers, .gitignore & Zero-CJK Audit', () => {
  test('8. package.json, launchers, .claude-plugin, .mcp.json, .gitignore & Zero-CJK compliance', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.version, '4.2.0');
    assert.equal(pkg.license, 'MIT');
    assert.equal(pkg.dependencies, undefined, 'Must remain zero runtime npm dependencies');

    // Launchers
    const macLauncher = path.join(REPO_ROOT, 'CHAY-REELS-STUDIO.command');
    const winLauncher = path.join(REPO_ROOT, 'CHAY-REELS-STUDIO.bat');
    assert.ok(fs.existsSync(macLauncher));
    assert.ok(fs.existsSync(winLauncher));
    if (process.platform !== 'win32') {
      assert.ok((fs.statSync(macLauncher).mode & 0o111) !== 0, 'CHAY-REELS-STUDIO.command must be executable');
    }
    assert.ok(fs.readFileSync(winLauncher, 'utf8').includes('chcp 65001'));

    // Claude Plugin & MCP config
    const pluginJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, '.claude-plugin', 'plugin.json'), 'utf8'));
    const marketJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, '.claude-plugin', 'marketplace.json'), 'utf8'));
    const mcpJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, '.mcp.json'), 'utf8'));
    assert.equal(pluginJson.version, '4.2.0');
    assert.equal(pluginJson.license, 'MIT');
    assert.equal(marketJson.plugins[0].version, '4.2.0');
    assert.equal(mcpJson.mcpServers['reels-studio'].command, 'node');
    assert.deepEqual(mcpJson.mcpServers['reels-studio'].args, ['./bin/reels-studio.mjs', 'mcp', 'serve']);

    // 6-Host Manifests (Codex, Antigravity, Cursor, OpenCode, VS Code)
    const codexPlugin = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, '.codex-plugin', 'plugin.json'), 'utf8'));
    assert.equal(codexPlugin.name, 'reels-studio');
    assert.equal(codexPlugin.version, '4.2.0');
    assert.equal(codexPlugin.license, 'MIT');
    assert.equal(codexPlugin.skills, './skills/reels-studio/SKILL.md');
    assert.equal(codexPlugin.mcpServers, './.mcp.json');

    const openaiYaml = fs.readFileSync(path.join(REPO_ROOT, 'agents', 'openai.yaml'), 'utf8');
    assert.ok(openaiYaml.includes('name: reels-studio') && openaiYaml.includes('version: "4.2.0"') && openaiYaml.includes('license: MIT'));

    const geminiExt = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'gemini-extension.json'), 'utf8'));
    assert.equal(geminiExt.name, 'reels-studio');
    assert.equal(geminiExt.version, '4.2.0');
    assert.equal(geminiExt.contextFileName, 'skills/reels-studio/SKILL.md');
    assert.equal(geminiExt.mcpServers['reels-studio'].command, 'node');
    assert.deepEqual(geminiExt.mcpServers['reels-studio'].args, ['./bin/reels-studio.mjs', 'mcp', 'serve']);

    const cursorMcp = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, '.cursor', 'mcp.json'), 'utf8'));
    assert.equal(cursorMcp.mcpServers['reels-studio'].command, 'node');
    assert.deepEqual(cursorMcp.mcpServers['reels-studio'].args, ['./bin/reels-studio.mjs', 'mcp', 'serve']);

    const cursorRule = fs.readFileSync(path.join(REPO_ROOT, '.cursor', 'rules', 'reels-studio.mdc'), 'utf8');
    assert.ok(cursorRule.startsWith('---\n') && cursorRule.includes('Giao Thức AI Co-Pilot') && cursorRule.includes('Bước 0') && cursorRule.includes('Chặng 5') && cursorRule.includes('doctor'));

    const opencodeJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'opencode.json'), 'utf8'));
    assert.equal(opencodeJson.mcp['reels-studio'].type, 'local');
    assert.deepEqual(opencodeJson.mcp['reels-studio'].command, ['node', './bin/reels-studio.mjs', 'mcp', 'serve']);
    assert.equal(opencodeJson.mcp['reels-studio'].enabled, true);

    const vscodeMcp = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, '.vscode', 'mcp.json'), 'utf8'));
    assert.equal(vscodeMcp.servers['reels-studio'].type, 'stdio');
    assert.equal(vscodeMcp.servers['reels-studio'].command, 'node');
    assert.ok(vscodeMcp.servers['reels-studio'].args[0].endsWith('bin/reels-studio.mjs'));
    assert.deepEqual(vscodeMcp.servers['reels-studio'].args.slice(1), ['mcp', 'serve']);

    // SKILL.md <= 4096 bytes & AI Co-Pilot protocol presence
    const skillPath = path.join(REPO_ROOT, 'skills', 'reels-studio', 'SKILL.md');
    const skillBytes = fs.statSync(skillPath).size;
    assert.ok(skillBytes > 0 && skillBytes <= 4096, `SKILL.md must be <= 4096 bytes, got ${skillBytes}`);
    const skillTxt = fs.readFileSync(skillPath, 'utf8');
    assert.ok(skillTxt.includes('Giao Thức AI Co-Pilot') && skillTxt.includes('Bước 0') && skillTxt.includes('Chặng 5') && skillTxt.includes('doctor'));

    const readmeTxt = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');
    assert.ok(readmeTxt.includes('Quick Start Tiếng Việt') && readmeTxt.includes('Giao Thức AI Co-Pilot'));
    for (const hostName of ['Claude Code', 'Codex', 'Antigravity', 'Cursor', 'OpenCode', 'VS Code']) {
      assert.ok(readmeTxt.includes(hostName), `README.md missing host guide: ${hostName}`);
    }
    assert.equal(pkg.scripts['install-hosts'], 'node scripts/install-hosts.mjs');

    // .gitignore excludes internal audits and SQLite runtime files
    const gitignore = fs.readFileSync(path.join(REPO_ROOT, '.gitignore'), 'utf8');
    for (const rule of [
      '.ai-sdlc/',
      'docs/COMPETITIVE-AUDIT-*.md',
      'docs/DEEP-RESEARCH-DIRECTOR3D-VPS-ERP-2026.md',
      '*.db',
      '*.db-wal',
      '*.db-shm',
      '__pycache__/',
    ]) {
      assert.ok(gitignore.includes(rule), `.gitignore missing rule: ${rule}`);
    }

    // Zero Chinese/Han characters across all new v4.0 & 6-host files
    const CJK_RE = /[\u4E00-\u9FFF\u3400-\u4DBF]/;
    const filesToAudit = [
      'engine/core/db.mjs',
      'engine/core/processor-contract.mjs',
      'engine/core/hardware-profile.mjs',
      'engine/core/orphan-reaper.mjs',
      'engine/modules/autoclip-vn.mjs',
      'engine/modules/env.mjs',
      'engine/modules/hosts.mjs',
      'scripts/install-hosts.mjs',
      'CHAY-REELS-STUDIO.command',
      'CHAY-REELS-STUDIO.bat',
      '.claude-plugin/plugin.json',
      '.claude-plugin/marketplace.json',
      '.codex-plugin/plugin.json',
      'agents/openai.yaml',
      'gemini-extension.json',
      '.cursor/mcp.json',
      '.cursor/rules/reels-studio.mdc',
      'opencode.json',
      '.vscode/mcp.json',
      '.mcp.json',
      'skills/reels-studio/SKILL.md',
      'README.md',
      'tests/v4-db-contract-ux.test.mjs',
    ];
    for (const rel of filesToAudit) {
      const content = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
      assert.equal(CJK_RE.test(content), false, `Unexpected Han character found in ${rel}`);
    }
  });

  test('9. doctor reports 6 tools with multi-OS install hints & install-hosts supports all 6 hosts (--dry-run + isolated merge)', () => {
    const binPath = path.join(REPO_ROOT, 'bin', 'reels-studio.mjs');
    const installerPath = path.join(REPO_ROOT, 'scripts', 'install-hosts.mjs');

    // 1. doctor --json structured checks + macOS/Windows/Linux install commands
    const docRes = spawnSync(process.execPath, [binPath, 'doctor', '--json'], { encoding: 'utf8', timeout: 20_000 });
    assert.equal(docRes.status, 0, `doctor failed: ${docRes.stderr || docRes.stdout}`);
    const docJson = JSON.parse(docRes.stdout);
    assert.equal(docJson.ok, true);
    assert.equal(docJson.ready, true);
    assert.deepEqual(
      docJson.checks.map((c) => c.id),
      ['node', 'ffmpeg', 'ffprobe', 'python3', 'whisper', 'vieneu'],
    );
    for (const c of docJson.checks) {
      assert.ok(typeof c.purpose_vi === 'string' && c.purpose_vi.length > 10, `doctor check ${c.id} missing purpose_vi`);
      assert.ok(typeof c.status_vi === 'string' && c.status_vi.length > 3, `doctor check ${c.id} missing status_vi`);
      assert.ok(c.install_commands.macos && c.install_commands.windows && c.install_commands.linux, `doctor check ${c.id} missing multi-OS install hints`);
    }

    // 2. CLI install-hosts --host all --dry-run (via bin/reels-studio.mjs & scripts/install-hosts.mjs)
    const cliDryRes = spawnSync(process.execPath, [binPath, 'install-hosts', '--host', 'all', '--dry-run'], { encoding: 'utf8', timeout: 20_000 });
    assert.equal(cliDryRes.status, 0, `CLI install-hosts dry-run failed: ${cliDryRes.stderr || cliDryRes.stdout}`);
    const cliDryJson = JSON.parse(cliDryRes.stdout);
    assert.equal(cliDryJson.ok, true);
    assert.equal(cliDryJson.dryRun, true);
    assert.deepEqual(cliDryJson.hosts, ['claude', 'codex', 'antigravity', 'cursor', 'opencode', 'vscode']);

    const scriptDryText = spawnSync(process.execPath, [installerPath, '--host', 'all', '--dry-run'], { encoding: 'utf8', timeout: 20_000 });
    assert.equal(scriptDryText.status, 0, scriptDryText.stderr);
    for (const snippet of [
      '~/.claude/skills/reels-studio/',
      '~/.codex/skills/reels-studio/',
      '~/.gemini/skills/reels-studio/',
      '~/.cursor/rules/reels-studio.mdc',
      '~/.config/opencode/opencode.json',
      '~/.vscode/mcp.json',
      '"mcpServers"',
      '"mcp"',
      '"servers"',
    ]) {
      assert.ok(scriptDryText.stdout.includes(snippet), `install-hosts dry-run output missing: ${snippet}`);
    }

    // 3. Isolated real merge test across all 6 hosts without clobbering existing user configs
    const tmpHostHome = fs.mkdtempSync(path.join(TMP_ROOT, 'reels-hosts-'));
    const dryIsolated = spawnSync(
      process.execPath,
      [installerPath, '--host', 'all', '--dry-run', '--json', '--base-home', tmpHostHome],
      { encoding: 'utf8', timeout: 20_000 },
    );
    assert.equal(dryIsolated.status, 0, dryIsolated.stderr);
    assert.equal(fs.readdirSync(tmpHostHome).length, 0, '--dry-run must not write any files');

    fs.writeFileSync(
      path.join(tmpHostHome, '.claude.json'),
      JSON.stringify({ theme: 'dark', mcpServers: { keep_claude: { command: 'node', args: ['a.js'] } } }, null, 2),
      'utf8',
    );
    fs.mkdirSync(path.join(tmpHostHome, '.codex'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpHostHome, '.codex', 'config.toml'),
      'model = "gpt-5"\n\n[mcp_servers.keep_codex]\ncommand = "echo"\nargs = ["ok"]\n',
      'utf8',
    );
    fs.mkdirSync(path.join(tmpHostHome, '.gemini', 'antigravity'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpHostHome, '.gemini', 'antigravity', 'mcp_config.json'),
      JSON.stringify({ mcpServers: { keep_ag: { command: 'node', args: ['b.js'] } } }, null, 2),
      'utf8',
    );
    fs.mkdirSync(path.join(tmpHostHome, '.cursor'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpHostHome, '.cursor', 'mcp.json'),
      JSON.stringify({ mcpServers: { keep_cursor: { command: 'node', args: ['c.js'] } } }, null, 2),
      'utf8',
    );
    fs.mkdirSync(path.join(tmpHostHome, '.config', 'opencode'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpHostHome, '.config', 'opencode', 'opencode.json'),
      JSON.stringify({ theme: 'system', mcp: { keep_oc: { type: 'local', command: ['echo', 'hi'], enabled: true } } }, null, 2),
      'utf8',
    );
    fs.mkdirSync(path.join(tmpHostHome, '.vscode'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpHostHome, '.vscode', 'mcp.json'),
      JSON.stringify({ servers: { keep_vs: { type: 'stdio', command: 'node', args: ['v.js'] } } }, null, 2),
      'utf8',
    );

    const appliedRes = spawnSync(
      process.execPath,
      [binPath, 'install-hosts', '--host', 'all', '--base-home', tmpHostHome],
      { encoding: 'utf8', timeout: 20_000 },
    );
    assert.equal(appliedRes.status, 0, `install-hosts apply failed: ${appliedRes.stderr || appliedRes.stdout}`);
    const appliedJson = JSON.parse(appliedRes.stdout);
    assert.equal(appliedJson.ok, true);
    assert.equal(appliedJson.results.length, 6);

    assert.ok(fs.existsSync(path.join(tmpHostHome, '.claude', 'skills', 'reels-studio', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(tmpHostHome, '.codex', 'skills', 'reels-studio', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(tmpHostHome, '.gemini', 'skills', 'reels-studio', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(tmpHostHome, '.cursor', 'rules', 'reels-studio.mdc')));
    assert.ok(fs.existsSync(path.join(tmpHostHome, '.config', 'opencode', 'skills', 'reels-studio', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(tmpHostHome, '.vscode', 'skills', 'reels-studio', 'SKILL.md')));

    const mClaude = JSON.parse(fs.readFileSync(path.join(tmpHostHome, '.claude.json'), 'utf8'));
    assert.equal(mClaude.theme, 'dark');
    assert.deepEqual(mClaude.mcpServers.keep_claude, { command: 'node', args: ['a.js'] });
    assert.equal(mClaude.mcpServers['reels-studio'].command, 'node');

    const mCodex = fs.readFileSync(path.join(tmpHostHome, '.codex', 'config.toml'), 'utf8');
    assert.ok(mCodex.includes('[mcp_servers.keep_codex]') && mCodex.includes('[mcp_servers.reels-studio]'));

    const mAg = JSON.parse(fs.readFileSync(path.join(tmpHostHome, '.gemini', 'antigravity', 'mcp_config.json'), 'utf8'));
    assert.deepEqual(mAg.mcpServers.keep_ag, { command: 'node', args: ['b.js'] });
    assert.equal(mAg.mcpServers['reels-studio'].command, 'node');

    const mCursor = JSON.parse(fs.readFileSync(path.join(tmpHostHome, '.cursor', 'mcp.json'), 'utf8'));
    assert.deepEqual(mCursor.mcpServers.keep_cursor, { command: 'node', args: ['c.js'] });
    assert.equal(mCursor.mcpServers['reels-studio'].command, 'node');

    const mOc = JSON.parse(fs.readFileSync(path.join(tmpHostHome, '.config', 'opencode', 'opencode.json'), 'utf8'));
    assert.equal(mOc.theme, 'system');
    assert.deepEqual(mOc.mcp.keep_oc, { type: 'local', command: ['echo', 'hi'], enabled: true });
    assert.equal(mOc.mcp['reels-studio'].type, 'local');
    assert.equal(mOc.mcp['reels-studio'].enabled, true);

    const mVs = JSON.parse(fs.readFileSync(path.join(tmpHostHome, '.vscode', 'mcp.json'), 'utf8'));
    assert.deepEqual(mVs.servers.keep_vs, { type: 'stdio', command: 'node', args: ['v.js'] });
    assert.equal(mVs.servers['reels-studio'].type, 'stdio');
    assert.equal(mVs.servers['reels-studio'].command, 'node');
  });
});

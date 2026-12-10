// omni-assemble: ghép clip Omni/AI đã có thành 9:16 (tất định, không gọi API)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildAss, buildFilterGraph, buildTimeline, normalizePlan } from '../engine/modules/omni-assemble.mjs';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'reels-studio.mjs');
let tmp;
const ff = (a) => spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...a], { encoding: 'utf8' });
const cli = (a) => {
  const r = spawnSync(process.execPath, [BIN, ...a], { cwd: tmp, encoding: 'utf8', env: { ...process.env, REELS_STUDIO_HOME: path.join(tmp, 'home') }, timeout: 120000 });
  let json = null;
  try { json = JSON.parse(r.stdout.trim()); } catch { /* không phải JSON */ }
  return { status: r.status, json, stdout: r.stdout };
};
const probe = (f) => JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', f], { encoding: 'utf8' }).stdout);

before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-asm-'));
  for (const n of [1, 2]) {
    ff(['-f', 'lavfi', '-i', 'testsrc2=size=720x1280:duration=4:rate=24', '-f', 'lavfi', '-i', `sine=frequency=${300 * n}:sample_rate=44100:duration=4`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path.join(tmp, `c${n}.mp4`)]);
  }
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=640x360:duration=2:rate=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(tmp, 'mute.mp4')]);
  ff(['-f', 'lavfi', '-i', 'sine=frequency=220:duration=3', path.join(tmp, 'vo.wav')]);
  ff(['-f', 'lavfi', '-i', 'sine=frequency=110:duration=2', path.join(tmp, 'bed.wav')]);
  fs.writeFileSync(path.join(tmp, 's.srt'), '1\n00:00:03,000 --> 00:00:05,000\nChào các bạn\n');
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('omni-assemble (đơn vị)', () => {
  test('normalizePlan từ chối plan không có clip hoặc cắt sai', () => {
    assert.throws(() => normalizePlan({}), /ít nhất 1 clip/);
    assert.throws(() => normalizePlan({ clips: [{ file: 'a.mp4', start: 3, end: 2 }] }), /end phải lớn hơn start/);
  });
  test('buildTimeline cộng đúng hook + clip cắt + thẻ kết', () => {
    const plan = normalizePlan({ hook: 'H', hook_sec: 2, clips: [{ file: 'a', start: 1, end: 5 }, 'b'], end_card: { title: 'T', sec: 3 } });
    const t = buildTimeline(plan, [10, 6]);
    assert.equal(t.duration, 2 + 4 + 6 + 3);
    assert.deepEqual(t.segments.map((s) => s.kind), ['card', 'clip', 'clip', 'card']);
    assert.equal(t.segments[2].at, 6);
  });
  test('buildTimeline báo lỗi khi start vượt độ dài clip', () => {
    assert.throws(() => buildTimeline(normalizePlan({ clips: [{ file: 'a', start: 9 }] }), [4]), /đoạn cắt rỗng/);
  });
  test('buildAss có thẻ hook vàng, thẻ kết và phụ đề', () => {
    const plan = normalizePlan({ hook: 'Điều gì sẽ xảy ra', clips: [{ file: 'a', caption: 'Cảnh 1' }], end_card: { title: 'HẸN GẶP BẠN', lines: ['20h00'] } });
    const ass = buildAss(buildTimeline(plan, [4]), [{ start: 3, end: 4, text: 'Xin chào' }]);
    assert.match(ass, /Style: Hook,.*&H0000C8FF/);
    assert.match(ass, /Hook,,0,0,0,,.*Điều gì sẽ xảy ra/);
    assert.match(ass, /EndTitle,,0,0,0,,.*HẸN GẶP BẠN/);
    assert.match(ass, /Cảnh 1/);
    assert.match(ass, /Xin chào/);
  });
  test('buildFilterGraph: clip không tiếng được thay bằng im lặng, có voice+nhạc thì có sidechain', () => {
    const plan = normalizePlan({ clips: ['a', 'b'] });
    const t = buildTimeline(plan, [4, 4]);
    const g = buildFilterGraph(plan, t, { hasAudio: [true, false], hasVoice: true, hasMusic: true, firstExtraInput: 2 });
    const txt = g.filters.join(';');
    assert.match(txt, /concat=n=2:v=1:a=1/);
    assert.match(txt, /anullsrc/);
    assert.match(txt, /asplit=3/);
    assert.match(txt, /\[2:a\]/);
    assert.match(txt, /\[3:a\]/);
    assert.match(txt, /loudnorm=I=-14/);
  });
});

describe('omni-assemble (chạy thật FFmpeg)', () => {
  test('dry-run không ghi file', () => {
    const r = cli(['omni-assemble', '--clips', 'c1.mp4,c2.mp4', '--hook', 'Hook', '--out', 'dry.mp4', '--dry-run']);
    assert.equal(r.status, 0, r.stdout);
    assert.equal(r.json.dry_run, true);
    assert.equal(r.json.calls_ai_api, false);
    assert.equal(fs.existsSync(path.join(tmp, 'dry.mp4')), false);
  });
  test('ghép đủ hook + 2 clip + voice + nhạc + phụ đề + thẻ kết ra 1080x1920 có tiếng, đúng độ dài', () => {
    const r = cli(['omni-assemble', '--clips', 'c1.mp4,c2.mp4', '--hook', 'Điều gì sẽ xảy ra nếu như...', '--end-title', 'TỐI NAY, HẸN GẶP BẠN!', '--end-lines', 'online zoom|20h00', '--subs', 's.srt', '--voiceover', 'vo.wav', '--music', 'bed.wav', '--out', 'full.mp4']);
    assert.equal(r.status, 0, r.stdout);
    const p = probe(path.join(tmp, 'full.mp4'));
    const v = p.streams.find((s) => s.codec_type === 'video');
    assert.equal(v.width, 1080);
    assert.equal(v.height, 1920);
    assert.ok(p.streams.some((s) => s.codec_type === 'audio'));
    assert.ok(Math.abs(Number(p.format.duration) - 13.5) < 0.3, `duration ${p.format.duration}`);
  });
  test('clip không có tiếng vẫn ghép được và cắt start/end đúng', () => {
    fs.writeFileSync(path.join(tmp, 'plan.json'), JSON.stringify({ clips: [{ file: 'mute.mp4', start: 0.5, end: 1.5 }, { file: 'c1.mp4', end: 2 }] }));
    const r = cli(['omni-assemble', '--plan', 'plan.json', '--out', 'plan-out.mp4']);
    assert.equal(r.status, 0, r.stdout);
    const p = probe(path.join(tmp, 'plan-out.mp4'));
    assert.ok(Math.abs(Number(p.format.duration) - 3) < 0.3, `duration ${p.format.duration}`);
  });
  test('không cho ghi đè file nguồn và báo lỗi khi thiếu clip', () => {
    assert.equal(cli(['omni-assemble', '--clips', 'c1.mp4', '--out', 'c1.mp4']).status, 2);
    const miss = cli(['omni-assemble', '--clips', 'khong-co.mp4', '--out', 'x.mp4']);
    assert.notEqual(miss.status, 0);
    const audioOnly = cli(['omni-assemble', '--clips', 'vo.wav', '--out', 'y.mp4']);
    assert.equal(audioOnly.status, 2);
    assert.match(audioOnly.stdout, /không có hình/);
    assert.equal(miss.json?.ok, false);
  });
});

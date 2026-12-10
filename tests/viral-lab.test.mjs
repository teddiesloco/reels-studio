// Reels Studio v3.1 — Viral Lab tests (kế hoạch, sổ đo, báo cáo, brand-check)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildPlan, buildReport, lintText, scoreRecords } from '../engine/modules/viral-lab.mjs';

const BIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'reels-studio.mjs');
let TMP;
const cli = (args) => {
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd: TMP, encoding: 'utf8', env: { ...process.env, REELS_STUDIO_HOME: path.join(TMP, 'home') } });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch {}
  return { status: r.status, json, stderr: r.stderr };
};

before(() => { TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'viral-lab-')); });
after(() => { fs.rmSync(TMP, { recursive: true, force: true }); });

describe('viral-lab', () => {
  test('plan tất định: cùng chủ đề → cùng ma trận; hook ≤12 từ; nháp đủ 4 kênh', () => {
    const a = buildPlan({ topic: 'Trợ lý AI trả lời khách', pain: 'trả lời khách' });
    const b = buildPlan({ topic: 'Trợ lý AI trả lời khách', pain: 'trả lời khách' });
    assert.deepEqual(a.variants.map((v) => v.hook), b.variants.map((v) => v.hook));
    assert.equal(a.variants.length, 9);
    assert.ok(a.variants.every((v) => v.hook_ok_12_words), a.variants.filter((v) => !v.hook_ok_12_words).map((v) => v.hook).join(' | '));
    assert.ok(a.variants.every((v) => v.drafts.length === 4 && v.drafts.every((d) => d.status === 'NHAP-CHO-ANH-DUYET')));
    assert.throws(() => buildPlan({ topic: '' }));
    assert.throws(() => buildPlan({ topic: 'x', channels: ['myspace'] }));
  });

  test('chấm điểm: gộp theo lượt xem, lead mặc định 0 (bán hàng tính sau)', () => {
    const r = [{ views: 1000, hold3s: 0.5, avg_watch_pct: 0.4, shares: 10, leads: 50 }];
    assert.equal(scoreRecords(r, 0).score, scoreRecords([{ ...r[0], leads: 0 }], 0).score);
    assert.ok(scoreRecords(r, 10).score > scoreRecords(r, 0).score);
  });

  test('báo cáo: thiếu dữ liệu → chưa kết luận; đủ và hơn ngưỡng → có người thắng; sát nhau → chưa phân thắng bại', () => {
    const exp = buildPlan({ topic: 'AI agent', pain: 'trả lời khách' });
    exp.records = [{ variant: 'V001', channel: 'tiktok', views: 5000, hold3s: 0.7, avg_watch_pct: 0.5, shares: 60 }];
    assert.equal(buildReport(exp).verdict.status, 'CHUA-DU-DU-LIEU');
    exp.records.push({ variant: 'V002', channel: 'tiktok', views: 4000, hold3s: 0.4, avg_watch_pct: 0.3, shares: 2 });
    const rep = buildReport(exp);
    assert.equal(rep.verdict.status, 'CO-NGUOI-THANG');
    assert.equal(rep.verdict.winner, 'V001');
    exp.records[1] = { variant: 'V002', channel: 'tiktok', views: 5000, hold3s: 0.7, avg_watch_pct: 0.5, shares: 60 };
    assert.equal(buildReport(exp).verdict.status, 'CHUA-PHAN-THANG-BAI');
  });

  test('brand lint: chặn văn mẫu AI/hứa thu nhập/rò .vn kênh global; cảnh báo giá', () => {
    assert.equal(lintText('Hãy cùng tìm hiểu cách kiếm 50 triệu/tháng').ok, false);
    assert.equal(lintText('Xem thêm tại agentsea.vn', { channel: 'github' }).ok, false);
    assert.equal(lintText('Xem thêm tại agentsea.vn', { channel: 'tiktok' }).ok, true);
    assert.ok(lintText('Gói chỉ 990k').findings.some((f) => f.rule === 'price'));
    assert.equal(lintText('Chủ shop tiết kiệm 2 giờ mỗi ngày nhờ trợ lý trả lời khách').ok, true);
  });

  test('CLI vòng đầy đủ: plan → record → report --next-out; từ chối kênh/biến thể sai', () => {
    const e = path.join(TMP, 'e.json');
    assert.equal(cli(['viral-plan', '--topic', 'Trợ lý AI', '--out', e]).json.variants, 9);
    assert.equal(cli(['viral-record', '--exp', e, '--variant', 'V001', '--channel', 'tiktok', '--views', '5000', '--hold3s', '0.7']).json.ok, true);
    assert.equal(cli(['viral-record', '--exp', e, '--variant', 'V999', '--channel', 'tiktok', '--views', '1']).status, 2);
    assert.equal(cli(['viral-record', '--exp', e, '--variant', 'V001', '--channel', 'x', '--views', '1']).status, 2);
    assert.equal(cli(['viral-record', '--exp', e, '--variant', 'V002', '--channel', 'tiktok', '--views', '4000', '--hold3s', '0.3']).json.ok, true);
    const rep = cli(['viral-report', '--exp', e, '--next-out', path.join(TMP, 'r2.json')]);
    assert.equal(rep.json.verdict.status, 'CO-NGUOI-THANG');
    const r2 = JSON.parse(fs.readFileSync(path.join(TMP, 'r2.json'), 'utf8'));
    assert.equal(r2.round, 2);
    assert.ok(r2.variants.some((v) => v.role === 'khai-thac') && r2.variants.some((v) => v.role === 'tham-do'));
  });

  test('brand-check video: đạt 1080x1920/30fps/có tiếng; trượt khi sai khung', () => {
    const ok = path.join(TMP, 'ok.mp4');
    const bad = path.join(TMP, 'bad.mp4');
    const mk = (out, size) => spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', `color=c=black:s=${size}:r=30:d=8`, '-f', 'lavfi', '-i', 'sine=d=8', '-shortest', '-pix_fmt', 'yuv420p', out]);
    assert.equal(mk(ok, '1080x1920').status, 0);
    assert.equal(mk(bad, '640x360').status, 0);
    assert.equal(cli(['brand-check', '--video', ok]).json.ok, true);
    assert.equal(cli(['brand-check', '--video', bad]).json.ok, false);
  });
});

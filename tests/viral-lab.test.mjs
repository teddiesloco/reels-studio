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
  test('plan tất định: cùng chủ đề → cùng ma trận; hook ≤12 từ; nháp đủ 6 kênh', () => {
    const a = buildPlan({ topic: 'Trợ lý AI trả lời khách', pain: 'trả lời khách' });
    const b = buildPlan({ topic: 'Trợ lý AI trả lời khách', pain: 'trả lời khách' });
    assert.deepEqual(a.variants.map((v) => v.hook), b.variants.map((v) => v.hook));
    assert.equal(a.variants.length, 9);
    assert.ok(a.variants.every((v) => v.hook_ok_12_words), a.variants.filter((v) => !v.hook_ok_12_words).map((v) => v.hook).join(' | '));
    assert.ok(a.variants.every((v) => v.drafts.length === 6 && v.drafts.every((d) => d.status === 'NHAP-CHO-ANH-DUYET')));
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

import { buildCalendar, filterTrends, parseChain, runFallbackChain } from '../engine/modules/viral-lab.mjs';
import { decodeImageResponse, isGeminiNativeImageModel, resolveImageEndpoint } from '../engine/modules/ai-gen.mjs';

describe('viral-lab: yêu cầu DAVINCI #3-#6, #14', () => {
  test('lịch xoay đủ 3 mẫu, đúng số slot, tất định', () => {
    const c = buildCalendar({ days: 7, perDay: 3 });
    assert.equal(c.total, 21);
    assert.ok(c.covers_all_tiers);
    assert.deepEqual(c.slots.map((s) => s.tier).slice(0, 3), ['b-roll-hook-10s', 'giong-en-phu-de-vang', 'ke-chuyen-60-120s']);
    assert.deepEqual(buildCalendar({ days: 7, perDay: 3 }).slots, c.slots);
    assert.throws(() => buildCalendar({ days: 0 }));
  });

  test('trend-scan: lọc >1M/7 ngày, loại hàng sai, báo nền tảng thiếu', () => {
    const now = Date.parse('2026-12-10T00:00:00Z');
    const items = [
      { platform: 'tiktok', views: 2e6, posted_at: '2026-12-08T00:00:00Z' },
      { platform: 'instagram', views: 9e5, posted_at: '2026-12-08T00:00:00Z' },
      { platform: 'instagram', views: 3e6, posted_at: '2026-11-01T00:00:00Z' },
      { platform: 'myspace', views: 5e6, posted_at: '2026-12-08T00:00:00Z' },
      { nonsense: 1 },
    ];
    const r = filterTrends(items, { now });
    assert.equal(r.kept, 1);
    assert.deepEqual(r.rejected, { low_views: 1, too_old: 1, bad_platform: 1, bad_row: 1 });
    assert.ok(r.missing_platforms.includes('youtube') && r.missing_platforms.includes('facebook'));
  });

  test('chuỗi dự phòng: lỗi thì sang bước kế; hết chuỗi thì ok=false', async () => {
    const chain = parseChain('gemini:m1,openai-compat,pollinations');
    const r = await runFallbackChain(chain, async (s) => { if (s.provider !== 'pollinations') throw new Error('quota'); return 'img'; });
    assert.equal(r.ok, true);
    assert.equal(r.used.provider, 'pollinations');
    assert.deepEqual(r.attempts.map((a) => a.ok), [false, false, true]);
    const none = await runFallbackChain(chain, async () => { throw new Error('x'); });
    assert.equal(none.ok, false);
    assert.throws(() => parseChain(' , '));
  });

  test('Gemini native image (họ Nano Banana) dùng generateContent và đọc inlineData; Imagen vẫn predict', async () => {
    assert.equal(isGeminiNativeImageModel('gemini-2.5-flash-image'), true);
    assert.equal(isGeminiNativeImageModel('imagen-3.0-generate-002'), false);
    const dims = { width: 1080, height: 1920 };
    assert.ok(resolveImageEndpoint('gemini', { prompt: 'x', model: 'gemini-2.5-flash-image', dims }).endsWith(':generateContent'));
    assert.ok(resolveImageEndpoint('gemini', { prompt: 'x', model: 'imagen-3.0-generate-002', dims }).endsWith(':predict'));
    const png = Buffer.from('PNGDATA').toString('base64');
    let sent;
    const fakeFetch = async (url, init) => { sent = JSON.parse(init.body); return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: png } }] } }] }), { status: 200 }); };
    const buf = await decodeImageResponse('gemini', 'https://generativelanguage.googleapis.com/v1beta/models/m:generateContent', { prompt: 'x', model: 'gemini-2.5-flash-image', dims, apiKey: 'k', fetchImpl: fakeFetch });
    assert.equal(buf.toString(), 'PNGDATA');
    assert.deepEqual(sent.generationConfig.responseModalities, ['IMAGE']);
  });

  test('nhãn Teddy100x và luật ICP: chặn "Teddy Đây"/SoloBiz và từ dành cho dev; github được miễn từ dev', () => {
    assert.equal(lintText('Theo dõi Teddy Đây nhé').ok, false);
    assert.equal(lintText('Dùng SoloBiz để bán hàng').ok, false);
    assert.equal(lintText('Gọi API và xuất JSON').ok, false);
    assert.equal(lintText('Gọi API và xuất JSON', { channel: 'github' }).ok, true);
    assert.equal(lintText('Chủ shop tiết kiệm 2 giờ mỗi ngày').ok, true);
    assert.equal(cli(['brand-check', '--handle', '@Teddy100x']).json.ok, true);
    assert.equal(cli(['brand-check', '--handle', 'SoloBiz']).json.ok, false);
  });
});

import { buildCarousel } from '../engine/modules/viral-lab.mjs';
describe('viral-lab: carousel + Threads', () => {
  const layout = { id: 'ads-lib-3slide', origin: 'bố cục tự ghi lại', slides: [{ notes: 'tiêu đề lớn giữa, nền tối' }, { notes: 'danh sách 3 ý' }, { notes: 'CTA' }] };
  test('carousel: đủ headline + lời dẫn /opc→Zalo thì ok; thiếu thì báo; chữ cấm bị chặn', () => {
    const good = buildCarousel({ layout, topic: 't', slides: [{ headline: '3 việc trợ lý AI làm thay' }, { headline: 'Trả lời khách' }, { headline: 'Vào /opc nhận mẫu, tham gia nhóm Zalo' }] });
    assert.equal(good.ok, true);
    assert.equal(good.slides.length, 3);
    assert.ok(good.slides[0].image_prompt.includes('no third-party'));
    const bad = buildCarousel({ layout, topic: 't', slides: [{ headline: 'a' }, { headline: '' }, { headline: 'Gọi API' }] });
    assert.equal(bad.ok, false);
    assert.ok(bad.problems.length >= 2);
    assert.throws(() => buildCarousel({ layout: {}, topic: 't' }));
  });
  test('plan hỗ trợ kênh threads (≤500 ký tự)', () => {
    const p = buildPlan({ topic: 'AI', channels: ['threads', 'fb-post'] });
    assert.ok(p.variants[0].drafts.find((d) => d.channel === 'threads').caption.length <= 500);
  });
});

import { buildContentPack } from '../engine/modules/viral-lab.mjs';
describe('viral-lab: xưởng nội dung đa định dạng', () => {
  test('content-pack có đủ video/ảnh/text ngắn+dài/caption/comment, lint sạch, comment không dạo', () => {
    const p = buildContentPack({ topic: 'Trợ lý AI trả lời khách', pain: 'trả lời khách' });
    assert.equal(p.ok, true, JSON.stringify(p.caption.filter((c) => !c.lint.ok)));
    assert.equal(p.counts.video, 2);
    assert.equal(p.counts.image, 2);
    assert.deepEqual(p.text.map((t) => t.id), ['text-short', 'text-long']);
    assert.equal(p.caption.length, 6);
    assert.ok(p.caption.find((c) => c.channel === 'threads').caption.length <= 500);
    assert.ok(p.comment.length >= 3 && /KHÔNG đi comment/.test(p.rules.comment));
    assert.deepEqual(buildContentPack({ topic: 'a' }).video.map((v) => v.hook), buildContentPack({ topic: 'a' }).video.map((v) => v.hook));
    assert.throws(() => buildContentPack({ topic: '' }));
  });
  test('CLI content-pack ghi file', () => {
    const out = path.join(TMP, 'pack.json');
    assert.equal(cli(['content-pack', '--topic', 'Trợ lý AI', '--out', out]).json.ok, true);
    assert.ok(fs.existsSync(out));
  });
});

describe('viral-lab: sửa theo review vòng 1', () => {
  const price = (t) => lintText(t).findings.some((f) => f.rule === 'price');
  test('giá VND: bắt 990.000đ, 500 vnđ, 2tr, 990k; không bắt "3 trợ lý"', () => {
    for (const t of ['Giá 990.000đ', 'Giá 500 vnđ nhé', 'Chỉ 2tr thôi', 'Gói 990k']) assert.ok(price(t), t);
    assert.equal(price('3 trợ lý làm thay'), false);
  });
  test('Khung 4: chặn ebook/PDF/SaaS và "bán sách"; không bắt "danh sách"', () => {
    assert.equal(lintText('Tặng ebook miễn phí').ok, false);
    assert.equal(lintText('Tải PDF ngay').ok, false);
    assert.equal(lintText('Bán sách làm giàu').ok, false);
    assert.equal(lintText('Danh sách 5 việc giao cho trợ lý').ok, true);
  });
  test('kênh global không bị cảnh báo thiếu dấu', () => {
    assert.equal(lintText('Free AI agent kit', { channel: 'agentsea.space' }).findings.some((f) => f.rule === 'diacritics'), false);
  });
  test('brand-check fail → mã thoát 1; image-fallback hết chuỗi → mã thoát khác 0', () => {
    assert.equal(cli(['brand-check', '--text', 'Gọi API']).status, 1);
    assert.equal(cli(['brand-check', '--text', 'Chủ shop tiết kiệm 2 giờ']).status, 0);
    const r = cli(['image-fallback', '--prompt', 'x', '--out', path.join(TMP, 'x.png'), '--chain', 'nopeprovider']);
    assert.notEqual(r.status, 0);
  });
  test('CLI trend-scan, viral-calendar, carousel-plan chạy thật', () => {
    const items = path.join(TMP, 'items.json');
    fs.writeFileSync(items, JSON.stringify([{ platform: 'tiktok', views: 2e6, posted_at: new Date().toISOString() }]));
    assert.equal(cli(['trend-scan', '--in', items]).json.kept, 1);
    assert.equal(cli(['viral-calendar', '--days', '2', '--per-day', '3']).json.total, 6);
    const lay = path.join(TMP, 'lay.json'); const cp = path.join(TMP, 'cp.json');
    fs.writeFileSync(lay, JSON.stringify({ slides: [{ notes: 'a' }, { notes: 'b' }] }));
    fs.writeFileSync(cp, JSON.stringify([{ headline: '3 việc giao cho trợ lý' }, { headline: 'Vào /opc rồi nhóm Zalo' }]));
    assert.equal(cli(['carousel-plan', '--layout', lay, '--copy', cp, '--topic', 't']).json.ok, true);
  });
  test('Imagen giữ nguyên body; Gemini native có imageConfig.aspectRatio', async () => {
    const dims = { width: 1080, height: 1920 };
    let sent;
    const f = async (u, init) => { sent = JSON.parse(init.body); return new Response(JSON.stringify({ predictions: [{ bytesBase64Encoded: Buffer.from('X').toString('base64') }] }), { status: 200 }); };
    await decodeImageResponse('gemini', 'https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-002:predict', { prompt: 'p', model: 'imagen-3.0-generate-002', dims, apiKey: 'k', fetchImpl: f });
    assert.deepEqual(sent, { instances: [{ prompt: 'p' }], parameters: { sampleCount: 1, aspectRatio: '9:16' } });
    const f2 = async (u, init) => { sent = JSON.parse(init.body); return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { data: Buffer.from('X').toString('base64') } }] } }] }), { status: 200 }); };
    await decodeImageResponse('gemini', 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent', { prompt: 'p', model: 'gemini-2.5-flash-image', dims, apiKey: 'k', fetchImpl: f2 });
    assert.equal(sent.generationConfig.imageConfig.aspectRatio, '9:16');
  });
});

const HAS_PW = spawnSync(process.execPath, ['-e', "require('playwright').chromium.executablePath()"], { cwd: path.dirname(BIN) }).status === 0;

describe('viral-lab: ICP v2 từ cấm + build-batch', () => {
  test('chặn từ khách không dùng (phễu, inbox, n8n, tự động hoá, học viên, khoá học, một mình); github miễn', () => {
    for (const t of ['Xây phễu bán hàng', 'Trả lời inbox', 'Dùng n8n', 'Tự động hoá cửa hàng', 'Gửi học viên', 'Bán khoá học', 'Làm một mình']) assert.equal(lintText(t).ok, false, t);
    assert.equal(lintText('Xây phễu', { channel: 'github' }).ok, true);
    assert.equal(lintText('Trợ lý trả lời khách giúp chủ shop').ok, true);
  });
  test('build-batch dựng carousel PNG 1080x1350 và video 1080x1920 có tiếng, qua brand-check', { timeout: 120000, skip: !HAS_PW && 'cần Playwright' }, () => {
    const spec = path.join(TMP, 'spec.json'); const out = path.join(TMP, 'batch');
    fs.writeFileSync(spec, JSON.stringify({ handle: 'Teddy100x', carousels: [{ id: 'c', slides: [{ headline: 'Không bịa giá', body: 'Giá lấy từ sổ.', kicker: 'Điều 1' }] }], videos: [{ id: 'v', bpm: 100, slides: [{ headline: 'Khách hỏi giá đêm', dur: 4 }, { headline: 'Bình luận BOT', dur: 4 }] }] }));
    const r = spawnSync(process.execPath, [path.resolve(path.dirname(BIN), '..', 'scripts', 'build-batch.mjs'), spec, out], { encoding: 'utf8', env: { ...process.env, REELS_STUDIO_HOME: path.join(TMP, 'home') } });
    assert.equal(r.status, 0, r.stderr);
    const rep = JSON.parse(fs.readFileSync(path.join(out, 'build-report.json'), 'utf8'));
    assert.equal(rep.videos[0].brand_check_ok, true);
    assert.ok(fs.statSync(path.join(out, 'carousel', 'c', 'slide-01.png')).size > 5000);
    // spec có từ bị chặn → dừng với mã ≠ 0
    fs.writeFileSync(spec, JSON.stringify({ carousels: [{ id: 'bad', slides: [{ headline: 'Xây phễu bán hàng' }] }] }));
    assert.notEqual(spawnSync(process.execPath, [path.resolve(path.dirname(BIN), '..', 'scripts', 'build-batch.mjs'), spec, path.join(TMP, 'b2')], { encoding: 'utf8' }).status, 0);
  });
});

describe('viral-lab: build-batch bảo mật (review PR #3)', () => {
  const script = () => path.resolve(path.dirname(BIN), '..', 'scripts', 'build-batch.mjs');
  const run = (specObj, outName) => {
    const spec = path.join(TMP, `${outName}.json`); const out = path.join(TMP, 'sec', outName);
    fs.writeFileSync(spec, JSON.stringify(specObj));
    return { r: spawnSync(process.execPath, [script(), spec, out], { encoding: 'utf8' }), out };
  };
  test('id có ../, .., rỗng, thiếu bị từ chối và không đụng thư mục cha', () => {
    fs.mkdirSync(path.join(TMP, 'sec'), { recursive: true });
    const sentinel = path.join(TMP, 'sec', 'keep.txt'); fs.writeFileSync(sentinel, 'x');
    for (const id of ['../x', '..', '', undefined, 'a/b']) {
      const { r } = run({ videos: [{ id, slides: [{ headline: 'a', dur: 4 }, { headline: 'b', dur: 4 }] }] }, `t${String(id).replace(/\W/g, '_')}`);
      assert.equal(r.status, 2, `id=${id}`);
    }
    assert.ok(fs.existsSync(sentinel));
  });
  test('trường lạ (accent/w/h/index) trong slide bị bỏ qua, không chạy script chèn vào', { timeout: 60000, skip: !HAS_PW && 'cần Playwright' }, () => {
    const { r, out } = run({ carousels: [{ id: 'c', slides: [{ headline: 'Không bịa giá', accent: 'red}</style><script>document.title="X"</script><style>x{', w: 5, index: '<script>1</script>' }] }] }, 'inj');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(fs.statSync(path.join(out, 'carousel', 'c', 'slide-01.png')).size > 5000);
  });
  test('lint chặn thì không để lại file nào', () => {
    const { r, out } = run({ carousels: [{ id: 'bad', slides: [{ headline: 'Xây phễu bán hàng' }] }] }, 'lintstop');
    assert.equal(r.status, 1);
    assert.equal(fs.existsSync(path.join(out, 'carousel')), false);
  });
  test('dur sai kiểu/khoảng bị từ chối', () => {
    assert.equal(run({ videos: [{ id: 'v', slides: [{ headline: 'a', dur: 'abc' }] }] }, 'dur1').r.status, 2);
    assert.equal(run({ videos: [{ id: 'v', slides: [{ headline: 'a', dur: 999 }] }] }, 'dur2').r.status, 2);
  });
});

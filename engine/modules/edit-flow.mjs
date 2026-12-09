// Reels Studio v4.2 — Agentic Edit-Flow State Machine, On-Demand Craft Library,
// Persistent Style Profile (AI Board Notes) & Software Builder Role Workflows
// MIT License · Pure Node.js >= 20 ESM · Zero runtime deps · Zero watermark · Zero paywall

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ensureHomeDir } from '../core/config.mjs';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { runCmd } from '../core/exec.mjs';
import { VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import {
  assertSafeLocalFile,
  ensureContainedNonSymlink,
  ensureDirSafe,
  guardNotOverwriteSource,
  publishTransaction,
  safeWriteText,
  sha256File,
  withSafeTempDir,
} from '../core/paths.mjs';
import { probeMedia } from './video.mjs';

const FLOW_SCHEMA_VERSION = '4.2.0';
const MAX_UNDO_HISTORY = 40;
const MAX_CHECKPOINTS = 30;
const MAX_PLAN_BEATS = 80;

export const EDIT_FLOW_STAGES = Object.freeze([
  'brief',
  'plan',
  'script_checkpoint',
  'structure',
  'rough_checkpoint',
  'polish',
  'export',
]);

const TRAILING_FRAGMENT_WORDS = new Set([
  'và', 'hoặc', 'nhưng', 'nên', 'vì', 'bởi', 'nếu', 'khi', 'mà', 'của', 'cho', 'với', 'trong', 'trên', 'dưới', 'tại',
  'and', 'or', 'but', 'so', 'because', 'if', 'when', 'that', 'the', 'a', 'an', 'of', 'for', 'with', 'to', 'in', 'on', 'at',
]);

const DESIGN_POOL = Object.freeze({
  font_pairs: [
    { id: 'vn-editorial', heading: 'Be Vietnam Pro ExtraBold', body: 'Inter Medium', mood: 'Sắc nét, tin cậy, hỗ trợ đầy đủ dấu tiếng Việt' },
    { id: 'vn-serif-modern', heading: 'Playfair Display Bold', body: 'Be Vietnam Pro Regular', mood: 'Cao cấp, tạp chí, câu chuyện thương hiệu' },
    { id: 'vn-tech-mono', heading: 'Space Grotesk Bold', body: 'JetBrains Mono Medium', mood: 'Phần mềm, SaaS, AI, changelog kỹ thuật' },
    { id: 'vn-bold-promo', heading: 'Montserrat Black', body: 'Be Vietnam Pro SemiBold', mood: 'Quảng cáo chuyển đổi, flash sale, CTA mạnh' },
    { id: 'vn-minimal-ink', heading: 'Newsreader SemiBold', body: 'Inter Regular', mood: 'Tối giản giấy mực, phân tích chuyên sâu' },
    { id: 'vn-creator-pop', heading: 'Plus Jakarta Sans ExtraBold', body: 'Be Vietnam Pro Medium', mood: 'Reels/TikTok năng lượng cao, dễ đọc trên di động' },
    { id: 'vn-finance-grid', heading: 'Sora Bold', body: 'IBM Plex Mono Medium', mood: 'Số liệu tài chính, bất động sản, bảng ROI' },
    { id: 'vn-warm-story', heading: 'Lora Bold', body: 'Be Vietnam Pro Regular', mood: 'Podcast, phỏng vấn, cảm xúc chân thực' },
  ],
  palettes: [
    { id: 'obsidian-signal', bg: '#0B1120', surface: '#1E293B', accent: '#F97316', text: '#F8FAFC', plate: '#0F172A' },
    { id: 'warm-paper', bg: '#F7F4EC', surface: '#FFFFFF', accent: '#D97706', text: '#141414', plate: '#111827' },
    { id: 'cobalt-studio', bg: '#090D1F', surface: '#172554', accent: '#38BDF8', text: '#F8FAFC', plate: '#0F172A' },
    { id: 'emerald-proof', bg: '#071512', surface: '#112A24', accent: '#10B981', text: '#ECFDF5', plate: '#064E3B' },
    { id: 'crimson-offer', bg: '#18090D', surface: '#2D1119', accent: '#FB7185', text: '#FFF1F2', plate: '#881337' },
    { id: 'sunlit-cream', bg: '#FFFBF2', surface: '#FEF3C7', accent: '#EA580C', text: '#1C1917', plate: '#292524' },
    { id: 'slate-glass', bg: '#0F172A', surface: '#1E293B', accent: '#A78BFA', text: '#F8FAFC', plate: '#312E81' },
    { id: 'mono-contrast', bg: '#09090B', surface: '#18181B', accent: '#FACC15', text: '#FAFAFA', plate: '#27272A' },
  ],
  layouts: [
    { id: 'brand-collage-card', structure: 'Nền màu thương hiệu + thẻ chứng thực xoay nhẹ + huy hiệu ưu đãi + nút CTA pill' },
    { id: 'split-before-after', structure: 'Chia đôi trên/dưới đối lập Trước vs Sau + thanh nhấn chuyển đổi giữa khung' },
    { id: 'stat-hero-proof', structure: 'Con số khổng lồ căn trục + huy hiệu đánh giá + tấm kính mờ chứa lời đề nghị' },
    { id: 'ugc-framed-plate', structure: 'Khung hình sản phẩm/người nói ở nửa trên + tấm nền chữ thương hiệu ở nửa dưới, không đè mặt' },
    { id: 'checklist-ticket', structure: '3 gạch đầu dòng lợi ích rõ nét + thẻ giá cắt góc + thanh tiến trình tạo nhịp khẩn trương' },
    { id: 'editorial-quote', structure: 'Tiêu đề chữ lớn biên tập + trích dẫn nguồn kiểm chứng + chỉ dẫn hành động cuối khung' },
  ],
  hook_formulas: [
    { id: 'contrarian-stop', template: 'Đừng làm [cách cũ] nữa nếu bạn vẫn đang mất [chi phí/thời gian].' },
    { id: 'proof-first', template: 'Đây là kết quả thật sau [thời gian]: từ [số cũ] lên [số mới].' },
    { id: 'mistake-callout', template: '3 lỗi khiến 90% [đối tượng] làm [việc] mãi không ra kết quả.' },
    { id: 'demo-in-2s', template: 'Xem [sản phẩm] tự xử lý [tác vụ đau đầu] trong đúng [X] giây.' },
    { id: 'before-after-gap', template: 'Cùng một [nguồn đầu vào], bên trái tốn [X giờ], bên phải xong trong [Y phút].' },
    { id: 'secret-workflow', template: 'Quy trình [X] bước giúp team nhỏ vẫn xuất [sản lượng] mỗi tuần.' },
    { id: 'cost-shock', template: 'Thay vì trả [chi phí cao]/tháng, toàn bộ luồng này chạy ngay trên máy bạn.' },
    { id: 'direct-qualifier', template: 'Nếu bạn là [vai trò] đang kẹt ở [nút thắt], xem kỹ 20 giây này.' },
  ],
  motion_patterns: [
    { id: 'snap-punch', desc: 'Đẩy zoom 1.0x -> 1.12x đúng từ khóa trọng tâm, giữ tối đa 1 động tác mỗi cú máy.' },
    { id: 'beat-cut', desc: 'Chuyển cảnh đúng phách mạnh bản nhạc, trừ nhịp chuyển cảm xúc cần nới 0.2s.' },
    { id: 'card-rise', desc: 'Thẻ chữ/số liệu trượt lên 24px kèm ease-out 0.35s, dừng đứng đủ lâu để mắt đọc.' },
    { id: 'progress-sweep', desc: 'Thanh tiến độ chạy sát rìa an toàn, giữ nhịp thị giác trong 15–30 giây.' },
    { id: 'speed-bridge', desc: 'Tua nhanh 4× đoạn chờ tải/biên dịch rồi trả về 1× ngay khoảnh khắc hiện kết quả.' },
    { id: 'j-cut-lead', desc: 'Cho tiếng nói câu sau đi trước hình 0.15–0.25s để nối đoạn tự nhiên không khựng.' },
  ],
});

export const CRAFT_GUIDES = Object.freeze([
  {
    slug: 'index',
    category: 'operational',
    title: 'Mục Lục Kho Tri Thức Dựng Video (Craft Library)',
    summary: 'Bản đồ toàn bộ 19 cẩm nang vận hành, kỹ thuật dựng phim, quảng cáo và 6 vai trò builder.',
    recommended_commands: ['reels guide ls', 'reels guide show workflow', 'reels edit-flow status'],
    body: [
      '# Mục Lục Kho Tri Thức Reels Studio',
      '',
      'Luôn đọc đúng cẩm nang trước khi cắt hoặc dựng quảng cáo để giữ chất lượng đồng đều và không làm phình SKILL.md:',
      '- Vận hành lõi: `workflow`, `editing`, `formats-safe-zones`',
      '- Kỹ thuật chuyên sâu: `short-form-vertical`, `talking-head`, `ad-creative`, `design-pool`, `hook-taxonomy`, `first-two-seconds`, `caption-psychology`, `cutting-to-music`, `color-and-sound`',
      '- Quy trình theo vai trò phần mềm: `builder-pm`, `builder-dev`, `builder-designer`, `builder-founder`, `builder-vibe-coder`, `builder-growth`',
    ].join('\n'),
  },
  {
    slug: 'workflow',
    category: 'operational',
    title: 'Trình Tự Vận Hành Chuẩn (Brief -> Plan -> Structure -> Polish -> Export)',
    summary: 'Quy trình khóa cổng 6 bước giúp AI agent hiểu footage trước khi cắt và không bao giờ cắt cụt ý.',
    recommended_commands: ['reels filmstrip', 'reels audio-levels', 'reels edit-flow start-brief', 'reels edit-flow submit-plan', 'reels edit-flow assemble', 'reels check'],
    body: [
      '# Trình Tự Biên Tập Khóa Cổng',
      '1. Khảo sát nguồn: chạy `reels inspect`, `reels filmstrip` (xem hình thực tế), `reels audio-levels` (đo khoảng lặng & biên độ) và `reels style-profile get` (đọc ghi chú thương hiệu).',
      '2. Chốt yêu cầu (`edit-flow start-brief` -> `submit-brief`): xác định rõ mục tiêu, nền tảng đăng, thời lượng đích và có cần điểm dừng duyệt hay không.',
      '3. Lập kế hoạch từng nhịp (`edit-flow submit-plan`): liệt kê danh sách beat theo thứ tự (`speech` hoặc `visual`), đọc kỹ `script` ghép liền để chắc chắn không cụt câu.',
      '4. Dựng khung (`edit-flow assemble` hoặc `keep-windows` + `cut-silence` + `speed-ramp`): rà điểm nối bằng `reels review-join`.',
      '5. Hoàn thiện (`sub`, `audio-enhance`, `tonal-auto`, `ffmpeg-viral`): giữ một bảng màu, một kiểu phụ đề thống nhất.',
      '6. Kiểm định & xuất (`check` đạt -14 LUFS, TP <= -1.5 dBTP, 0 watermark -> `compress-target` theo giới hạn nền tảng).',
    ].join('\n'),
  },
  {
    slug: 'editing',
    category: 'operational',
    title: 'Nguyên Tắc Cắt Dựng Thực Chiến & Kiểm Soát Nhịp',
    summary: 'Cách cắt gọn không thừa, tránh nhảy hình khó chịu và kiểm định điểm nối bằng dữ liệu thật.',
    recommended_commands: ['reels keep-windows', 'reels review-join', 'reels cut-silence', 'reels speed-ramp'],
    body: [
      '# Nguyên Tắc Cắt Dựng Thực Chiến',
      '- Mỗi nhát cắt cần một lý do rõ ràng: bỏ khoảng lặng chết, bỏ từ thừa, chuyển sang hình minh họa hoặc rút nhịp chờ tải.',
      '- Bám ranh giới từ khi cắt thoại: truyền `--transcript` vào `reels keep-windows` để không chém vào giữa âm tiết.',
      '- Kiểm chứng điểm nối: chạy `reels review-join --at <giây>` xem cặp ảnh trước/sau và đo đỉnh âm thanh quanh khớp nối.',
      '- Tiết chế hiệu ứng: mỗi cú máy tối đa một chuyển động camera có chủ đích; hạn chế lạm dụng chuyển cảnh rối mắt.',
      '- Giữ bản gốc bất biến: mọi lệnh xuất đều đi qua tệp tạm rồi mới chốt đích, không bao giờ ghi đè nguồn.',
    ].join('\n'),
  },
  {
    slug: 'formats-safe-zones',
    category: 'operational',
    title: 'Kích Thước Khung Hình, Vùng An Toàn & Giới Hạn Nền Tảng',
    summary: 'Chuẩn tỷ lệ 9:16, 4:5, 1:1, 16:9, App Store 886×1920 / 1200×1600 và trần dung lượng tải lên.',
    recommended_commands: ['reels safe-zones', 'reels platform-limits', 'reels compress-target', 'reels export-multi'],
    body: [
      '# Tỷ Lệ Khung Hình & Vùng An Toàn',
      '- Video dọc 9:16 (`1080×1920`): giữ trống tối thiểu **14% phía trên** (thanh tìm kiếm/tiêu đề) và **25% phía dưới** (mô tả/CTA) cùng 140–160px lề phải cho nút tương tác.',
      '- Feed mạng xã hội: ưu tiên `4:5` (`1080×1350`) cho diện tích hiển thị lớn hơn `1:1` (`1080×1080`).',
      '- App Store Preview: iPhone Face ID dùng đúng `886×1920` (dọc) hoặc `1920×886` (ngang), iPad dùng `1200×1600`, tối đa `30 fps`, thời lượng `15–30s`.',
      '- Giới hạn dung lượng phổ biến: GitHub PR `10 MB` (gói miễn phí), Discord `20 MB`, Gmail/Outlook `25 MB`, WhatsApp `100 MB`. Dùng `reels compress-target --platform <id>` để nén khít trần.',
    ].join('\n'),
  },
  {
    slug: 'short-form-vertical',
    category: 'craft',
    title: 'Kịch Bản & Nhịp Dựng Video Ngắn 9:16 (Reels / TikTok / Shorts)',
    summary: 'Cấu trúc giữ chân 30–45 giây: mở bằng hành động/lợi ích, nhịp đổi thị giác mỗi 2.5–3.5 giây.',
    recommended_commands: ['reels quick', 'reels autoclip-vn', 'reels sub', 'reels check'],
    body: [
      '# Kỹ Thuật Video Ngắn 9:16',
      '- 2 giây đầu quyết định người xem ở lại hay lướt qua: bắt đầu thẳng bằng kết quả, câu hỏi chạm nỗi đau hoặc cảnh hành động rõ nhất trong `filmstrip`.',
      '- Mỗi video chỉ giữ MỘT lời hứa trọng tâm; cắt bỏ toàn bộ lời chào rườm rà ("Xin chào mọi người hôm nay mình sẽ...").',
      '- Thay đổi thị giác mỗi 2.5–3.5 giây bằng punch-in 1.12x, thẻ số liệu, B-roll hoặc chuyển góc máy.',
      '- Thiết kế đọc được khi tắt tiếng: phụ đề karaoke bám nhịp chữ, tương phản cao, nằm gọn trong vùng an toàn.',
    ].join('\n'),
  },
  {
    slug: 'talking-head',
    category: 'craft',
    title: 'Dựng Talking-Head Chuyên Nghiệp (Ghi Hình Người Nói)',
    summary: 'Loại khoảng lặng sạch, giữ âm thanh broadcast 48kHz, đặt B-roll và chữ không che khuôn mặt.',
    recommended_commands: ['reels talking-head', 'reels audio-enhance', 'reels cut-silence', 'reels keep-windows'],
    body: [
      '# Dựng Talking-Head Chuyên Nghiệp',
      '- Âm thanh sạch quan trọng hơn hình ảnh cầu kỳ: chạy `reels audio-enhance --preset podcast` và kiểm tra `-14 LUFS`, `TP <= -1.5 dBTP`.',
      '- Cắt khoảng lặng lấy hơi thừa nhưng giữ lại khoảng nghỉ tự nhiên `0.10–0.15s` để giọng nói không bị ngộp.',
      '- Không đặt tiêu đề hoặc thẻ chữ đè lên mắt/miệng người nói; dùng bố cục chia khung trên/dưới hoặc tấm nền cố định.',
      '- Chèn thẻ bằng chứng / giao diện đúng khoảnh khắc từ khóa được nhắc tới trong transcript.',
    ].join('\n'),
  },
  {
    slug: 'ad-creative',
    category: 'craft',
    title: 'Playbook Quảng Cáo Trả Phí (Paid-Social Brand Collage)',
    summary: 'Quy chuẩn dựng video quảng cáo có cấu trúc thương hiệu rõ ràng thay vì clip nền đen ghép chữ đơn điệu.',
    recommended_commands: ['reels edit-flow start-brief --kind ad', 'reels guide show design-pool', 'reels ad-variants'],
    body: [
      '# Playbook Quảng Cáo Trả Phí',
      '- Quảng cáo hiệu quả là bố cục nhiều lớp có bản sắc thương hiệu (nền màu thương hiệu, tấm chứa chữ, huy hiệu giá/ưu đãi, bằng chứng xã hội), KHÔNG phải một đoạn clip ghép dòng chữ trắng ở giữa.',
      '- Luôn thu thập đủ thông tin thương hiệu trước khi dựng: tên thương hiệu, bảng màu, font, lời đề nghị, đối tượng, điều cấm kỵ.',
      '- Đặt chữ trên nền màu thương hiệu hoặc tấm nền tương phản rõ, tuyệt đối không đặt đè lên khuôn mặt, và giữ sạch 14% trên / 25% dưới.',
      '- Tạo 5 biến thể nghĩa là 5 CẤU TRÚC khác nhau (collage thẻ, đối lập trước/sau, con số chủ đạo, khung UGC + tấm nền, checklist + thẻ giá) chứ không chỉ thay đổi câu chữ.',
    ].join('\n'),
  },
  {
    slug: 'design-pool',
    category: 'craft',
    title: 'Kho Tổ Hợp Thiết Kế (Font Pairs, Palettes, Layouts, Hooks)',
    summary: 'Bộ dữ liệu có cấu trúc gồm 8 cặp font hỗ trợ tiếng Việt, 8 bảng màu, 6 bố cục và 8 công thức hook.',
    recommended_commands: ['reels ad-variants', 'reels style-profile set', 'reels template restyle'],
    body: [
      '# Kho Tổ Hợp Thiết Kế (Design Pool)',
      '- Mỗi chiến dịch hoặc biến thể thử nghiệm nên chọn một tổ hợp khác nhau từ 8 cặp font, 8 bảng màu và 6 cấu trúc bố cục đính kèm trong trường `pool` của kết quả JSON.',
      '- Luôn ưu tiên cặp font hỗ trợ đầy đủ dấu tiếng Việt (`Be Vietnam Pro`, `Inter`, `Plus Jakarta Sans`, `Montserrat`, `Playfair Display`, `Lora`, `Space Grotesk`, `JetBrains Mono`).',
      '- Khóa nhất quán 1 màu nền chính + 1 màu bề mặt + 1 màu nhấn CTA trong cùng một sản phẩm quảng cáo.',
    ].join('\n'),
  },
  {
    slug: 'hook-taxonomy',
    category: 'craft',
    title: 'Phân Loại 8 Nhóm Hook Mở Đầu Chuyển Đổi Cao',
    summary: 'Cách chọn kiểu mở đầu khớp với sản phẩm, đối tượng và mục tiêu giữ chân.',
    recommended_commands: ['reels hooks', 'reels ad-variants', 'reels quick'],
    body: [
      '# Phân Loại 8 Nhóm Hook Mở Đầu',
      '1. Đảo ngược niềm tin (Contrarian): phá vỡ thói quen sai lầm phổ biến.',
      '2. Bằng chứng đi trước (Proof-First): đưa ngay kết quả hoặc giao diện chạy thật ở giây 0.',
      '3. Gọi tên sai lầm (Mistake Callout): chỉ thẳng 1–3 lỗi khiến người xem mất tiền/thời gian.',
      '4. Demo trực diện trong 2 giây (Instant Demo): cho thấy sản phẩm giải quyết vấn đề ngay lập tức.',
      '5. Đối lập Trước/Sau (Before-After): đặt hai trạng thái cạnh nhau để mắt tự nhận ra chênh lệch.',
      '6. Lộ trình từng bước (Workflow Reveal): hứa hẹn công thức gọn có thể áp dụng ngay.',
      '7. Cú sốc chi phí/thời gian (Cost/Time Shock): so sánh chi phí truyền thống với giải pháp mới.',
      '8. Gọi đúng vai trò (Direct Qualifier): lọc đúng tệp khách hàng ngay câu đầu tiên.',
    ].join('\n'),
  },
  {
    slug: 'first-two-seconds',
    category: 'craft',
    title: 'Quy Tắc 2 Giây Đầu Tiên (Zero Dead Air)',
    summary: 'Loại bỏ hoàn toàn khoảng lặng đầu clip, căn khung mở màn và chữ đọc được ngay tức thì.',
    recommended_commands: ['reels audio-levels', 'reels cut-silence', 'reels filmstrip'],
    body: [
      '# Quy Tắc 2 Giây Đầu Tiên',
      '- Kiểm tra `reels audio-levels`: nếu có khoảng lặng > 0.15s ở đầu clip, cắt sát ngay âm tiết đầu tiên.',
      '- Khung hình đầu tiên (`t = 0.0s`) phải có chủ thể hoặc tiêu đề/con số rõ nét, không mở bằng màn hình đen hoặc cảnh đang chỉnh máy.',
      '- Dòng phụ đề/hook đầu tiên xuất hiện trong vòng 0.2s đầu để người xem tắt tiếng vẫn hiểu ngay chủ đề.',
    ].join('\n'),
  },
  {
    slug: 'caption-psychology',
    category: 'craft',
    title: 'Tâm Lý Đọc Phụ Đề Trên Di Động (Karaoke & Safe Reading)',
    summary: 'Số từ mỗi dòng, kích cỡ chữ, viền tương phản và kiểm tra dấu tiếng Việt.',
    recommended_commands: ['reels sub', 'reels autoclip-vn', 'reels vi-script'],
    body: [
      '# Tâm Lý Đọc Phụ Đề Trên Di Động',
      '- Tối đa 3–5 từ mỗi dòng cho video dọc 9:16 tốc độ nhanh; tránh khối chữ dài quá 2 dòng gây mỏi mắt.',
      '- Luôn có viền tối 3–5px hoặc tấm nền bán trong suốt để chữ rõ trên cả nền sáng lẫn nền tối.',
      '- Nhấn màu sáng (`#FACC15` hoặc màu accent thương hiệu) đúng từ đang phát âm hoặc từ khóa mang giá trị.',
      '- Rà soát lỗi ASR tiếng Việt trước khi burn-in (tên riêng, thuật ngữ kỹ thuật, con số).',
    ].join('\n'),
  },
  {
    slug: 'cutting-to-music',
    category: 'craft',
    title: 'Cắt Hình Bám Phách Nhạc & Hòa Âm 80/20',
    summary: 'Đồng bộ chuyển cảnh theo phách mạnh, hạ nhạc nền dưới thoại và thêm micro-SFX có kiểm soát.',
    recommended_commands: ['reels detect-key', 'reels tonal-auto', 'reels mix', 'reels ffmpeg-viral'],
    body: [
      '# Cắt Hình Bám Phách Nhạc',
      '- Dùng `reels detect-key` và `reels tonal-auto` để lấy lưới nhịp/tông nhạc gốc rồi ghép SFX cùng tông.',
      '- Khi có thoại, luôn hạ nhạc nền (`ducking` khoảng -16 đến -20 dB) và kiểm định độ lớn tổng qua `reels check`.',
      '- Một âm thanh chuyển cảnh đúng chỗ giá trị hơn mười tiếng động rải dày đặc gây nhiễu.',
    ].join('\n'),
  },
  {
    slug: 'color-and-sound',
    category: 'craft',
    title: 'Chỉnh Màu Đồng Nhất & Mastering Âm Thanh 48kHz 0 Rè',
    summary: 'Khóa nhất quán màu giữa các clip và quy chuẩn 2-pass linear loudnorm không vỡ tiếng.',
    recommended_commands: ['reels audio-enhance', 'reels check', 'reels deliver', 'reels fx'],
    body: [
      '# Chỉnh Màu & Mastering Âm Thanh Chuẩn Giao Hàng',
      '- Giữ một tông màu nhất quán cho toàn bộ chuỗi cảnh; tránh mỗi đoạn một bộ lọc khác nhau.',
      '- Âm thanh xuất chuẩn: 48kHz stereo, loudness `-14 LUFS`, True Peak `<= -1.5 dBTP`, chế độ `pure_linear_gain` để không méo tiếng hay bơm nền.',
      '- Chạy `reels check <video>` sau mỗi bản dựng cuối để xác nhận không có khung đen, đứng hình hay clipping.',
    ].join('\n'),
  },
  {
    slug: 'builder-pm',
    category: 'builder',
    title: 'Playbook Cho Product Manager — Demo Tính Năng & Video Changelog',
    summary: 'Biến bản quay màn hình thành video release gọn gàng cho Slack, LinkedIn, X và bản ghi chú phát hành.',
    recommended_commands: ['reels builder-kit plan product-managers', 'reels cut-silence', 'reels export-multi', 'reels compress-target'],
    body: [
      '# Quy Trình Video Cho Product Manager',
      '- Cắt gọn phần thao tác dư bằng `reels cut-silence` và `reels keep-windows`.',
      '- Gắn phụ đề tự động vì phần lớn người xem trên Slack và LinkedIn đều tắt tiếng.',
      '- Xuất đồng thời 16:9 (tài liệu/YouTube), 1:1 (LinkedIn) và 9:16 (X/Reels) từ cùng một bản dựng, kèm file `.srt` để dán vào release notes.',
      '- Nén khít giới hạn Slack/Gmail/Discord bằng `reels compress-target`.',
    ].join('\n'),
  },
  {
    slug: 'builder-dev',
    category: 'builder',
    title: 'Playbook Cho Developer — PR Demo & Video Tái Hiện Lỗi',
    summary: 'Cắt video repro dài thành clip sắc nét dưới 10 MB cho GitHub PR hoặc dưới 20 MB cho Discord.',
    recommended_commands: ['reels builder-kit plan developers', 'reels speed-ramp', 'reels compress-target --platform github'],
    body: [
      '# Quy Trình Video Cho Lập Trình Viên',
      '- Giữ đúng đoạn tái hiện lỗi và kết quả sau khi sửa bằng `reels keep-windows`.',
      '- Tua nhanh 4× đoạn chạy build, cài gói hoặc spinner chờ tải bằng `reels speed-ramp --segments ... --keep-pitch`.',
      '- Chạy `reels compress-target --platform github` (trần 10 MB) hoặc `--platform discord` (trần 20 MB), hỗ trợ chọn container `mp4`, `webm`, `mov`.',
      '- Kết hợp `reels code-video` hoặc `reels code-card git-diff` khi cần trình diễn thay đổi mã nguồn trực quan.',
    ].join('\n'),
  },
  {
    slug: 'builder-designer',
    category: 'builder',
    title: 'Playbook Cho Designer — App Store Preview & Walkthrough Chuẩn Pixel',
    summary: 'Xuất đúng chuẩn kích thước Apple App Store 886×1920 / 1200×1600, 30fps, nâng nét 1080p và khóa font thương hiệu.',
    recommended_commands: ['reels builder-kit plan designers', 'reels platform-limits appstore-iphone', 'reels upscale', 'reels style-profile set'],
    body: [
      '# Quy Trình Video Cho Designer',
      '- Khóa bộ nhận diện (font, bảng màu, vùng an toàn) trong `reels style-profile set`.',
      '- Kiểm tra đúng khung hình App Store: iPhone `886×1920` (dọc) / `1920×886` (ngang), iPad `1200×1600`, tốc độ `30 fps`, thời lượng `15–30s`.',
      '- Tua nhanh đoạn loading bằng `reels speed-ramp`, nâng nét bản quay 720p lên 1080p bằng `reels upscale`.',
      '- Hỗ trợ xuất đa định dạng `mp4` / `mov` / `webm` hoàn toàn cục bộ không watermark.',
    ].join('\n'),
  },
  {
    slug: 'builder-founder',
    category: 'builder',
    title: 'Playbook Cho Founder — Phim Ra Mắt Sản Phẩm (Product Hunt & X)',
    summary: 'Dựng phim ra mắt 30–90 giây kèm giọng đọc AI 48kHz, lọc tạp âm mic laptop và xuất đa kênh.',
    recommended_commands: ['reels builder-kit plan founders', 'reels tts', 'reels audio-enhance', 'reels export-multi'],
    body: [
      '# Quy Trình Phim Ra Mắt Cho Founder',
      '- Thời lượng vàng 30–90 giây: cho thấy sản phẩm chạy thật trong 3 giây đầu và kết thúc bằng 1 CTA duy nhất.',
      '- Không cần phòng thu: tạo thuyết minh 48kHz sạch qua `reels tts` (VieNeu/Gemini) hoặc làm sạch mic laptop bằng `reels audio-enhance`.',
      '- Xuất 16:9 (Product Hunt/YouTube), 1:1 & 4:5 (LinkedIn/X), 9:16 (Reels/Shorts) từ một kịch bản thống nhất.',
      '- Thử nghiệm 3 phần mở đầu khác nhau bằng `reels ad-variants` trước khi đẩy truyền thông.',
    ].join('\n'),
  },
  {
    slug: 'builder-vibe-coder',
    category: 'builder',
    title: 'Playbook Cho Vibe Coder — Agent Tự Cắt Video Demo Từ Repo',
    summary: 'Mô tả bằng lời thường, để chính coding agent cắt khoảng lặng, tua nhanh spinner, gắn phụ đề dọc 9:16.',
    recommended_commands: ['reels builder-kit plan vibe-coders', 'reels edit-flow start-brief', 'reels speed-ramp', 'reels compress-target'],
    body: [
      '# Quy Trình Cho Vibe Coder',
      '- Giao thẳng bản quay màn hình kèm 1 câu mô tả mục tiêu vào `reels edit-flow start-brief` -> `submit-brief`.',
      '- Agent xem trước bằng `reels filmstrip`, cắt bỏ toàn bộ khoảng lặng và gõ phím chậm bằng `cut-silence` + `speed-ramp --rate 4`.',
      '- Căn khung dọc 9:16 giữ nguyên giao diện ứng dụng trong khung hình, gắn phụ đề đậm từng từ và nén gọn sẵn sàng đăng ngay.',
    ].join('\n'),
  },
  {
    slug: 'builder-growth',
    category: 'builder',
    title: 'Playbook Cho Growth Marketer — Thử Nghiệm 5 Cấu Trúc Hook & Ghi Chú Thắng',
    summary: 'Tạo loạt biến thể quảng cáo khác hẳn nhau về cấu trúc, lưu hook thắng vào style-profile cho vòng test sau.',
    recommended_commands: ['reels builder-kit plan growth-marketers', 'reels ad-variants', 'reels style-profile set', 'reels export-multi'],
    body: [
      '# Quy Trình Thử Nghiệm Sáng Tạo Cho Growth Marketer',
      '- Không tạo 5 biến thể chỉ khác nhau 1 câu mở đầu: chạy `reels ad-variants` để sinh 5 cấu trúc thị giác độc lập.',
      '- Tự động kiểm cứng vùng an toàn (14% trên / 25% dưới) và cắt sạch khoảng lặng mở đầu để hook rơi đúng giây đầu tiên.',
      '- Sau mỗi đợt chạy quảng cáo, ghi lại hook thắng, nhịp cắt và kiểu phụ đề vào `reels style-profile set --patch \'{"winning_hooks":[...]}\'` để đợt tạo tiếp theo kế thừa trực tiếp.',
    ].join('\n'),
  },
]);

export const BUILDER_ROLES = Object.freeze({
  'product-managers': Object.freeze({
    id: 'product-managers',
    label_vi: 'Product Manager — Demo Tính Năng & Video Changelog',
    headline_vi: 'Cắt bản quay thành demo release sạch gọn, có phụ đề và đủ tỷ lệ cho mọi kênh nội bộ/công khai.',
    guide_slug: 'builder-pm',
    target_duration_sec: 60,
    recommended_aspects: ['16:9', '1:1', '9:16'],
    target_platforms: ['slack', 'linkedin', 'x', 'youtube'],
    recommended_templates: ['saas-feature-bento', 'news-breaking-digest', 'option-compare'],
    pipeline_steps: [
      { step: 1, command: 'reels filmstrip <video> --out ./work/filmstrip.jpg --dedup', purpose: 'Xem toàn cảnh bản quay trước khi cắt' },
      { step: 2, command: 'reels cut-silence <video> --out ./work/tight.mp4', purpose: 'Loại bỏ khoảng lặng thừa và ngập ngừng' },
      { step: 3, command: 'reels sub ./work/tight.mp4 --srt ./work/captions.srt --style editorial --out ./work/captioned.mp4', purpose: 'Gắn phụ đề đọc được khi tắt tiếng trên Slack/LinkedIn' },
      { step: 4, command: 'reels export-multi ./work/captioned.mp4 --out-dir ./work/channels --aspects 16:9,1:1,9:16', purpose: 'Xuất đủ tỷ lệ cho trang tài liệu, LinkedIn và X' },
      { step: 5, command: 'reels compress-target ./work/captioned.mp4 --platform gmail --out ./work/share-25mb.mp4', purpose: 'Nén gọn gửi nhanh qua email hoặc chat đội nhóm' },
    ],
  }),
  developers: Object.freeze({
    id: 'developers',
    label_vi: 'Developer — PR Demo & Video Tái Hiện Lỗi Dưới 10 MB',
    headline_vi: 'Cắt gọn đoạn tái hiện lỗi, tua nhanh 4× lúc build/spinner và nén khít chuẩn 10 MB của GitHub PR.',
    guide_slug: 'builder-dev',
    target_duration_sec: 30,
    recommended_aspects: ['16:9'],
    target_platforms: ['github', 'discord', 'slack'],
    recommended_templates: ['saas-feature-bento', 'isometric-keynote'],
    pipeline_steps: [
      { step: 1, command: 'reels filmstrip <video> --out ./work/repro-strip.jpg --dedup', purpose: 'Định vị chính xác giây xảy ra lỗi và giây kiểm chứng fix' },
      { step: 2, command: 'reels keep-windows <video> --windows "0-4,12-22" --out ./work/repro-cut.mp4', purpose: 'Giữ đúng các khoảng quan trọng trong bản quay dài' },
      { step: 3, command: 'reels speed-ramp ./work/repro-cut.mp4 --segments "0-2:1,2-6:4,6-10:1" --keep-pitch --out ./work/repro-fast.mp4', purpose: 'Tua nhanh 4× đoạn chờ biên dịch/spinner' },
      { step: 4, command: 'reels compress-target ./work/repro-fast.mp4 --platform github --out ./work/pr-demo-10mb.mp4', purpose: 'Nén chính xác dưới trần 10 MB để thả trực tiếp vào GitHub PR' },
    ],
  }),
  designers: Object.freeze({
    id: 'designers',
    label_vi: 'Designer — App Store Preview & Walkthrough Chuẩn Pixel',
    headline_vi: 'Khóa font/bảng màu thương hiệu, nâng nét 1080p và xuất chuẩn 886×1920 (iPhone) / 1200×1600 (iPad).',
    guide_slug: 'builder-designer',
    target_duration_sec: 25,
    recommended_aspects: ['9:16', '4:5', '16:9'],
    target_platforms: ['appstore-iphone', 'appstore-ipad', 'linkedin'],
    recommended_templates: ['elevated-editorial', 'saas-feature-bento', 'before-after-case'],
    pipeline_steps: [
      { step: 1, command: 'reels style-profile set --scope project --patch \'{"brand_name":"Studio","fonts":{"heading":"Be Vietnam Pro ExtraBold"}}\'', purpose: 'Khóa font và màu thương hiệu cho mọi bản xuất' },
      { step: 2, command: 'reels platform-limits appstore-iphone', purpose: 'Kiểm tra đúng pixel 886×1920, 30fps, 15–30s của Apple App Store' },
      { step: 3, command: 'reels upscale <video> --mode anime4k-fast --out ./work/retina-1080p.mp4', purpose: 'Làm sắc nét cạnh giao diện từ bản quay độ phân giải thấp' },
      { step: 4, command: 'reels compress-target ./work/retina-1080p.mp4 --platform appstore-iphone --container mov --out ./work/appstore-preview.mov', purpose: 'Xuất đúng chuẩn kích thước và container không watermark' },
    ],
  }),
  founders: Object.freeze({
    id: 'founders',
    label_vi: 'Founder — Phim Ra Mắt Sản Phẩm (Product Hunt & X)',
    headline_vi: 'Tạo phim ra mắt 30–90 giây kèm thuyết minh 48kHz, lọc nhiễu mic laptop và xuất mọi kênh ra mắt.',
    guide_slug: 'builder-founder',
    target_duration_sec: 60,
    recommended_aspects: ['16:9', '1:1', '4:5', '9:16'],
    target_platforms: ['x', 'youtube', 'linkedin', 'instagram-reels'],
    recommended_templates: ['saas-feature-bento', 'personal-brand-story', 'before-after-case'],
    pipeline_steps: [
      { step: 1, command: 'reels edit-flow start-brief --project-dir ./work', purpose: 'Chốt thông điệp ra mắt, nền tảng đăng và CTA trọng tâm' },
      { step: 2, command: 'reels audio-enhance <video> --preset voiceover --out ./work/clean-audio.mp4', purpose: 'Khử tiếng ồn phòng và làm ấm giọng mic laptop' },
      { step: 3, command: 'reels export-multi ./work/clean-audio.mp4 --out-dir ./work/launch-pack --aspects 16:9,1:1,4:5,9:16', purpose: 'Xuất đồng bộ cho Product Hunt, X, LinkedIn và Reels' },
      { step: 4, command: 'reels check ./work/launch-pack/launch-16x9.mp4', purpose: 'Kiểm định -14 LUFS, 0 clipping và 0 khung đen trước giờ đăng' },
    ],
  }),
  'vibe-coders': Object.freeze({
    id: 'vibe-coders',
    label_vi: 'Vibe Coder — Coding Agent Tự Cắt Demo Ngay Trong Repo',
    headline_vi: 'Mô tả demo bằng câu tự nhiên, để agent xem filmstrip, cắt khoảng lặng, tua nhanh spinner và xuất 9:16.',
    guide_slug: 'builder-vibe-coder',
    target_duration_sec: 30,
    recommended_aspects: ['9:16', '16:9'],
    target_platforms: ['tiktok', 'instagram-reels', 'x', 'github'],
    recommended_templates: ['saas-feature-bento', 'comic-hype', 'step-by-step-recipe'],
    pipeline_steps: [
      { step: 1, command: 'reels edit-flow submit-brief --project-dir ./work --goal "Demo ứng dụng mới 30s" --platform tiktok --target-sec 30', purpose: 'Khóa mục tiêu ngắn gọn cho agent' },
      { step: 2, command: 'reels filmstrip <video> --out ./work/strip.jpg --dedup', purpose: 'Cho agent nhìn trực tiếp từng màn hình ứng dụng' },
      { step: 3, command: 'reels speed-ramp <video> --rate 2.5 --keep-pitch --out ./work/snappy.mp4', purpose: 'Đẩy nhanh đoạn gõ lệnh và tải trang để giữ nhịp' },
      { step: 4, command: 'reels compress-target ./work/snappy.mp4 --platform discord --out ./work/share-demo.mp4', purpose: 'Xuất bản gọn nhẹ đăng ngay lên cộng đồng' },
    ],
  }),
  'growth-marketers': Object.freeze({
    id: 'growth-marketers',
    label_vi: 'Growth Marketer — 5 Biến Thể Hook Khác Cấu Trúc & AI Board Notes',
    headline_vi: 'Sinh 5 biến thể quảng cáo khác hẳn bố cục, kiểm cứng vùng an toàn 14%/25% và lưu hook thắng cho vòng sau.',
    guide_slug: 'builder-growth',
    target_duration_sec: 15,
    recommended_aspects: ['9:16', '4:5', '1:1'],
    target_platforms: ['instagram-reels', 'tiktok', 'youtube-shorts'],
    recommended_templates: ['ecommerce-flash-sale', 'before-after-case', 'comic-hype', 'fnb-menu-promo'],
    pipeline_steps: [
      { step: 1, command: 'reels style-profile get --project-dir ./work', purpose: 'Đọc lại hook thắng và bộ nhận diện từ chiến dịch trước' },
      { step: 2, command: 'reels guide show ad-creative && reels guide show design-pool', purpose: 'Nạp quy chuẩn bố cục quảng cáo trả phí và kho tổ hợp màu/font' },
      { step: 3, command: 'reels ad-variants --brand "Tên Thương Hiệu" --offer "Ưu đãi cốt lõi" --out-dir ./work/ads --count 5', purpose: 'Sinh 5 cấu trúc quảng cáo độc lập kèm bảng so sánh và kiểm vùng an toàn' },
      { step: 4, command: 'reels style-profile set --project-dir ./work --patch \'{"winning_hooks":["Hook thắng vòng 1"]}\'', purpose: 'Lưu kết quả thắng vào hồ sơ dự án để vòng sau tối ưu nhanh hơn' },
    ],
  }),
});

export const DEFAULT_STYLE_PROFILE = Object.freeze({
  schema: 'reels-studio-style-profile/v1',
  brand_name: '',
  palette: {
    bg: '#0B1120',
    surface: '#1E293B',
    accent: '#F97316',
    text: '#F8FAFC',
  },
  fonts: {
    heading: 'Be Vietnam Pro ExtraBold',
    body: 'Inter Medium',
  },
  logo_path: '',
  caption_preset: 'karaoke',
  color_grade: 'natural',
  pacing_sec: 3.0,
  music_mood: 'upbeat-clean',
  aspect: '9:16',
  safe_zone_platform: 'universal',
  notes: [],
  winning_hooks: [],
  off_limits: [],
  ai_may_update: true,
});

function normalizeSearch(input) {
  return String(input ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function parseJsonInput(raw, label) {
  if (raw === undefined || raw === null || raw === false || raw === true) return null;
  if (typeof raw === 'object') return raw;
  const s = String(raw).trim();
  if (!s) return null;
  if (!s.startsWith('{') && !s.startsWith('[')) {
    const abs = path.resolve(s);
    if (fs.existsSync(abs)) {
      const safeFile = assertSafeLocalFile(abs, `${label} JSON file`);
      try {
        return JSON.parse(fs.readFileSync(safeFile, 'utf8'));
      } catch (err) {
        throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid JSON file for ${label}: ${err.message}`);
      }
    }
  }
  try {
    return JSON.parse(s);
  } catch (err) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid JSON for ${label}: ${err.message}`);
  }
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function mergeStyleProfiles(base, patch) {
  const out = deepClone(base && typeof base === 'object' ? base : {});
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return out;
  for (const [k, v] of Object.entries(patch)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (v === null) {
      delete out[k];
    } else if (Array.isArray(v)) {
      out[k] = deepClone(v);
    } else if (typeof v === 'object') {
      out[k] = mergeStyleProfiles(out[k] && typeof out[k] === 'object' && !Array.isArray(out[k]) ? out[k] : {}, v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function resolveEditFlowPath(projectDir) {
  const absProj = path.resolve(projectDir || process.cwd());
  ensureDirSafe(absProj, absProj);
  ensureDirSafe(path.join(absProj, '.reels-studio'), absProj);
  return {
    root: absProj,
    file: ensureContainedNonSymlink(path.join('.reels-studio', 'edit-flow.json'), absProj),
  };
}

function resolveStyleProfilePath(scope, projectDir) {
  if (scope === 'global') {
    const home = ensureHomeDir();
    return {
      root: home,
      file: ensureContainedNonSymlink('style-profile.json', home),
    };
  }
  const absProj = path.resolve(projectDir || process.cwd());
  ensureDirSafe(absProj, absProj);
  ensureDirSafe(path.join(absProj, '.reels-studio'), absProj);
  return {
    root: absProj,
    file: ensureContainedNonSymlink(path.join('.reels-studio', 'style-profile.json'), absProj),
  };
}

function readJsonFileSafe(filePath, fallback) {
  if (!fs.existsSync(filePath)) return deepClone(fallback);
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : deepClone(fallback);
  } catch (err) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Corrupted JSON state at ${filePath}: ${err.message}`);
  }
}

function createInitialFlowState(projectDir) {
  return {
    schema: 'reels-studio-edit-flow/v1',
    version: FLOW_SCHEMA_VERSION,
    project_dir: path.resolve(projectDir || process.cwd()),
    stage: 'brief',
    brief: null,
    plan: null,
    approvals_required: [],
    approvals_granted: { script: false, rough: false },
    guides_read: [],
    last_assemble: null,
    changed_count: 0,
    undo_stack: [],
    redo_stack: [],
    checkpoints: [],
    updated_at: new Date().toISOString(),
  };
}

function snapshotCoreState(state) {
  return {
    stage: state.stage,
    brief: deepClone(state.brief),
    plan: deepClone(state.plan),
    approvals_required: [...(state.approvals_required || [])],
    approvals_granted: { ...(state.approvals_granted || { script: false, rough: false }) },
    guides_read: [...(state.guides_read || [])],
    last_assemble: deepClone(state.last_assemble),
    exported_at: state.exported_at || null,
    exported_out: state.exported_out || null,
  };
}

function applyCoreSnapshot(state, snap) {
  state.stage = snap.stage;
  state.brief = deepClone(snap.brief);
  state.plan = deepClone(snap.plan);
  state.approvals_required = [...(snap.approvals_required || [])];
  state.approvals_granted = { ...(snap.approvals_granted || { script: false, rough: false }) };
  state.guides_read = [...(snap.guides_read || [])];
  state.last_assemble = deepClone(snap.last_assemble);
  state.exported_at = snap.exported_at || null;
  state.exported_out = snap.exported_out || null;
}

function reconcileAssembledArtifactIntegrity(state) {
  if (!state.last_assemble?.out || !state.last_assemble?.sha256) {
    return { intact: true, invalidated: false };
  }
  const expectedOut = path.resolve(String(state.last_assemble.out));
  let actualSha = null;
  try {
    const verified = assertSafeLocalFile(expectedOut, 'Assembled video');
    actualSha = sha256File(verified);
  } catch {
    actualSha = null;
  }
  if (actualSha !== state.last_assemble.sha256) {
    state.approvals_granted = { ...(state.approvals_granted || { script: false, rough: false }), rough: false };
    state.exported_at = null;
    state.exported_out = null;
    if (['rough_checkpoint', 'polish', 'export'].includes(state.stage)) {
      state.stage = 'structure';
    }
    return { intact: false, invalidated: true, expected_sha256: state.last_assemble.sha256, actual_sha256: actualSha };
  }
  return { intact: true, invalidated: false, actual_sha256: actualSha };
}

function pushUndoSnapshot(state, label) {
  state.undo_stack = Array.isArray(state.undo_stack) ? state.undo_stack : [];
  state.undo_stack.push({
    label,
    at: new Date().toISOString(),
    snapshot: snapshotCoreState(state),
  });
  if (state.undo_stack.length > MAX_UNDO_HISTORY) {
    state.undo_stack = state.undo_stack.slice(-MAX_UNDO_HISTORY);
  }
  state.redo_stack = [];
  state.changed_count = Number(state.changed_count || 0) + 1;
}

function loadFlowState(projectDir) {
  const { root, file } = resolveEditFlowPath(projectDir);
  const state = readJsonFileSafe(file, createInitialFlowState(root));
  return { root, file, state };
}

function saveFlowState(root, file, state) {
  state.updated_at = new Date().toISOString();
  safeWriteText(file, `${JSON.stringify(state, null, 2)}\n`, { rootDir: root });
}

export function computeNextRequiredStep(state) {
  switch (state.stage) {
    case 'brief':
      return 'submit-brief';
    case 'plan':
      return 'submit-plan';
    case 'script_checkpoint':
      return 'approve --stage script';
    case 'structure':
      return 'assemble';
    case 'rough_checkpoint':
      return 'approve --stage rough';
    case 'polish':
      return 'polish & check -> export';
    case 'export':
      return 'done';
    default:
      return 'start-brief';
  }
}

export function lintEditPlanBeats(beats) {
  if (!Array.isArray(beats) || beats.length === 0) {
    return {
      ok: false,
      issues: ['Danh sách beats rỗng: cần ít nhất 1 nhịp cắt có mốc thời gian hợp lệ.'],
      normalized_beats: [],
      script: '',
      total_duration_sec: 0,
    };
  }
  if (beats.length > MAX_PLAN_BEATS) {
    return {
      ok: false,
      issues: [`Số nhịp vượt trần cho phép (${beats.length} > ${MAX_PLAN_BEATS}).`],
      normalized_beats: [],
      script: '',
      total_duration_sec: 0,
    };
  }

  const issues = [];
  const normalized = [];
  const scriptParts = [];
  let totalDur = 0;

  for (let i = 0; i < beats.length; i++) {
    const raw = beats[i] || {};
    const idx = i + 1;
    const kind = raw.kind === 'visual' ? 'visual' : 'speech';
    const mediaId = String(raw.media_id || raw.mediaId || 'main').trim();
    const start = Number(raw.start);
    const end = Number(raw.end);
    const text = String(raw.text || '').trim();
    const why = String(raw.why || '').trim();
    const source = raw.source ? String(raw.source).trim() : null;

    if (!mediaId) {
      issues.push(`Beat #${idx}: thiếu media_id.`);
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
      issues.push(`Beat #${idx}: mốc thời gian không hợp lệ (start=${raw.start}, end=${raw.end}).`);
      continue;
    }
    if (end - start < 0.08) {
      issues.push(`Beat #${idx}: độ dài beat quá ngắn (${(end - start).toFixed(3)}s < 0.08s).`);
    }

    if (kind === 'speech') {
      if (!text) {
        issues.push(`Beat #${idx} (speech): thiếu trường text nguyên văn từ transcript; nếu là cảnh hành động không lời hãy đặt kind:"visual".`);
      } else {
        const cleanTokens = text.replace(/[.,!?;:"'()\[\]]+$/g, '').trim().split(/\s+/).filter(Boolean);
        const lastWord = cleanTokens.length ? cleanTokens[cleanTokens.length - 1].toLowerCase() : '';
        if (lastWord && TRAILING_FRAGMENT_WORDS.has(lastWord) && !/[.!?]$/.test(text)) {
          issues.push(`Beat #${idx}: câu nói có dấu hiệu bị cắt giữa chừng ở từ "${lastWord}" ("${text.slice(-36)}").`);
        }
        scriptParts.push(text);
      }
    } else {
      scriptParts.push(text ? `[VISUAL: ${text}]` : '[VISUAL]');
    }

    totalDur += end - start;
    normalized.push({
      index: idx,
      media_id: mediaId,
      source,
      start: Number(start.toFixed(3)),
      end: Number(end.toFixed(3)),
      duration: Number((end - start).toFixed(3)),
      kind,
      text,
      why,
    });
  }

  // Check dangling ordinal references across spoken beats
  const spokenJoined = normalized
    .filter((b) => b.kind === 'speech')
    .map((b) => normalizeSearch(b.text))
    .join(' ');
  const hasSecond = /\b(thu hai|buoc 2|dieu thu hai|the second|secondly)\b/.test(spokenJoined);
  const hasFirst = /\b(thu nhat|buoc 1|dieu dau tien|dau tien|the first|firstly)\b/.test(spokenJoined);
  if (hasSecond && !hasFirst) {
    issues.push('Mạch kịch bản hụt mốc mở đầu: có nhắc tới ý "thứ hai / second" nhưng không thấy ý "thứ nhất / first".');
  }

  return {
    ok: issues.length === 0,
    issues,
    normalized_beats: normalized,
    script: scriptParts.join(' '),
    total_duration_sec: Number(totalDur.toFixed(3)),
  };
}

function buildEditRecipe(brief) {
  const platform = String(brief.platform || 'reels').toLowerCase();
  const isVertical = ['reels', 'tiktok', 'shorts', 'instagram-reels', 'youtube-shorts', 'pinterest'].includes(platform);
  const aspect = brief.aspect || (platform === 'linkedin' || platform === 'feed-4x5' ? '4:5' : (isVertical ? '9:16' : '16:9'));
  const targetSec = Number(brief.target_sec) || (brief.kind === 'ad' ? 15 : (isVertical ? 35 : 60));

  if (brief.kind === 'ad') {
    return {
      kind: 'ad',
      aspect,
      target_duration_sec: targetSec,
      structure: 'layered-brand-collage',
      safe_zone_rule: 'Giữ trống >= 14% trên và >= 25% dưới; không đặt chữ đè lên khuôn mặt.',
      variant_recommendation: 5,
      caption_preset: 'hormozi',
      audio_target_lufs: -14,
      recommended_next_commands: [
        'reels ad-variants --brand ... --offer ... --out-dir ./work/ads --count 5',
        'reels edit-flow submit-plan --project-dir ...',
      ],
    };
  }
  return {
    kind: 'edit',
    aspect,
    target_duration_sec: targetSec,
    pacing_sec: targetSec <= 35 ? 2.8 : 3.6,
    caption_preset: brief.captions === false ? 'none' : (isVertical ? 'karaoke' : 'editorial'),
    color_grade: brief.tone === 'dramatic' ? 'noir-contrast' : 'clean-natural',
    music_duck_db: 18,
    audio_target_lufs: -14,
    recommended_next_commands: [
      'reels filmstrip <video> --out ./work/filmstrip.jpg --dedup',
      'reels audio-levels <video>',
      'reels edit-flow submit-plan --project-dir ... --summary ... --beats ...',
    ],
  };
}

export function getEffectiveStyleProfile({ projectDir } = {}) {
  const globalLoc = resolveStyleProfilePath('global');
  const globalData = readJsonFileSafe(globalLoc.file, {});
  let projectData = {};
  let projectFile = null;
  if (projectDir) {
    const projLoc = resolveStyleProfilePath('project', projectDir);
    projectFile = projLoc.file;
    projectData = readJsonFileSafe(projLoc.file, {});
  }
  const effective = mergeStyleProfiles(mergeStyleProfiles(DEFAULT_STYLE_PROFILE, globalData), projectData);
  return {
    ok: true,
    zero_paywall: ZERO_PAYWALL,
    global_file: globalLoc.file,
    project_file: projectFile,
    global: globalData,
    project: projectData,
    effective,
  };
}

export function updateStyleProfile({ patch, scope = 'project', projectDir, caller = 'human' } = {}) {
  const normScope = scope === 'global' ? 'global' : 'project';
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'Style profile update requires a JSON object patch.');
  }
  const current = getEffectiveStyleProfile({ projectDir });
  const isToggleOnly = Object.keys(patch).every((k) => k === 'ai_may_update');
  if (caller === 'agent' && current.effective.ai_may_update === false && !isToggleOnly) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      'AI updates are paused on this style profile (ai_may_update=false). Ask the owner to re-enable before updating notes.',
    );
  }
  const loc = resolveStyleProfilePath(normScope, projectDir);
  const existing = readJsonFileSafe(loc.file, {});
  const updated = mergeStyleProfiles(existing, patch);
  updated.updated_at = new Date().toISOString();
  safeWriteText(loc.file, `${JSON.stringify(updated, null, 2)}\n`, { rootDir: loc.root });
  const after = getEffectiveStyleProfile({ projectDir });
  return {
    ok: true,
    scope: normScope,
    changed: true,
    file: loc.file,
    updated,
    effective: after.effective,
  };
}

export function resetStyleProfile({ scope = 'project', projectDir } = {}) {
  const normScope = scope === 'global' ? 'global' : 'project';
  const loc = resolveStyleProfilePath(normScope, projectDir);
  if (fs.existsSync(loc.file)) {
    fs.unlinkSync(loc.file);
  }
  const after = getEffectiveStyleProfile({ projectDir });
  return {
    ok: true,
    scope: normScope,
    changed: true,
    file: loc.file,
    effective: after.effective,
  };
}

async function assembleBeatsWithFfmpeg({ beats, mediaMap, fallbackSource, outPath, fps, width, height }) {
  const absOut = path.resolve(outPath);
  const uniqueSources = [];
  const sourceIndexMap = new Map();
  const resolvedBeats = [];

  for (const beat of beats) {
    const srcCandidate = beat.source || (mediaMap && mediaMap[beat.media_id]) || fallbackSource;
    if (!srcCandidate) {
      throw new ReelsStudioError(
        ERROR_CODES.SOURCE_INVALID,
        `Beat #${beat.index} (media_id="${beat.media_id}") has no mapped video file. Pass --source <file> or --media-map '{"${beat.media_id}":"/path/to.mp4"}'.`,
      );
    }
    const absSrc = assertSafeLocalFile(srcCandidate, `Beat #${beat.index} source file`);
    guardNotOverwriteSource(absOut, [absSrc]);
    guardNotOverwriteSource(`${absOut}.provenance.json`, [absSrc]);
    if (!sourceIndexMap.has(absSrc)) {
      const probe = await probeMedia(absSrc);
      sourceIndexMap.set(absSrc, { idx: uniqueSources.length, abs: absSrc, probe });
      uniqueSources.push(sourceIndexMap.get(absSrc));
    }
    resolvedBeats.push({ beat, src: sourceIndexMap.get(absSrc) });
  }

  const firstProbe = uniqueSources[0].probe;
  const targetW = Math.max(64, Math.round((Number(width) || firstProbe.width || 1080) / 2) * 2);
  const targetH = Math.max(64, Math.round((Number(height) || firstProbe.height || 1920) / 2) * 2);
  const targetFps = Math.max(15, Math.min(60, Number(fps) || Math.round(firstProbe.fps || 30)));
  const anyAudio = uniqueSources.some((s) => Boolean(s.probe.audioStream));

  return withSafeTempDir('reels-assemble-', async (tmpDir) => {
    const tmpOut = path.join(tmpDir, 'assembled.mp4');
    const args = ['-y', '-hide_banner', '-loglevel', 'error'];
    for (const s of uniqueSources) {
      args.push('-protocol_whitelist', 'file,pipe', '-i', s.abs);
    }

    const filterParts = [];
    const concatInputs = [];
    const joinPoints = [];
    let tlCursor = 0;

    for (let i = 0; i < resolvedBeats.length; i++) {
      const { beat, src } = resolvedBeats[i];
      const maxDur = Math.max(0.1, Number(src.probe.duration) || beat.end);
      const start = Math.max(0, Math.min(maxDur - 0.05, beat.start));
      const end = Math.max(start + 0.05, Math.min(maxDur, beat.end));
      const dur = end - start;
      if (i > 0) joinPoints.push(Number(tlCursor.toFixed(3)));
      tlCursor += dur;

      filterParts.push(
        `[${src.idx}:v]trim=start=${start.toFixed(3)}:end=${end.toFixed(3)},setpts=PTS-STARTPTS,fps=${targetFps},scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:color=#0B1120,setsar=1[v${i}]`,
      );
      if (anyAudio) {
        if (src.probe.audioStream) {
          filterParts.push(
            `[${src.idx}:a]atrim=start=${start.toFixed(3)}:end=${end.toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo[a${i}]`,
          );
        } else {
          filterParts.push(
            `anullsrc=r=48000:cl=stereo:d=${dur.toFixed(3)},asetpts=PTS-STARTPTS[a${i}]`,
          );
        }
        concatInputs.push(`[v${i}][a${i}]`);
      } else {
        concatInputs.push(`[v${i}]`);
      }
    }

    if (anyAudio) {
      filterParts.push(`${concatInputs.join('')}concat=n=${resolvedBeats.length}:v=1:a=1[vout][aout]`);
    } else {
      filterParts.push(`${concatInputs.join('')}concat=n=${resolvedBeats.length}:v=1:a=0[vout]`);
    }

    args.push('-filter_complex', filterParts.join(';'));
    args.push('-map', '[vout]');
    if (anyAudio) {
      args.push('-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2');
    } else {
      args.push('-an');
    }
    args.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '20', '-movflags', '+faststart', tmpOut);

    await runCmd('ffmpeg', args, { timeoutMs: 180_000, errorCode: ERROR_CODES.RENDER_FAILED });

    const outProbe = await probeMedia(tmpOut);
    const provPath = path.join(tmpDir, 'provenance.json');
    const provPayload = {
      reels_studio_version: VERSION,
      license: 'MIT',
      zero_watermark: ZERO_WATERMARK,
      zero_paywall: ZERO_PAYWALL,
      command: 'edit-flow assemble',
      created_at: new Date().toISOString(),
      output: absOut,
      output_sha256: sha256File(tmpOut),
      beats_count: resolvedBeats.length,
      join_points_sec: joinPoints,
      sources: uniqueSources.map((s) => ({ path: s.abs, sha256: sha256File(s.abs) })),
    };
    fs.writeFileSync(provPath, `${JSON.stringify(provPayload, null, 2)}\n`, 'utf8');

    const destProv = `${absOut}.provenance.json`;
    const allSrcPaths = uniqueSources.map((s) => s.abs);
    guardNotOverwriteSource(absOut, allSrcPaths);
    guardNotOverwriteSource(destProv, allSrcPaths);
    publishTransaction([
      { stagedPath: tmpOut, destPath: absOut, sources: allSrcPaths },
      { stagedPath: provPath, destPath: destProv, sources: allSrcPaths },
    ], { sources: allSrcPaths });

    return {
      out: absOut,
      provenance: destProv,
      sha256: provPayload.output_sha256,
      duration_sec: Number((outProbe.duration || tlCursor).toFixed(3)),
      width: outProbe.width || targetW,
      height: outProbe.height || targetH,
      fps: outProbe.fps || targetFps,
      beats_assembled: resolvedBeats.length,
      join_points_sec: joinPoints,
    };
  });
}

async function handleEditFlow(args, flags) {
  const action = String(args[0] || flags.action || 'status').trim().toLowerCase();
  const projectDir = flags['project-dir'] || flags.project || process.cwd();

  if (action === 'status') {
    const { file, state } = loadFlowState(projectDir);
    return {
      action: 'status',
      state_file: file,
      stage: state.stage,
      next_required_step: computeNextRequiredStep(state),
      has_brief: Boolean(state.brief),
      has_plan: Boolean(state.plan),
      beats_count: state.plan?.beats?.length || 0,
      approvals_required: state.approvals_required || [],
      approvals_granted: state.approvals_granted || { script: false, rough: false },
      guides_read: state.guides_read || [],
      changed_count: state.changed_count || 0,
      undo_depth: state.undo_stack?.length || 0,
      redo_depth: state.redo_stack?.length || 0,
      checkpoints: (state.checkpoints || []).map((c) => ({ id: c.id, label: c.label, created_at: c.created_at, stage: c.snapshot?.stage })),
      last_assemble: state.last_assemble || null,
      zero_paywall: ZERO_PAYWALL,
      zero_watermark: ZERO_WATERMARK,
    };
  }

  if (action === 'start-brief') {
    const kind = String(flags.kind || 'edit').trim().toLowerCase();
    if (!['edit', 'ad'].includes(kind)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid --kind "${kind}". Use "edit" or "ad".`);
    }
    const profile = getEffectiveStyleProfile({ projectDir });
    const questions = kind === 'ad'
      ? [
          { key: 'brand_name', required: true, question: 'Tên thương hiệu hoặc sản phẩm cần quảng cáo là gì?', default: profile.effective.brand_name || null },
          { key: 'brand_colors', required: true, question: 'Bảng màu thương hiệu (mã hex chính, nền, nhấn CTA)?', default: [profile.effective.palette.bg, profile.effective.palette.accent, profile.effective.palette.text] },
          { key: 'offer', required: true, question: 'Lời đề nghị cốt lõi (ưu đãi, lợi ích số liệu, cam kết) là gì?', default: null },
          { key: 'platform', required: true, question: 'Kênh chạy chính (reels | tiktok | shorts | feed-4x5 | feed-1x1)?', default: 'reels' },
          { key: 'brand_fonts', required: false, question: 'Font thương hiệu ưa thích (hỗ trợ dấu tiếng Việt)?', default: profile.effective.fonts },
          { key: 'audience', required: false, question: 'Tệp khách hàng mục tiêu và nỗi đau lớn nhất của họ?', default: 'Người kinh doanh / chủ shop' },
          { key: 'off_limits', required: false, question: 'Những cụm từ, hình ảnh hoặc cam kết cấm dùng?', default: profile.effective.off_limits || [] },
          { key: 'variant_count', required: false, question: 'Số biến thể cấu trúc muốn tạo (khuyến nghị 5)?', default: 5 },
          { key: 'approvals', required: false, question: 'Có muốn dừng duyệt kịch bản / bản dựng thô không? ([] = tự động trọn gói)', default: [] },
        ]
      : [
          { key: 'goal', required: true, question: 'Mục tiêu chính của video này là gì (demo, chia sẻ, bán hàng, changelog)?', default: null },
          { key: 'platform', required: true, question: 'Nền tảng đăng chính (reels | tiktok | shorts | youtube | linkedin | github | x)?', default: profile.effective.safe_zone_platform === 'universal' ? 'reels' : profile.effective.safe_zone_platform },
          { key: 'target_sec', required: false, question: 'Thời lượng mong muốn (giây)?', default: 30 },
          { key: 'tone', required: false, question: 'Sắc thái dựng (direct | energetic | calm | editorial | dramatic)?', default: 'direct' },
          { key: 'captions', required: false, question: 'Gắn phụ đề karaoke/editorial tự động?', default: true },
          { key: 'approvals', required: false, question: 'Điểm dừng duyệt ([] tự động, ["rough"], hoặc ["script","rough"])?', default: [] },
          { key: 'save_default', required: false, question: 'Lưu làm cấu hình mặc định trong style-profile?', default: false },
        ];

    return {
      action: 'start-brief',
      kind,
      changed: false,
      questions,
      saved_style_profile: profile.effective,
      recommended_guides: kind === 'ad' ? ['ad-creative', 'design-pool', 'hook-taxonomy'] : ['workflow', 'editing', 'short-form-vertical'],
      next_required_step: 'submit-brief',
    };
  }

  if (action === 'submit-brief') {
    const { root, file, state } = loadFlowState(projectDir);
    const parsedAnswers = parseJsonInput(flags.answers, 'answers') || {};
    const kind = String(flags.kind || parsedAnswers.kind || 'edit').trim().toLowerCase();
    if (!['edit', 'ad'].includes(kind)) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid brief kind "${kind}". Use "edit" or "ad".`);
    }

    const platform = String(flags.platform || parsedAnswers.platform || '').trim();
    const goal = String(flags.goal || parsedAnswers.goal || (kind === 'ad' ? 'Quảng cáo chuyển đổi trả phí' : '')).trim();
    const brandName = String(flags['brand-name'] || parsedAnswers.brand_name || parsedAnswers.brandName || '').trim();
    const offer = String(flags.offer || parsedAnswers.offer || '').trim();
    const rawColors = flags['brand-colors'] || parsedAnswers.brand_colors || parsedAnswers.brandColors;
    const brandColors = Array.isArray(rawColors)
      ? rawColors
      : (typeof rawColors === 'string' && rawColors.trim() ? rawColors.split(',').map((s) => s.trim()).filter(Boolean) : []);

    if (kind === 'edit') {
      if (!goal || !platform) {
        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          'submit-brief (kind=edit) requires both --goal and --platform.',
          { hint: 'Run `reels edit-flow start-brief` first to see required fields.' },
        );
      }
    } else {
      if (!brandName || !offer || !platform || brandColors.length === 0) {
        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          'submit-brief (kind=ad) requires --brand-name, --brand-colors, --offer, and --platform.',
          { hint: 'Never invent a brand or offer; collect them from the owner first.' },
        );
      }
      const guidesRead = new Set(state.guides_read || []);
      const adReady = flags['ad-guides-read'] || (guidesRead.has('ad-creative') && guidesRead.has('design-pool'));
      if (!adReady) {
        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          'Paid-social ad brief requires reading guides "ad-creative" and "design-pool" first (call `reels guide show ad-creative --project-dir ...` and `reels guide show design-pool --project-dir ...`).',
        );
      }
    }

    const rawApprovals = flags.approvals ?? parsedAnswers.approvals ?? [];
    const approvalsList = Array.isArray(rawApprovals)
      ? rawApprovals.map((s) => String(s).trim().toLowerCase()).filter((s) => s === 'script' || s === 'rough')
      : String(rawApprovals)
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter((s) => s === 'script' || s === 'rough');

    const brief = {
      kind,
      goal,
      platform,
      target_sec: Number(flags['target-sec'] || parsedAnswers.target_sec || (kind === 'ad' ? 15 : 30)),
      tone: String(flags.tone || parsedAnswers.tone || 'direct'),
      captions: flags.captions === 'false' || parsedAnswers.captions === false ? false : true,
      brand_name: brandName || null,
      brand_colors: brandColors,
      offer: offer || null,
      audience: String(flags.audience || parsedAnswers.audience || '').trim() || null,
      submitted_at: new Date().toISOString(),
    };
    const recipe = buildEditRecipe(brief);

    pushUndoSnapshot(state, `submit-brief:${kind}`);
    state.brief = brief;
    state.plan = null;
    state.last_assemble = null;
    state.exported_at = null;
    state.approvals_required = approvalsList;
    state.approvals_granted = { script: false, rough: false };
    state.stage = 'plan';
    saveFlowState(root, file, state);

    let savedDefault = false;
    if (flags['save-default'] || parsedAnswers.save_default || parsedAnswers.saveAsDefault) {
      updateStyleProfile({
        scope: 'global',
        projectDir: root,
        patch: {
          brand_name: brief.brand_name || undefined,
          aspect: recipe.aspect,
          caption_preset: recipe.caption_preset,
          safe_zone_platform: ['tiktok', 'reels', 'shorts'].includes(platform) ? platform : 'universal',
        },
      });
      savedDefault = true;
    }

    return {
      action: 'submit-brief',
      changed: true,
      stage: state.stage,
      next_required_step: computeNextRequiredStep(state),
      brief,
      recipe,
      saved_default_profile: savedDefault,
      state_file: file,
    };
  }

  if (action === 'submit-plan') {
    const { root, file, state } = loadFlowState(projectDir);
    if (!state.brief) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        'Cannot submit edit plan before submitting a brief. Complete `submit-brief` first.',
        { detail: { stage: state.stage, next_required_step: 'submit-brief' } },
      );
    }
    const summary = String(flags.summary || '').trim();
    if (!summary) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'submit-plan requires --summary describing what the footage contains.');
    }
    const beatsRaw = parseJsonInput(flags.beats, 'beats');
    const lint = lintEditPlanBeats(beatsRaw);
    if (!lint.ok) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Edit plan rejected by coherence lint (${lint.issues.length} issue(s)): ${lint.issues.join(' | ')}`,
        { detail: { issues: lint.issues, script_preview: lint.script } },
      );
    }

    pushUndoSnapshot(state, `submit-plan:${lint.normalized_beats.length}-beats`);
    state.plan = {
      summary,
      dropping: String(flags.dropping || '').trim(),
      beats: lint.normalized_beats,
      script: lint.script,
      total_duration_sec: lint.total_duration_sec,
      submitted_at: new Date().toISOString(),
    };
    state.approvals_granted.script = false;
    state.approvals_granted.rough = false;
    state.last_assemble = null;
    state.exported_at = null;
    state.stage = (state.approvals_required || []).includes('script') ? 'script_checkpoint' : 'structure';
    saveFlowState(root, file, state);

    return {
      action: 'submit-plan',
      changed: true,
      stage: state.stage,
      next_required_step: computeNextRequiredStep(state),
      beats_count: lint.normalized_beats.length,
      total_duration_sec: lint.total_duration_sec,
      script: lint.script,
      plan: state.plan,
      state_file: file,
    };
  }

  if (action === 'approve') {
    const { root, file, state } = loadFlowState(projectDir);
    const targetStage = String(flags.stage || args[1] || '').trim().toLowerCase();
    if (targetStage === 'script') {
      if (state.stage !== 'script_checkpoint') {
        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Script approval is only valid at stage "script_checkpoint" (current: "${state.stage}").`,
        );
      }
      pushUndoSnapshot(state, 'approve:script');
      state.approvals_granted.script = true;
      state.stage = 'structure';
      saveFlowState(root, file, state);
      return { action: 'approve', approved: 'script', changed: true, stage: state.stage, next_required_step: computeNextRequiredStep(state) };
    }
    if (targetStage === 'rough') {
      if (state.stage !== 'rough_checkpoint') {
        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Rough approval is only valid at stage "rough_checkpoint" (current: "${state.stage}").`,
        );
      }
      pushUndoSnapshot(state, 'approve:rough');
      state.approvals_granted.rough = true;
      state.stage = 'polish';
      saveFlowState(root, file, state);
      return { action: 'approve', approved: 'rough', changed: true, stage: state.stage, next_required_step: computeNextRequiredStep(state) };
    }
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'approve requires --stage script|rough.');
  }

  if (action === 'assemble') {
    const { root, file, state } = loadFlowState(projectDir);
    if (!state.brief || !state.plan || !['structure', 'rough_checkpoint', 'polish'].includes(state.stage)) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Refused assemble: edit flow is at stage "${state.stage}". Complete "${computeNextRequiredStep(state)}" first.`,
        { detail: { stage: state.stage, next_required_step: computeNextRequiredStep(state) } },
      );
    }
    if ((state.approvals_required || []).includes('script') && !state.approvals_granted?.script) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        'Refused assemble: waiting for script checkpoint approval (`reels edit-flow approve --stage script`).',
        { detail: { stage: state.stage, next_required_step: 'approve --stage script' } },
      );
    }
    if (!flags.out) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'assemble requires --out <output.mp4>.');
    }
    const mediaMap = parseJsonInput(flags['media-map'], 'media-map') || {};
    const assembled = await assembleBeatsWithFfmpeg({
      beats: state.plan.beats,
      mediaMap,
      fallbackSource: flags.source || flags.input || null,
      outPath: flags.out,
      fps: flags.fps,
      width: flags.width,
      height: flags.height,
    });

    pushUndoSnapshot(state, 'assemble');
    state.approvals_granted.rough = false;
    state.exported_at = null;
    state.last_assemble = assembled;
    state.stage = (state.approvals_required || []).includes('rough') ? 'rough_checkpoint' : 'polish';
    saveFlowState(root, file, state);

    return {
      action: 'assemble',
      changed: true,
      stage: state.stage,
      next_required_step: computeNextRequiredStep(state),
      script: state.plan.script,
      ...assembled,
    };
  }

  if (action === 'checkpoint') {
    const { root, file, state } = loadFlowState(projectDir);
    const id = `cp-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const label = String(flags.label || args[1] || `checkpoint-${(state.checkpoints?.length || 0) + 1}`).trim();
    state.checkpoints = Array.isArray(state.checkpoints) ? state.checkpoints : [];
    const entry = { id, label, created_at: new Date().toISOString(), snapshot: snapshotCoreState(state) };
    state.checkpoints.push(entry);
    if (state.checkpoints.length > MAX_CHECKPOINTS) {
      state.checkpoints = state.checkpoints.slice(-MAX_CHECKPOINTS);
    }
    saveFlowState(root, file, state);
    return { action: 'checkpoint', changed: true, id, label, stage: state.stage, checkpoints_count: state.checkpoints.length };
  }

  if (action === 'restore') {
    const { root, file, state } = loadFlowState(projectDir);
    const id = String(flags.id || args[1] || '').trim();
    if (!id) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'restore requires --id <checkpointId>.');
    }
    const found = (state.checkpoints || []).find((c) => c.id === id);
    if (!found) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Checkpoint not found: "${id}".`);
    }
    pushUndoSnapshot(state, `restore:${id}`);
    applyCoreSnapshot(state, found.snapshot);
    const integrity = reconcileAssembledArtifactIntegrity(state);
    saveFlowState(root, file, state);
    return {
      action: 'restore',
      changed: true,
      restored_id: id,
      label: found.label,
      stage: state.stage,
      artifact_integrity: integrity,
      next_required_step: computeNextRequiredStep(state),
    };
  }

  if (action === 'undo') {
    const { root, file, state } = loadFlowState(projectDir);
    if (!Array.isArray(state.undo_stack) || state.undo_stack.length === 0) {
      return { action: 'undo', changed: false, stage: state.stage, reason: 'Undo stack is empty.' };
    }
    const prev = state.undo_stack.pop();
    state.redo_stack = Array.isArray(state.redo_stack) ? state.redo_stack : [];
    state.redo_stack.push({ label: prev.label, at: new Date().toISOString(), snapshot: snapshotCoreState(state) });
    applyCoreSnapshot(state, prev.snapshot);
    const integrity = reconcileAssembledArtifactIntegrity(state);
    saveFlowState(root, file, state);
    return {
      action: 'undo',
      changed: true,
      reverted_step: prev.label,
      stage: state.stage,
      artifact_integrity: integrity,
      undo_depth: state.undo_stack.length,
      redo_depth: state.redo_stack.length,
    };
  }

  if (action === 'redo') {
    const { root, file, state } = loadFlowState(projectDir);
    if (!Array.isArray(state.redo_stack) || state.redo_stack.length === 0) {
      return { action: 'redo', changed: false, stage: state.stage, reason: 'Redo stack is empty.' };
    }
    const next = state.redo_stack.pop();
    state.undo_stack = Array.isArray(state.undo_stack) ? state.undo_stack : [];
    state.undo_stack.push({ label: next.label, at: new Date().toISOString(), snapshot: snapshotCoreState(state) });
    applyCoreSnapshot(state, next.snapshot);
    const integrity = reconcileAssembledArtifactIntegrity(state);
    saveFlowState(root, file, state);
    return {
      action: 'redo',
      changed: true,
      reapplied_step: next.label,
      stage: state.stage,
      artifact_integrity: integrity,
      undo_depth: state.undo_stack.length,
      redo_depth: state.redo_stack.length,
    };
  }

  if (action === 'export') {
    const { root, file, state } = loadFlowState(projectDir);
    if (state.stage !== 'polish' && state.stage !== 'export') {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Refused export: edit flow is at stage "${state.stage}". Complete "${computeNextRequiredStep(state)}" first.`,
        { detail: { spec_error_code: 'E-reels-studio-v42-001', stage: state.stage, next_required_step: computeNextRequiredStep(state) } },
      );
    }
    if ((state.approvals_required || []).includes('rough') && !state.approvals_granted?.rough) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        'Refused export: waiting for rough checkpoint approval (`reels edit-flow approve --stage rough`).',
        { detail: { spec_error_code: 'E-reels-studio-v42-001', stage: state.stage, next_required_step: 'approve --stage rough' } },
      );
    }
    if (!state.last_assemble?.out || !state.last_assemble?.sha256) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        'Refused export: no verified assembled artifact digest recorded. Run `reels edit-flow assemble` first.',
        { detail: { spec_error_code: 'E-reels-studio-v42-001', stage: state.stage } },
      );
    }
    const expectedOut = path.resolve(String(state.last_assemble.out));
    const verifiedOut = assertSafeLocalFile(expectedOut, 'Assembled video');
    if (flags.out) {
      const requestedOut = assertSafeLocalFile(String(flags.out), 'Export video');
      if (requestedOut !== verifiedOut) {
        throw new ReelsStudioError(
          ERROR_CODES.INPUT_INVALID,
          `Refused export: --out "${requestedOut}" does not match the approved assembled artifact "${verifiedOut}".`,
          { detail: { spec_error_code: 'E-reels-studio-v42-001', expected_out: verifiedOut, requested_out: requestedOut } },
        );
      }
    }
    const actualSha = sha256File(verifiedOut);
    if (actualSha !== state.last_assemble.sha256) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Refused export: assembled artifact digest changed on disk (expected ${state.last_assemble.sha256.slice(0, 12)}, got ${actualSha.slice(0, 12)}). Re-assemble and re-approve before export.`,
        { detail: { spec_error_code: 'E-reels-studio-v42-001', expected_sha256: state.last_assemble.sha256, actual_sha256: actualSha } },
      );
    }
    pushUndoSnapshot(state, 'export');
    state.stage = 'export';
    state.exported_at = new Date().toISOString();
    state.exported_out = verifiedOut;
    saveFlowState(root, file, state);
    return {
      action: 'export',
      changed: true,
      stage: state.stage,
      next_required_step: computeNextRequiredStep(state),
      exported_at: state.exported_at,
      exported_out: verifiedOut,
      verified_sha256: actualSha,
    };
  }

  throw new ReelsStudioError(
    ERROR_CODES.INPUT_INVALID,
    `Unknown edit-flow action "${action}". Use start-brief, submit-brief, submit-plan, approve, status, assemble, export, checkpoint, restore, undo, or redo.`,
  );
}

function handleGuide(args, flags) {
  const rawAction = String(args[0] || flags.action || 'ls').trim().toLowerCase();
  const isDirectSlug = CRAFT_GUIDES.some((g) => g.slug === rawAction);
  const action = isDirectSlug ? 'show' : rawAction;
  const target = isDirectSlug ? rawAction : String(args[1] || flags.topic || flags.slug || '').trim().toLowerCase();

  if (action === 'ls' || action === 'list') {
    const cat = String(flags.category || '').trim().toLowerCase();
    const list = CRAFT_GUIDES.filter((g) => !cat || g.category === cat).map((g) => ({
      slug: g.slug,
      category: g.category,
      title: g.title,
      summary: g.summary,
    }));
    return {
      action: 'ls',
      total: list.length,
      categories: ['operational', 'craft', 'builder'],
      guides: list,
      zero_paywall: ZERO_PAYWALL,
    };
  }

  if (action === 'search') {
    const q = normalizeSearch(args.slice(1).join(' ') || flags.query || flags.q || '');
    if (!q) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'guide search requires a keyword.');
    }
    const hits = CRAFT_GUIDES.filter((g) => {
      const hay = normalizeSearch(`${g.slug} ${g.category} ${g.title} ${g.summary} ${g.body}`);
      return hay.includes(q);
    }).map((g) => ({ slug: g.slug, category: g.category, title: g.title, summary: g.summary }));
    return { action: 'search', query: q, total: hits.length, guides: hits };
  }

  if (action === 'show' || action === 'get') {
    const slug = target || 'index';
    const guide = CRAFT_GUIDES.find((g) => g.slug === slug);
    if (!guide) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Unknown guide topic "${slug}". Run \`reels guide ls\` to list all ${CRAFT_GUIDES.length} guides.`,
      );
    }
    if (flags['project-dir'] || flags.project) {
      const { root, file, state } = loadFlowState(flags['project-dir'] || flags.project);
      state.guides_read = Array.isArray(state.guides_read) ? state.guides_read : [];
      if (!state.guides_read.includes(guide.slug)) {
        state.guides_read.push(guide.slug);
        saveFlowState(root, file, state);
      }
    }
    return {
      action: 'show',
      slug: guide.slug,
      category: guide.category,
      title: guide.title,
      summary: guide.summary,
      recommended_commands: guide.recommended_commands,
      body: guide.body,
      ...(guide.slug === 'design-pool' ? { pool: DESIGN_POOL } : {}),
    };
  }

  throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown guide action "${action}". Use ls, show <slug>, or search <query>.`);
}

function handleStyleProfile(args, flags) {
  const action = String(args[0] || flags.action || 'get').trim().toLowerCase();
  const projectDir = flags['project-dir'] || flags.project || process.cwd();
  const scope = String(flags.scope || 'project').trim().toLowerCase();

  if (action === 'get') {
    return { action: 'get', ...getEffectiveStyleProfile({ projectDir }) };
  }
  if (action === 'set') {
    const patch = parseJsonInput(flags.patch || args[1], 'patch');
    return {
      action: 'set',
      ...updateStyleProfile({
        patch,
        scope,
        projectDir,
        caller: flags.caller === 'agent' ? 'agent' : 'human',
      }),
    };
  }
  if (action === 'reset') {
    return { action: 'reset', ...resetStyleProfile({ scope, projectDir }) };
  }
  throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown style-profile action "${action}". Use get, set, or reset.`);
}

function handleBuilderKit(args, flags) {
  const action = String(args[0] || flags.action || 'ls').trim().toLowerCase();
  if (action === 'ls' || action === 'list') {
    const roles = Object.values(BUILDER_ROLES).map((r) => ({
      id: r.id,
      label_vi: r.label_vi,
      headline_vi: r.headline_vi,
      guide_slug: r.guide_slug,
      target_duration_sec: r.target_duration_sec,
      recommended_aspects: r.recommended_aspects,
      target_platforms: r.target_platforms,
    }));
    return { action: 'ls', total: roles.length, roles, zero_paywall: ZERO_PAYWALL, zero_watermark: ZERO_WATERMARK };
  }

  if (action === 'plan' || action === 'init') {
    const roleId = String(args[1] || flags.role || '').trim().toLowerCase();
    const role = BUILDER_ROLES[roleId];
    if (!role) {
      throw new ReelsStudioError(
        ERROR_CODES.INPUT_INVALID,
        `Unknown builder role "${roleId}". Valid roles: ${Object.keys(BUILDER_ROLES).join(', ')}.`,
      );
    }
    const topic = String(flags.topic || `Video ${role.label_vi}`).trim();
    const source = flags.source ? String(flags.source).trim() : '<video.mp4>';
    const steps = role.pipeline_steps.map((s) => ({
      ...s,
      command: s.command.replaceAll('<video>', source),
    }));
    const planObj = {
      schema: 'reels-studio-builder-kit/v1',
      version: VERSION,
      role: role.id,
      label_vi: role.label_vi,
      topic,
      guide_slug: role.guide_slug,
      target_duration_sec: role.target_duration_sec,
      recommended_aspects: role.recommended_aspects,
      target_platforms: role.target_platforms,
      recommended_templates: role.recommended_templates,
      pipeline_steps: steps,
      zero_paywall: ZERO_PAYWALL,
      zero_watermark: ZERO_WATERMARK,
    };

    const writtenFiles = [];
    if (flags['out-dir']) {
      const outDir = path.resolve(String(flags['out-dir']));
      ensureDirSafe(outDir, outDir);
      const planFile = ensureContainedNonSymlink('builder-plan.json', outDir);
      const mdFile = ensureContainedNonSymlink('WORKFLOW.md', outDir);
      const briefFile = ensureContainedNonSymlink('edit-brief-starter.json', outDir);

      safeWriteText(planFile, `${JSON.stringify(planObj, null, 2)}\n`, { rootDir: outDir });
      const mdBody = [
        `# ${role.label_vi}`,
        '',
        `- Chủ đề: ${topic}`,
        `- Thời lượng mục tiêu: ${role.target_duration_sec}s`,
        `- Tỷ lệ khuyến nghị: ${role.recommended_aspects.join(', ')}`,
        `- Nền tảng đích: ${role.target_platforms.join(', ')}`,
        `- Cẩm nang chi tiết: \`reels guide show ${role.guide_slug}\``,
        '',
        '## Các bước thực thi tuần tự',
        ...steps.map((s) => `${s.step}. **${s.purpose}**\n   \`${s.command}\``),
        '',
      ].join('\n');
      safeWriteText(mdFile, mdBody, { rootDir: outDir });
      safeWriteText(
        briefFile,
        `${JSON.stringify({ kind: role.id === 'growth-marketers' ? 'ad' : 'edit', goal: topic, platform: role.target_platforms[0], target_sec: role.target_duration_sec, approvals: [] }, null, 2)}\n`,
        { rootDir: outDir },
      );
      writtenFiles.push(planFile, mdFile, briefFile);
    }

    return { action, ...planObj, written_files: writtenFiles };
  }

  throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Unknown builder-kit action "${action}". Use ls or plan <role>.`);
}

export default {
  name: 'edit-flow',
  version: '4.2.0',
  provides: ['edit-flow'],
  needs: ['env', 'video'],
  register(api) {
    api.registerCommand({
      name: 'edit-flow',
      summary: 'Hard-gated agentic edit workflow: brief -> plan -> approve -> assemble + checkpoint/undo/redo',
      usage: 'reels-studio edit-flow <start-brief|submit-brief|submit-plan|approve|status|assemble|checkpoint|restore|undo|redo> [--project-dir DIR]',
      run: async ({ args, flags }) => handleEditFlow(args, flags),
    });

    api.registerCommand({
      name: 'guide',
      summary: 'On-demand Craft Library (19 operational, editing, ad-creative & builder playbooks)',
      usage: 'reels-studio guide <ls|show|search> [topic] [--category operational|craft|builder]',
      run: async ({ args, flags }) => handleGuide(args, flags),
    });

    api.registerCommand({
      name: 'style-profile',
      summary: 'Persistent project/global brand kit & AI board notes (100% free MIT, unlimited projects)',
      usage: 'reels-studio style-profile <get|set|reset> [--scope project|global] [--patch JSON] [--project-dir DIR]',
      run: async ({ args, flags }) => handleStyleProfile(args, flags),
    });

    api.registerCommand({
      name: 'builder-kit',
      summary: 'Software Builder Role workflows (product-managers, developers, designers, founders, vibe-coders, growth-marketers)',
      usage: 'reels-studio builder-kit <ls|plan> [role] [--topic TEXT] [--out-dir DIR]',
      run: async ({ args, flags }) => handleBuilderKit(args, flags),
    });

    api.registerMcpTool({
      name: 'reels_edit_flow',
      description: 'Drive the hard-gated edit workflow (start-brief, submit-brief, submit-plan with coherence lint, approve, status, assemble with FFmpeg, export with SHA-256 verification, checkpoint, restore, undo, redo).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['start-brief', 'submit-brief', 'submit-plan', 'approve', 'status', 'assemble', 'export', 'checkpoint', 'restore', 'undo', 'redo'] },
          project_dir: { type: 'string' },
          kind: { type: 'string', enum: ['edit', 'ad'] },
          goal: { type: 'string' },
          platform: { type: 'string' },
          target_sec: { type: 'number' },
          tone: { type: 'string' },
          brand_name: { type: 'string' },
          brand_colors: { type: 'array', items: { type: 'string' } },
          offer: { type: 'string' },
          approvals: { type: 'array', items: { type: 'string' } },
          save_default: { type: 'boolean' },
          ad_guides_read: { type: 'boolean' },
          summary: { type: 'string' },
          dropping: { type: 'string' },
          beats: { type: 'array', items: { type: 'object' } },
          stage: { type: 'string', enum: ['script', 'rough'] },
          source: { type: 'string' },
          media_map: { type: 'object' },
          out: { type: 'string' },
          label: { type: 'string' },
          id: { type: 'string' },
        },
        required: ['action'],
      },
      handler: async (params) => handleEditFlow([params.action], {
        'project-dir': params.project_dir,
        kind: params.kind,
        goal: params.goal,
        platform: params.platform,
        'target-sec': params.target_sec,
        tone: params.tone,
        'brand-name': params.brand_name,
        'brand-colors': params.brand_colors,
        offer: params.offer,
        approvals: params.approvals,
        'save-default': params.save_default,
        'ad-guides-read': params.ad_guides_read,
        summary: params.summary,
        dropping: params.dropping,
        beats: params.beats,
        stage: params.stage,
        source: params.source,
        'media-map': params.media_map,
        out: params.out,
        label: params.label,
        id: params.id,
      }),
    });

    api.registerMcpTool({
      name: 'reels_guide',
      description: 'Read on-demand Craft Library guides (ls, show <slug>, search <query>) covering workflow, editing, short-form-vertical, ad-creative, design-pool, hooks, audio, color, and 6 software builder roles.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['ls', 'show', 'search'], default: 'show' },
          topic: { type: 'string' },
          query: { type: 'string' },
          category: { type: 'string', enum: ['operational', 'craft', 'builder'] },
          project_dir: { type: 'string' },
        },
      },
      handler: async (params) => handleGuide(
        [params.action || (params.topic ? 'show' : 'ls'), params.topic || params.query || ''].filter(Boolean),
        { category: params.category, query: params.query, topic: params.topic, 'project-dir': params.project_dir },
      ),
    });

    api.registerMcpTool({
      name: 'reels_style_profile',
      description: 'Read or update persistent project/global brand kit and AI board notes (fonts, colors, caption preset, pacing, winning hooks) with zero paywall.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['get', 'set', 'reset'], default: 'get' },
          scope: { type: 'string', enum: ['project', 'global'], default: 'project' },
          project_dir: { type: 'string' },
          patch: { type: 'object' },
          caller: { type: 'string', enum: ['human', 'agent'], default: 'agent' },
        },
      },
      handler: async (params) => handleStyleProfile([params.action || 'get'], {
        scope: params.scope,
        'project-dir': params.project_dir,
        patch: params.patch,
        caller: params.caller || 'agent',
      }),
    });

    api.registerMcpTool({
      name: 'reels_builder_kit',
      description: 'List or generate tailored video production workflows for 6 software builder roles (product-managers, developers, designers, founders, vibe-coders, growth-marketers).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['ls', 'plan'], default: 'ls' },
          role: { type: 'string', enum: ['product-managers', 'developers', 'designers', 'founders', 'vibe-coders', 'growth-marketers'] },
          topic: { type: 'string' },
          source: { type: 'string' },
          out_dir: { type: 'string' },
        },
      },
      handler: async (params) => handleBuilderKit(
        [params.action || 'ls', params.role || ''].filter(Boolean),
        { role: params.role, topic: params.topic, source: params.source, 'out-dir': params.out_dir },
      ),
    });
  },
};

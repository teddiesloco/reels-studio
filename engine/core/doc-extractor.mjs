// Reels Studio v4.1 — Multi-Format Document & SSRF-Safe URL Extractor
// Pure Node.js >= 20 ESM, zero external npm dependencies, MIT License

import { spawnSync } from 'node:child_process';
import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import zlib from 'node:zlib';
import { ERROR_CODES, ReelsStudioError } from './errors.mjs';
import { whichBin } from './exec.mjs';
import { redactUrl } from './paths.mjs';
import { findPythonWithPackage, findVenvBinary } from './python-runtime.mjs';

export const SUPPORTED_DOC_EXTENSIONS = Object.freeze([
  '.txt',
  '.md',
  '.json',
  '.docx',
  '.epub',
  '.pdf',
]);

export const MAX_URL_FETCH_BYTES = 2 * 1024 * 1024; // 2 MB hard cap
export const DEFAULT_URL_TIMEOUT_MS = 15_000; // 15s hard timeout
const MAX_REDIRECTS = 4;

// ============================================================================
// 1. STRICT SSRF GUARD (PRE-DNS + POST-DNS + REDIRECT RE-VALIDATION)
// ============================================================================

const FORBIDDEN_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'local',
  'internal',
  'broadcasthost',
  'ip6-localhost',
  'ip6-loopback',
  'metadata',
  'metadata.google.internal',
  'instance-data',
]);

const FORBIDDEN_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.localdomain',
  '.home.arpa',
];

function stripIpv6BracketsAndZone(rawHost) {
  let host = String(rawHost || '').trim().toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) {
    host = host.slice(1, -1);
  }
  const zoneIdx = host.indexOf('%');
  if (zoneIdx !== -1) {
    host = host.slice(0, zoneIdx);
  }
  host = host.replace(/\.+$/, '');
  return host;
}

function parseIpv4Octets(ip) {
  const parts = String(ip || '').trim().split('.');
  if (parts.length !== 4) return null;
  const nums = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    nums.push(n);
  }
  return nums;
}

export function isForbiddenIpv4(ip) {
  const octets = parseIpv4Octets(ip);
  if (!octets) return true;
  const [a, b, c] = octets;

  // 0.0.0.0/8 (unspecified / current network)
  if (a === 0) return true;
  // 10.0.0.0/8 (RFC1918 private)
  if (a === 10) return true;
  // 100.64.0.0/10 (Carrier-grade NAT RFC6598)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (Loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (Link-local & cloud metadata 169.254.169.254)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (RFC1918 private 172.16.* - 172.31.*)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24 (IETF protocol assignments) & 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  // 192.168.0.0/16 (RFC1918 private)
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 (Benchmarking) & 198.51.100.0/24 (TEST-NET-2)
  if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return true;
  // 203.0.113.0/24 (TEST-NET-3)
  if (a === 203 && b === 113 && c === 0) return true;
  // 224.0.0.0/4 (Multicast) & 240.0.0.0/4 (Reserved / Broadcast 255.255.255.255)
  if (a >= 224) return true;

  return false;
}

function expandIpv6ToWords(ip) {
  let clean = stripIpv6BracketsAndZone(ip);
  // Handle embedded IPv4 tail such as ::ffff:127.0.0.1
  const lastColon = clean.lastIndexOf(':');
  if (lastColon !== -1 && clean.slice(lastColon + 1).includes('.')) {
    const v4Part = clean.slice(lastColon + 1);
    const octets = parseIpv4Octets(v4Part);
    if (!octets) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    clean = `${clean.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const dblParts = clean.split('::');
  if (dblParts.length > 2) return null;

  const left = dblParts[0] ? dblParts[0].split(':').filter(Boolean) : [];
  const right = dblParts.length === 2 && dblParts[1] ? dblParts[1].split(':').filter(Boolean) : [];

  if (dblParts.length === 1 && left.length !== 8) return null;
  if (dblParts.length === 2 && left.length + right.length > 8) return null;

  const missing = 8 - (left.length + right.length);
  const full = [...left, ...Array(missing).fill('0'), ...right];
  if (full.length !== 8) return null;

  const words = [];
  for (const group of full) {
    if (!/^[0-9a-f]{1,4}$/i.test(group)) return null;
    words.push(Number.parseInt(group, 16));
  }
  return words;
}

export function isForbiddenIpv6(ip) {
  const words = expandIpv6ToWords(ip);
  if (!words) return true;

  const allZeroPrefix6 = words[0] === 0 && words[1] === 0 && words[2] === 0 && words[3] === 0 && words[4] === 0;

  // ::/128 (unspecified) and ::1/128 (loopback)
  if (allZeroPrefix6 && words[5] === 0 && words[6] === 0 && (words[7] === 0 || words[7] === 1)) {
    return true;
  }

  // IPv4-mapped IPv6 (::ffff:0:0/96) or IPv4-compatible IPv6 (::a.b.c.d)
  if (allZeroPrefix6 && (words[5] === 0xffff || words[5] === 0)) {
    const v4 = `${(words[6] >> 8) & 0xff}.${words[6] & 0xff}.${(words[7] >> 8) & 0xff}.${words[7] & 0xff}`;
    return isForbiddenIpv4(v4);
  }

  // IPv4-translated / NAT64 well-known prefix 64:ff9b::/96 or 64:ff9b:1::/48
  if (words[0] === 0x0064 && words[1] === 0xff9b) {
    const v4 = `${(words[6] >> 8) & 0xff}.${words[6] & 0xff}.${(words[7] >> 8) & 0xff}.${words[7] & 0xff}`;
    if (isForbiddenIpv4(v4)) return true;
  }

  // fc00::/7 (Unique Local Address fc00:: - fdff::)
  if ((words[0] & 0xfe00) === 0xfc00) return true;

  // fe80::/10 (Link-local) & fec0::/10 (Site-local deprecated)
  if ((words[0] & 0xffc0) === 0xfe80 || (words[0] & 0xffc0) === 0xfec0) return true;

  // ff00::/8 (Multicast)
  if ((words[0] & 0xff00) === 0xff00) return true;

  // 2001:db8::/32 (Documentation)
  if (words[0] === 0x2001 && words[1] === 0x0db8) return true;

  return false;
}

export function isForbiddenIpAddress(rawIp) {
  const clean = stripIpv6BracketsAndZone(rawIp);
  if (!clean) return true;
  const ver = net.isIP(clean);
  if (ver === 4) return isForbiddenIpv4(clean);
  if (ver === 6) return isForbiddenIpv6(clean);
  return true;
}

export function isForbiddenHostname(rawHost) {
  const host = stripIpv6BracketsAndZone(rawHost);
  if (!host) return true;
  if (FORBIDDEN_HOSTNAMES.has(host)) return true;
  for (const suffix of FORBIDDEN_HOST_SUFFIXES) {
    if (host.endsWith(suffix)) return true;
  }
  const ipVer = net.isIP(host);
  if (ipVer !== 0) {
    return isForbiddenIpAddress(host);
  }
  // Reject numeric/hex/octal obfuscated IP literals not normalized into valid public IPv4
  if (/^[0-9xXa-fA-F.]+$/.test(host) && !/[g-zG-Z]/.test(host) && /^\d+$|^0x[0-9a-f]+$/i.test(host.replace(/\./g, ''))) {
    return true;
  }
  return false;
}

export function validatePublicHttpUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'URL đầu vào không được để trống.');
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `URL không hợp lệ: "${redactUrl(rawUrl)}"`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ReelsStudioError(
      ERROR_CODES.PATH_FORBIDDEN,
      `Chặn giao thức không an toàn "${parsed.protocol}" (chỉ cho phép http: hoặc https: để chống SSRF).`,
    );
  }

  if (parsed.username || parsed.password) {
    throw new ReelsStudioError(
      ERROR_CODES.PATH_FORBIDDEN,
      'URL không được chứa thông tin đăng nhập nhúng trực tiếp.',
    );
  }

  const cleanHost = stripIpv6BracketsAndZone(parsed.hostname);
  if (isForbiddenHostname(cleanHost)) {
    throw new ReelsStudioError(
      ERROR_CODES.PATH_FORBIDDEN,
      `Chặn truy cập địa chỉ nội bộ/riêng tư để chống SSRF: "${cleanHost}"`,
      { hint: 'Chỉ sử dụng URL công khai trên Internet (không dùng localhost, mạng LAN, link-local hoặc metadata IP).' },
    );
  }

  return { parsed, cleanHost };
}

async function resolveValidatedHostIp(cleanHost, lookupFn = dns.promises.lookup) {
  const ipVer = net.isIP(cleanHost);
  if (ipVer !== 0) {
    if (isForbiddenIpAddress(cleanHost)) {
      throw new ReelsStudioError(
        ERROR_CODES.PATH_FORBIDDEN,
        `Chặn truy cập IP nội bộ/riêng tư để chống SSRF: "${cleanHost}"`,
      );
    }
    return { address: cleanHost, family: ipVer };
  }

  let records;
  try {
    const res = await lookupFn(cleanHost, { all: true, verbatim: true });
    records = Array.isArray(res) ? res : [res];
  } catch (err) {
    throw new ReelsStudioError(
      ERROR_CODES.NETWORK_OR_REMOTE,
      `Không thể phân giải DNS cho tên miền "${cleanHost}": ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (!records || records.length === 0) {
    throw new ReelsStudioError(
      ERROR_CODES.NETWORK_OR_REMOTE,
      `Tên miền "${cleanHost}" không có bản ghi DNS hợp lệ.`,
    );
  }

  for (const rec of records) {
    const addr = rec?.address ? String(rec.address).trim() : '';
    if (!addr || isForbiddenIpAddress(addr)) {
      throw new ReelsStudioError(
        ERROR_CODES.PATH_FORBIDDEN,
        `Chặn SSRF sau phân giải DNS: "${cleanHost}" trỏ tới IP nội bộ/riêng tư "${addr || 'unknown'}".`,
        { hint: 'Tên miền trỏ về dải IP riêng tư hoặc loopback bị từ chối để chống DNS Rebinding.' },
      );
    }
  }

  return {
    address: String(records[0].address),
    family: Number(records[0].family) || net.isIP(String(records[0].address)) || 4,
  };
}

// ============================================================================
// 2. HTML METADATA, JSON-LD PRODUCT & ARTICLE TEXT PARSER (ZERO DEPS)
// ============================================================================

const NAMED_HTML_ENTITIES = Object.freeze({
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '-',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  bull: '•',
  hellip: '…',
  copy: '(c)',
  reg: '(R)',
  trade: '(TM)',
  euro: 'EUR ',
  pound: 'GBP ',
  yen: 'JPY ',
  cent: 'c',
});

export function decodeHtmlEntities(input) {
  if (!input) return '';
  return String(input).replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/g, (full, entity) => {
    if (entity[0] === '#') {
      const isHex = entity[1] === 'x' || entity[1] === 'X';
      const code = Number.parseInt(isHex ? entity.slice(2) : entity.slice(1), isHex ? 16 : 10);
      if (Number.isInteger(code) && code > 0 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return full;
        }
      }
      return full;
    }
    const lower = entity.toLowerCase();
    return Object.prototype.hasOwnProperty.call(NAMED_HTML_ENTITIES, lower)
      ? NAMED_HTML_ENTITIES[lower]
      : full;
  });
}

function parseTagAttributes(tagHtml) {
  const attrs = {};
  const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  const inner = String(tagHtml || '').replace(/^<\s*[a-zA-Z0-9:-]+/, '').replace(/\/?\s*>$/, '');
  let m;
  while ((m = attrRe.exec(inner)) !== null) {
    const key = m[1].toLowerCase();
    const rawVal = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[key] = decodeHtmlEntities(rawVal).trim();
  }
  return attrs;
}

function formatPriceWithCurrency(priceVal, currencyVal = '') {
  const rawPrice = String(priceVal ?? '').trim();
  if (!rawPrice) return '';
  const cur = String(currencyVal ?? '').trim().toUpperCase();
  if (!cur || rawPrice.toUpperCase().includes(cur) || /[₫$€£¥]|vnd|đ\b/i.test(rawPrice)) {
    return rawPrice;
  }
  if (cur === 'VND') {
    const num = Number(rawPrice.replace(/,/g, ''));
    if (Number.isFinite(num) && num >= 1000 && /^\d+(?:\.\d+)?$/.test(rawPrice)) {
      return `${Math.round(num).toLocaleString('vi-VN')}đ`;
    }
    return `${rawPrice}đ`;
  }
  return `${rawPrice} ${cur}`;
}

function findProductNodesInJsonLd(node, acc = []) {
  if (!node || typeof node !== 'object') return acc;
  if (Array.isArray(node)) {
    for (const item of node) findProductNodesInJsonLd(item, acc);
    return acc;
  }
  const rawType = node['@type'];
  const types = Array.isArray(rawType)
    ? rawType.map((t) => String(t).toLowerCase())
    : rawType
      ? [String(rawType).toLowerCase()]
      : [];
  if (types.some((t) => t === 'product' || t.endsWith(':product') || t.endsWith('/product'))) {
    acc.push(node);
  }
  if (Array.isArray(node['@graph'])) {
    findProductNodesInJsonLd(node['@graph'], acc);
  }
  if (node.mainEntity) {
    findProductNodesInJsonLd(node.mainEntity, acc);
  }
  return acc;
}

function extractJsonLdProductInfo(rawHtml) {
  const scriptRe = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  const products = [];
  while ((m = scriptRe.exec(rawHtml)) !== null) {
    const rawJson = m[1].trim();
    if (!rawJson) continue;
    try {
      const parsed = JSON.parse(rawJson);
      findProductNodesInJsonLd(parsed, products);
    } catch {
      // Ignore malformed JSON-LD blocks on external pages
    }
  }

  for (const prod of products) {
    const name = typeof prod.name === 'string' ? decodeHtmlEntities(prod.name).trim() : '';
    const description = typeof prod.description === 'string' ? decodeHtmlEntities(prod.description).trim() : '';
    let price = '';
    const offersRaw = prod.offers;
    const offerList = Array.isArray(offersRaw) ? offersRaw : offersRaw && typeof offersRaw === 'object' ? [offersRaw] : [];
    for (const offer of offerList) {
      if (!offer || typeof offer !== 'object') continue;
      const pVal = offer.price ?? offer.lowPrice ?? offer.highPrice ?? offer?.priceSpecification?.price;
      const cVal = offer.priceCurrency ?? offer?.priceSpecification?.priceCurrency ?? '';
      if (pVal !== undefined && pVal !== null && String(pVal).trim() !== '') {
        price = formatPriceWithCurrency(pVal, cVal);
        break;
      }
    }
    if (name || price || description) {
      return { name, price, description };
    }
  }
  return null;
}

export function parseHtmlMetadataAndText(rawHtml, sourceUrl = '') {
  const html = String(rawHtml || '');

  // 1. Extract <title>
  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const pageTitle = titleMatch
    ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
    : '';

  // 2. Extract <meta> tags
  const metaMap = new Map();
  const metaTagRe = /<meta\b[^>]*>/gi;
  let mm;
  let itempropPrice = '';
  let itempropCurrency = '';
  while ((mm = metaTagRe.exec(html)) !== null) {
    const attrs = parseTagAttributes(mm[0]);
    const content = attrs.content ?? attrs.value ?? '';
    const keys = [attrs.property, attrs.name, attrs.itemprop].filter(Boolean);
    for (const k of keys) {
      const lk = k.toLowerCase();
      if (!metaMap.has(lk) && content) {
        metaMap.set(lk, content);
      }
      if (lk === 'price' && content && !itempropPrice) {
        itempropPrice = content;
      }
      if (lk === 'pricecurrency' && content && !itempropCurrency) {
        itempropCurrency = content;
      }
    }
  }

  const ogTitle = metaMap.get('og:title') || metaMap.get('twitter:title') || '';
  const ogDescription = metaMap.get('og:description') || metaMap.get('twitter:description') || '';
  const metaDescription = metaMap.get('description') || '';

  // 3. Extract price (JSON-LD Product -> meta product:price:amount -> itemprop=price)
  const jsonLdProduct = extractJsonLdProductInfo(html);
  const metaPriceAmt = metaMap.get('product:price:amount') || metaMap.get('og:price:amount') || itempropPrice || '';
  const metaPriceCur =
    metaMap.get('product:price:currency') || metaMap.get('og:price:currency') || itempropCurrency || '';

  const price =
    (jsonLdProduct?.price ? jsonLdProduct.price : '') ||
    (metaPriceAmt ? formatPriceWithCurrency(metaPriceAmt, metaPriceCur) : '');

  // 4. Clean article body: strip comments, script, style, noscript, svg, nav, footer
  let cleaned = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, ' ');

  // Prefer <article> or <main> if substantial
  const pickRegion = (tag) => {
    const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
    const match = cleaned.match(re);
    if (!match) return '';
    const plainProbe = match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return plainProbe.length >= 60 ? match[1] : '';
  };

  const bodyMatch = cleaned.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const regionHtml = pickRegion('article') || pickRegion('main') || (bodyMatch ? bodyMatch[1] : cleaned);

  // Extract list items as candidate product benefits before stripping tags
  const benefitCandidates = [];
  const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
  let liMatch;
  while ((liMatch = liRe.exec(regionHtml)) !== null && benefitCandidates.length < 6) {
    const liText = decodeHtmlEntities(liMatch[1].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (liText.length >= 8 && liText.length <= 160) {
      benefitCandidates.push(liText);
    }
  }

  // Convert headings and block elements to structured markdown-like text
  let structured = regionHtml
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, lvl, inner) => {
      const hText = decodeHtmlEntities(inner.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
      return hText ? `\n\n${'#'.repeat(Number(lvl))} ${hText}\n\n` : '\n';
    })
    .replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_, inner) => {
      const itemText = decodeHtmlEntities(inner.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
      return itemText ? `\n- ${itemText}` : '';
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|section|article|blockquote|tr|header|ul|ol|table)>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ');

  structured = decodeHtmlEntities(structured)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const bestTitle = jsonLdProduct?.name || ogTitle || pageTitle || '';
  const bestDescription = ogDescription || metaDescription || jsonLdProduct?.description || '';

  if (benefitCandidates.length === 0 && bestDescription) {
    const parts = bestDescription
      .split(/[.;•|]\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 6 && s.length <= 160);
    benefitCandidates.push(...parts.slice(0, 4));
  }

  let finalText = structured;
  if (!finalText || finalText.length < 40) {
    const fallbackBlocks = [];
    if (bestTitle) fallbackBlocks.push(`# ${bestTitle}`);
    if (bestDescription) fallbackBlocks.push(bestDescription);
    if (finalText) fallbackBlocks.push(finalText);
    finalText = fallbackBlocks.join('\n\n').trim();
  } else if (bestTitle && !/^#{1,6}\s+/m.test(finalText)) {
    finalText = `# ${bestTitle}\n\n${finalText}`;
  }

  return {
    url: sourceUrl ? redactUrl(sourceUrl) : '',
    title: pageTitle || bestTitle,
    og_title: ogTitle,
    og_description: ogDescription,
    meta_description: metaDescription,
    product_name: bestTitle,
    price: price || null,
    benefits: benefitCandidates.slice(0, 5),
    text: finalText,
  };
}

function decompressHttpBody(buf, encoding, maxBytes) {
  const enc = String(encoding || '').trim().toLowerCase();
  if (!enc || enc === 'identity') return buf;
  try {
    if (enc === 'gzip' || enc === 'x-gzip') {
      return zlib.gunzipSync(buf, { maxOutputLength: maxBytes });
    }
    if (enc === 'deflate') {
      return zlib.inflateSync(buf, { maxOutputLength: maxBytes });
    }
    if (enc === 'br') {
      return zlib.brotliDecompressSync(buf, { maxOutputLength: maxBytes });
    }
    return buf;
  } catch (err) {
    throw new ReelsStudioError(
      ERROR_CODES.NETWORK_OR_REMOTE,
      `Không thể giải nén phản hồi HTTP (${enc}) hoặc vượt quá giới hạn ${maxBytes} bytes: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

function requestOncePinned(parsedUrl, pinnedIp, { timeoutMs, maxBytes }) {
  const isHttps = parsedUrl.protocol === 'https:';
  const transport = isHttps ? https : http;
  const defaultPort = isHttps ? 443 : 80;
  const port = parsedUrl.port ? Number(parsedUrl.port) : defaultPort;

  return new Promise((resolve, reject) => {
    let settled = false;
    const finishErr = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const req = transport.request(
      {
        protocol: parsedUrl.protocol,
        hostname: parsedUrl.hostname.replace(/^\[|\]$/g, ''),
        port,
        path: `${parsedUrl.pathname || '/'}${parsedUrl.search || ''}`,
        method: 'GET',
        servername: stripIpv6BracketsAndZone(parsedUrl.hostname),
        lookup: (_host, lookupOpts, cb) => {
          if (lookupOpts && lookupOpts.all) {
            cb(null, [{ address: pinnedIp.address, family: pinnedIp.family }]);
          } else {
            cb(null, pinnedIp.address, pinnedIp.family);
          }
        },
        headers: {
          Host: parsedUrl.host,
          'User-Agent': 'ReelsStudio-DocExtractor/4.2 (+MIT)',
          Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.5',
          'Accept-Encoding': 'gzip, deflate, br',
          Connection: 'close',
        },
      },
      (res) => {
        const statusCode = res.statusCode || 0;
        const headers = res.headers || {};

        if ([301, 302, 303, 307, 308].includes(statusCode) && headers.location) {
          res.resume();
          if (!settled) {
            settled = true;
            resolve({ redirectLocation: String(headers.location), statusCode, headers });
          }
          return;
        }

        const declaredLen = headers['content-length'] ? Number.parseInt(String(headers['content-length']), 10) : 0;
        if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
          req.destroy();
          finishErr(
            new ReelsStudioError(
              ERROR_CODES.NETWORK_OR_REMOTE,
              `Kích thước trang web (${declaredLen} bytes) vượt quá giới hạn an toàn ${maxBytes} bytes (2 MB).`,
            ),
          );
          return;
        }

        const chunks = [];
        let received = 0;

        res.on('data', (chunk) => {
          received += chunk.length;
          if (received > maxBytes) {
            req.destroy();
            finishErr(
              new ReelsStudioError(
                ERROR_CODES.NETWORK_OR_REMOTE,
                `Phản hồi URL vượt quá giới hạn tối đa ${maxBytes} bytes (2 MB).`,
              ),
            );
            return;
          }
          chunks.push(chunk);
        });

        res.on('end', () => {
          if (settled) return;
          settled = true;
          try {
            const rawBuf = Buffer.concat(chunks);
            const bodyBuf = decompressHttpBody(rawBuf, headers['content-encoding'], maxBytes);
            resolve({ statusCode, headers, bodyBuf });
          } catch (err) {
            reject(err);
          }
        });

        res.on('error', (err) => {
          finishErr(
            new ReelsStudioError(
              ERROR_CODES.NETWORK_OR_REMOTE,
              `Lỗi đọc dữ liệu từ URL: ${err.message}`,
            ),
          );
        });
      },
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy();
      finishErr(
        new ReelsStudioError(
          ERROR_CODES.NETWORK_OR_REMOTE,
          `Quá thời gian tải URL sau ${timeoutMs}ms.`,
        ),
      );
    });

    req.on('error', (err) => {
      if (err instanceof ReelsStudioError) {
        finishErr(err);
        return;
      }
      finishErr(
        new ReelsStudioError(
          ERROR_CODES.NETWORK_OR_REMOTE,
          `Không thể kết nối tới URL "${redactUrl(parsedUrl.href)}": ${err.message}`,
        ),
      );
    });

    req.end();
  });
}

export async function fetchUrlMetadataAndText(rawUrl, options = {}) {
  const maxBytes = Number.isInteger(options.maxBytes) && options.maxBytes > 0
    ? Math.min(options.maxBytes, MAX_URL_FETCH_BYTES)
    : MAX_URL_FETCH_BYTES;
  const timeoutMs = Number.isInteger(options.timeoutMs) && options.timeoutMs > 0
    ? Math.min(options.timeoutMs, DEFAULT_URL_TIMEOUT_MS)
    : DEFAULT_URL_TIMEOUT_MS;
  const lookupFn = typeof options.lookupFn === 'function' ? options.lookupFn : dns.promises.lookup;
  const startedAt = Date.now();

  let currentHref = String(rawUrl || '').trim();
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const elapsed = Date.now() - startedAt;
    const remainingMs = timeoutMs - elapsed;
    if (remainingMs <= 0) {
      throw new ReelsStudioError(
        ERROR_CODES.NETWORK_OR_REMOTE,
        `Quá thời gian tải URL sau ${timeoutMs}ms.`,
      );
    }

    // Step 1: Pre-DNS SSRF validation
    const { parsed, cleanHost } = validatePublicHttpUrl(currentHref);

    // Step 2: Post-DNS SSRF validation (checks every resolved record)
    const pinnedIp = await resolveValidatedHostIp(cleanHost, lookupFn);

    // Allow deterministic unit-test transport hook ONLY AFTER full Pre-DNS + Post-DNS SSRF validation succeeds
    const res = typeof options.transportFn === 'function'
      ? await options.transportFn(parsed, pinnedIp, { timeoutMs: remainingMs, maxBytes })
      : await requestOncePinned(parsed, pinnedIp, { timeoutMs: remainingMs, maxBytes });

    if (res.redirectLocation) {
      if (hop === MAX_REDIRECTS) {
        throw new ReelsStudioError(
          ERROR_CODES.NETWORK_OR_REMOTE,
          `URL chuyển hướng quá nhiều lần (> ${MAX_REDIRECTS}).`,
        );
      }
      try {
        currentHref = new URL(res.redirectLocation, parsed.href).href;
      } catch {
        throw new ReelsStudioError(ERROR_CODES.NETWORK_OR_REMOTE, 'Đích chuyển hướng HTTP không hợp lệ.');
      }
      continue;
    }

    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw new ReelsStudioError(
        ERROR_CODES.NETWORK_OR_REMOTE,
        `Máy chủ trả về mã lỗi HTTP ${res.statusCode} cho URL "${redactUrl(parsed.href)}".`,
      );
    }

    const contentType = String(res.headers?.['content-type'] || '').toLowerCase();
    const rawBody = res.bodyBuf.toString('utf8');

    if (contentType.includes('application/json')) {
      return {
        url: redactUrl(parsed.href),
        title: cleanHost,
        og_title: '',
        og_description: '',
        meta_description: '',
        product_name: cleanHost,
        price: null,
        benefits: [],
        text: rawBody,
        content_type: contentType,
      };
    }

    if (contentType.includes('text/plain') && !/<html\b|<!doctype\s+html/i.test(rawBody)) {
      const firstLine = rawBody.trim().split(/\r?\n/)[0]?.slice(0, 120) || cleanHost;
      return {
        url: redactUrl(parsed.href),
        title: firstLine,
        og_title: '',
        og_description: '',
        meta_description: '',
        product_name: firstLine,
        price: null,
        benefits: [],
        text: rawBody.trim(),
        content_type: contentType,
      };
    }

    const extracted = parseHtmlMetadataAndText(rawBody, parsed.href);
    return {
      ...extracted,
      content_type: contentType || 'text/html',
    };
  }

  throw new ReelsStudioError(ERROR_CODES.NETWORK_OR_REMOTE, 'Không thể hoàn tất tải URL.');
}

// ============================================================================
// 3. PYTHON 3 STDLIB EXTRACTORS FOR .DOCX AND .EPUB (SHELL: FALSE, PY >= 3.8)
// ============================================================================

const PY_DOCX_SCRIPT = `
import json, re, sys, zipfile
import xml.etree.ElementTree as ET

MAX_XML_BYTES = 32 * 1024 * 1024

def local_name(tag):
    if '}' in tag:
        return tag.split('}', 1)[1]
    if ':' in tag:
        return tag.split(':', 1)[1]
    return tag

def get_attr_val(elem, target):
    for k, v in elem.attrib.items():
        if local_name(k) == target:
            return v
    return ''

def detect_heading_level(p_elem):
    for child in p_elem:
        if local_name(child.tag) != 'pPr':
            continue
        for prop in child:
            pname = local_name(prop.tag)
            if pname == 'pStyle':
                val = get_attr_val(prop, 'val').strip()
                low = val.lower()
                if 'heading' in low or 'tieude' in low or low.startswith('title') or low == 'subtitle':
                    m = re.search(r'([1-6])', low)
                    if m:
                        return int(m.group(1))
                    return 1 if low.startswith('title') or 'heading' in low else 2
            elif pname == 'outlineLvl':
                val = get_attr_val(prop, 'val').strip()
                if val.isdigit():
                    lvl = int(val) + 1
                    if 1 <= lvl <= 6:
                        return lvl
    return 0

def collect_para_text(elem, is_root=True):
    lname = local_name(elem.tag)
    if not is_root and lname == 'p':
        return []
    parts = []
    if lname == 't' and elem.text:
        parts.append(elem.text)
    elif lname == 'tab':
        parts.append(' ')
    elif lname in ('br', 'cr'):
        parts.append('\\n')
    for ch in elem:
        parts.extend(collect_para_text(ch, False))
    return parts

def main():
    docx_path = sys.argv[1]
    try:
        zf = zipfile.ZipFile(docx_path, 'r')
    except Exception as exc:
        sys.stderr.write('INVALID_ZIP: ' + str(exc))
        sys.exit(2)

    with zf:
        if 'word/document.xml' not in zf.namelist():
            sys.stderr.write('MISSING_DOCUMENT_XML')
            sys.exit(2)
        info = zf.getinfo('word/document.xml')
        if info.file_size > MAX_XML_BYTES:
            sys.stderr.write('DOCX_XML_TOO_LARGE')
            sys.exit(2)
        raw_xml = zf.read('word/document.xml')

    if b'<!ENTITY' in raw_xml.upper():
        sys.stderr.write('XXE_ENTITY_FORBIDDEN')
        sys.exit(2)

    try:
        root = ET.fromstring(raw_xml)
    except Exception as exc:
        sys.stderr.write('INVALID_DOCX_XML: ' + str(exc))
        sys.exit(2)

    items = []
    first_heading = ''
    has_any_heading = False
    for elem in root.iter():
        if local_name(elem.tag) != 'p':
            continue
        text = ''.join(collect_para_text(elem, True))
        text = re.sub(r'[ \\t]+', ' ', text).strip()
        if not text:
            continue
        lvl = detect_heading_level(elem)
        if lvl > 0:
            has_any_heading = True
            clean_h = text.replace('\\n', ' ').strip()
            if not first_heading:
                first_heading = clean_h
            items.append((True, '#' * min(6, max(1, lvl)) + ' ' + clean_h))
        else:
            items.append((False, text.replace('\\n', ' ').strip()))

    if has_any_heading:
        lines = []
        for is_h, content in items:
            if is_h and lines:
                lines.append('')
            lines.append(content)
        markdown_text = '\\n'.join(lines).strip()
    else:
        markdown_text = '\\n\\n'.join(c for _, c in items).strip()

    out = {
        'ok': True,
        'title': first_heading,
        'markdown': markdown_text,
    }
    sys.stdout.buffer.write(json.dumps(out, ensure_ascii=False).encode('utf-8'))

if __name__ == '__main__':
    main()
`;

const PY_EPUB_SCRIPT = `
import json, posixpath, re, sys, zipfile
from html.parser import HTMLParser
import xml.etree.ElementTree as ET

MAX_TOTAL_BYTES = 32 * 1024 * 1024

def local_name(tag):
    if '}' in tag:
        return tag.split('}', 1)[1]
    if ':' in tag:
        return tag.split(':', 1)[1]
    return tag

class ChapterHtmlParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.skip_depth = 0
        self.in_title = False
        self.head_title = ''
        self.heading_level = 0
        self.heading_buf = []
        self.blocks = []
        self.cur_buf = []
        self.has_heading = False

    def _flush_para(self):
        if not self.cur_buf:
            return
        txt = re.sub(r'\\s+', ' ', ''.join(self.cur_buf)).strip()
        self.cur_buf = []
        if txt:
            self.blocks.append((False, txt))

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        if t in ('script', 'style', 'noscript', 'svg', 'nav'):
            self.skip_depth += 1
            return
        if self.skip_depth > 0:
            return
        if t == 'title':
            self.in_title = True
            return
        if t in ('h1', 'h2', 'h3', 'h4', 'h5', 'h6'):
            self._flush_para()
            self.heading_level = int(t[1])
            self.heading_buf = []
            return
        if t in ('p', 'div', 'section', 'article', 'blockquote', 'li', 'tr'):
            self._flush_para()
        elif t == 'br':
            self.cur_buf.append('\\n')

    def handle_endtag(self, tag):
        t = tag.lower()
        if t in ('script', 'style', 'noscript', 'svg', 'nav'):
            if self.skip_depth > 0:
                self.skip_depth -= 1
            return
        if self.skip_depth > 0:
            return
        if t == 'title':
            self.in_title = False
            return
        if t in ('h1', 'h2', 'h3', 'h4', 'h5', 'h6') and self.heading_level > 0:
            htxt = re.sub(r'\\s+', ' ', ''.join(self.heading_buf)).strip()
            lvl = self.heading_level
            self.heading_level = 0
            self.heading_buf = []
            if htxt:
                self.has_heading = True
                self.blocks.append((True, '#' * lvl + ' ' + htxt))
            return
        if t in ('p', 'div', 'section', 'article', 'blockquote', 'li', 'tr'):
            self._flush_para()

    def handle_data(self, data):
        if self.skip_depth > 0 or not data:
            return
        if self.in_title:
            self.head_title += data
        elif self.heading_level > 0:
            self.heading_buf.append(data)
        else:
            self.cur_buf.append(data)

    def finalize(self):
        self._flush_para()
        clean_title = re.sub(r'\\s+', ' ', self.head_title).strip()
        items = list(self.blocks)
        if clean_title and not self.has_heading and items:
            items.insert(0, (True, '# ' + clean_title))
            has_h = True
        else:
            has_h = self.has_heading

        if has_h:
            lines = []
            for is_h, content in items:
                if is_h and lines:
                    lines.append('')
                lines.append(content)
            return '\\n'.join(lines).strip()
        return '\\n\\n'.join(c for _, c in items).strip()

def resolve_epub_chapters(zf):
    names = zf.namelist()
    name_set = set(names)
    book_title = ''
    ordered = []

    if 'META-INF/container.xml' in name_set:
        try:
            c_raw = zf.read('META-INF/container.xml')
            if b'<!ENTITY' not in c_raw.upper():
                c_root = ET.fromstring(c_raw)
                opf_path = ''
                for el in c_root.iter():
                    if local_name(el.tag) == 'rootfile' and el.attrib.get('full-path'):
                        opf_path = el.attrib['full-path']
                        break
                if opf_path and opf_path in name_set:
                    opf_raw = zf.read(opf_path)
                    if b'<!ENTITY' not in opf_raw.upper():
                        opf_root = ET.fromstring(opf_raw)
                        opf_dir = posixpath.dirname(opf_path)
                        manifest = {}
                        nav_ids = set()
                        for el in opf_root.iter():
                            ln = local_name(el.tag)
                            if ln == 'title' and el.text and not book_title:
                                book_title = el.text.strip()
                            elif ln == 'item':
                                iid = el.attrib.get('id', '')
                                href = el.attrib.get('href', '')
                                mtype = el.attrib.get('media-type', '').lower()
                                props = el.attrib.get('properties', '').lower()
                                if 'nav' in props.split():
                                    nav_ids.add(iid)
                                if iid and href and ('html' in mtype or href.lower().endswith(('.xhtml', '.html', '.htm'))):
                                    clean_href = href.split('#', 1)[0]
                                    full = posixpath.normpath(posixpath.join(opf_dir, clean_href)) if opf_dir else posixpath.normpath(clean_href)
                                    manifest[iid] = full
                        for el in opf_root.iter():
                            if local_name(el.tag) == 'itemref':
                                idref = el.attrib.get('idref', '')
                                if idref in manifest and idref not in nav_ids:
                                    target = manifest[idref]
                                    if target in name_set and target not in ordered:
                                        ordered.append(target)
        except Exception:
            pass

    if not ordered:
        html_files = sorted(
            n for n in names
            if n.lower().endswith(('.xhtml', '.html', '.htm')) and not n.endswith('/')
        )
        non_toc = [
            n for n in html_files
            if posixpath.basename(n).lower() not in ('nav.xhtml', 'nav.html', 'toc.xhtml', 'toc.html')
        ]
        ordered = non_toc if non_toc else html_files

    return book_title, ordered

def main():
    epub_path = sys.argv[1]
    try:
        zf = zipfile.ZipFile(epub_path, 'r')
    except Exception as exc:
        sys.stderr.write('INVALID_EPUB_ZIP: ' + str(exc))
        sys.exit(2)

    chapters_md = []
    total_bytes = 0
    with zf:
        book_title, chapter_files = resolve_epub_chapters(zf)
        if not chapter_files:
            sys.stderr.write('EPUB_NO_XHTML_CHAPTERS')
            sys.exit(2)
        for ch_name in chapter_files:
            info = zf.getinfo(ch_name)
            total_bytes += info.file_size
            if total_bytes > MAX_TOTAL_BYTES:
                sys.stderr.write('EPUB_CONTENT_TOO_LARGE')
                sys.exit(2)
            raw = zf.read(ch_name)
            try:
                html_text = raw.decode('utf-8-sig')
            except UnicodeDecodeError:
                html_text = raw.decode('latin-1', errors='replace')
            parser = ChapterHtmlParser()
            parser.feed(html_text)
            parser.close()
            ch_md = parser.finalize().strip()
            if ch_md:
                chapters_md.append(ch_md)

    out = {
        'ok': True,
        'title': book_title,
        'markdown': '\\n\\n'.join(chapters_md).strip(),
    }
    sys.stdout.buffer.write(json.dumps(out, ensure_ascii=False).encode('utf-8'))

if __name__ == '__main__':
    main()
`;

const PY_PDF_OPT_SCRIPT = `
import json, sys

def extract_with_fitz(pdf_path):
    import fitz
    doc = fitz.open(pdf_path)
    pages = []
    for idx, page in enumerate(doc):
        txt = (page.get_text('text') or '').strip()
        if txt:
            pages.append(txt)
    return 'fitz', '\\n\\n'.join(pages)

def extract_with_pypdf(pdf_path):
    from pypdf import PdfReader
    reader = PdfReader(pdf_path)
    pages = []
    for page in reader.pages:
        txt = (page.extract_text() or '').strip()
        if txt:
            pages.append(txt)
    return 'pypdf', '\\n\\n'.join(pages)

def extract_with_pdfplumber(pdf_path):
    import pdfplumber
    pages = []
    with pdfplumber.open(pdf_path) as pdf:
        for page in pdf.pages:
            txt = (page.extract_text() or '').strip()
            if txt:
                pages.append(txt)
    return 'pdfplumber', '\\n\\n'.join(pages)

def main():
    pdf_path = sys.argv[1]
    for fn in (extract_with_fitz, extract_with_pypdf, extract_with_pdfplumber):
        try:
            backend, text = fn(pdf_path)
            sys.stdout.buffer.write(json.dumps({'ok': True, 'backend': backend, 'text': text}, ensure_ascii=False).encode('utf-8'))
            return
        except ImportError:
            continue
        except Exception:
            continue
    sys.exit(3)

if __name__ == '__main__':
    main()
`;

function resolveStdlibPython() {
  const pyBin = whichBin(['python3', 'python']);
  if (!pyBin) {
    throw new ReelsStudioError(
      ERROR_CODES.TOOL_MISSING,
      'Không tìm thấy python3 trên hệ thống để giải nén tài liệu OOXML/EPUB.',
      { hint: 'Cài đặt Python 3 và đảm bảo lệnh "python3" nằm trong PATH.' },
    );
  }
  return pyBin;
}

export function extractDocxTextSync(filePath) {
  const absPath = assertExistingRegularFile(filePath, 'DOCX document');
  const pyBin = resolveStdlibPython();
  const res = spawnSync(pyBin, ['-c', PY_DOCX_SCRIPT, absPath], {
    shell: false,
    encoding: 'utf8',
    timeout: 20_000,
    maxBuffer: 16 * 1024 * 1024,
  });

  if (res.error || res.status !== 0) {
    const detail = String(res.stderr || res.error?.message || '').trim();
    throw new ReelsStudioError(
      ERROR_CODES.SOURCE_INVALID,
      `Không thể đọc tệp DOCX "${filePath}": ${detail || 'cấu trúc OOXML không hợp lệ'}`,
      { hint: 'Đảm bảo tệp .docx là gói OOXML hợp lệ chứa word/document.xml.' },
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(res.stdout);
  } catch {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Phản hồi giải mã DOCX không hợp lệ cho "${filePath}".`);
  }

  const text = String(parsed.markdown || '').trim();
  if (!text) {
    throw new ReelsStudioError(
      ERROR_CODES.SOURCE_INVALID,
      `Tệp DOCX "${filePath}" không chứa nội dung văn bản nào.`,
    );
  }

  return {
    format: 'docx',
    title: String(parsed.title || '').trim(),
    text,
    backend: 'python3-stdlib-ooxml',
  };
}

export function extractEpubTextSync(filePath) {
  const absPath = assertExistingRegularFile(filePath, 'EPUB document');
  const pyBin = resolveStdlibPython();
  const res = spawnSync(pyBin, ['-c', PY_EPUB_SCRIPT, absPath], {
    shell: false,
    encoding: 'utf8',
    timeout: 25_000,
    maxBuffer: 16 * 1024 * 1024,
  });

  if (res.error || res.status !== 0) {
    const detail = String(res.stderr || res.error?.message || '').trim();
    throw new ReelsStudioError(
      ERROR_CODES.SOURCE_INVALID,
      `Không thể đọc tệp EPUB "${filePath}": ${detail || 'cấu trúc container EPUB không hợp lệ'}`,
      { hint: 'Đảm bảo tệp .epub là kho nén hợp lệ chứa các chương .xhtml/.html.' },
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(res.stdout);
  } catch {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Phản hồi giải mã EPUB không hợp lệ cho "${filePath}".`);
  }

  const text = String(parsed.markdown || '').trim();
  if (!text) {
    throw new ReelsStudioError(
      ERROR_CODES.SOURCE_INVALID,
      `Tệp EPUB "${filePath}" không chứa văn bản chương nào.`,
    );
  }

  return {
    format: 'epub',
    title: String(parsed.title || '').trim(),
    text,
    backend: 'python3-stdlib-epub',
  };
}

// ============================================================================
// 4. PURE NODE.JS PDF STREAM FLATEDECODE + TJ/TJ/TOUNICODE EXTRACTOR
// ============================================================================

const MAX_PDF_INFLATE_BYTES = 16 * 1024 * 1024;

function decodeUtf16BeBytes(bytes) {
  const start = bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff ? 2 : 0;
  let out = '';
  for (let i = start; i + 1 < bytes.length; i += 2) {
    out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
  }
  return out;
}

function isValidUtf8MultiByte(buf) {
  let sawMultibyte = false;
  let i = 0;
  while (i < buf.length) {
    const b = buf[i];
    if (b <= 0x7f) {
      i += 1;
    } else if ((b & 0xe0) === 0xc0) {
      if (i + 1 >= buf.length || (buf[i + 1] & 0xc0) !== 0x80 || b < 0xc2) return false;
      sawMultibyte = true;
      i += 2;
    } else if ((b & 0xf0) === 0xe0) {
      if (i + 2 >= buf.length || (buf[i + 1] & 0xc0) !== 0x80 || (buf[i + 2] & 0xc0) !== 0x80) return false;
      sawMultibyte = true;
      i += 3;
    } else if ((b & 0xf8) === 0xf0) {
      if (
        i + 3 >= buf.length ||
        (buf[i + 1] & 0xc0) !== 0x80 ||
        (buf[i + 2] & 0xc0) !== 0x80 ||
        (buf[i + 3] & 0xc0) !== 0x80
      ) {
        return false;
      }
      sawMultibyte = true;
      i += 4;
    } else {
      return false;
    }
  }
  return sawMultibyte;
}

function decodePdfRawBytes(bytes, cmapInfo = null) {
  if (!bytes || bytes.length === 0) return '';

  // 1. UTF-16BE with BOM
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return decodeUtf16BeBytes(bytes);
  }

  // 2. Apply ToUnicode CMap if populated and matches byte codes
  if (cmapInfo && cmapInfo.map.size > 0) {
    const { map, keyLengths } = cmapInfo;
    let matchedAny = false;
    let out = '';
    let idx = 0;
    while (idx < bytes.length) {
      let hit = false;
      for (const kLen of keyLengths) {
        if (idx + kLen <= bytes.length) {
          let code = 0;
          for (let j = 0; j < kLen; j++) code = (code << 8) | bytes[idx + j];
          const key = `${kLen}:${code}`;
          if (map.has(key)) {
            out += map.get(key);
            idx += kLen;
            hit = true;
            matchedAny = true;
            break;
          }
        }
      }
      if (!hit) {
        out += String.fromCharCode(bytes[idx]);
        idx += 1;
      }
    }
    if (matchedAny) return out;
  }

  const buf = Buffer.from(bytes);
  // 3. UTF-8 BOM or valid multi-byte UTF-8 (e.g. direct UTF-8 Vietnamese PDF text stream)
  if (
    (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) ||
    isValidUtf8MultiByte(buf)
  ) {
    return buf.toString('utf8').replace(/^\uFEFF/, '');
  }

  // 4. Heuristic UTF-16BE without BOM (common in hex strings <00410042...>)
  if (buf.length >= 2 && buf.length % 2 === 0) {
    let zeroHighCount = 0;
    let vietRangeCount = 0;
    const pairs = buf.length / 2;
    for (let i = 0; i < buf.length; i += 2) {
      const code = (buf[i] << 8) | buf[i + 1];
      if (buf[i] === 0x00 && buf[i + 1] >= 0x20 && buf[i + 1] <= 0x7e) zeroHighCount++;
      if ((code >= 0x00c0 && code <= 0x024f) || (code >= 0x1e00 && code <= 0x1eff)) vietRangeCount++;
    }
    if (zeroHighCount + vietRangeCount >= Math.ceil(pairs * 0.6)) {
      return decodeUtf16BeBytes(buf);
    }
  }

  return buf.toString('latin1');
}

function parseToUnicodeCmap(streamStr, cmapState) {
  if (!streamStr.includes('beginbfchar') && !streamStr.includes('beginbfrange')) return;

  const hexToUnicode = (hexStr) => {
    const clean = hexStr.replace(/\s+/g, '');
    if (!clean) return '';
    const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
    const bytes = [];
    for (let i = 0; i < padded.length; i += 2) {
      bytes.push(Number.parseInt(padded.slice(i, i + 2), 16));
    }
    if (bytes.length >= 2 && bytes.length % 2 === 0) {
      return decodeUtf16BeBytes(bytes);
    }
    return String.fromCharCode(bytes[0] || 0);
  };

  const bfCharRe = /beginbfchar([\s\S]*?)endbfchar/g;
  let m;
  while ((m = bfCharRe.exec(streamStr)) !== null) {
    const pairRe = /<([0-9a-fA-F\s]+)>\s*<([0-9a-fA-F\s]+)>/g;
    let pm;
    while ((pm = pairRe.exec(m[1])) !== null) {
      const srcHex = pm[1].replace(/\s+/g, '');
      const kLen = Math.max(1, Math.ceil(srcHex.length / 2));
      const code = Number.parseInt(srcHex, 16);
      if (Number.isFinite(code)) {
        cmapState.keyLengths.add(kLen);
        cmapState.map.set(`${kLen}:${code}`, hexToUnicode(pm[2]));
      }
    }
  }

  const bfRangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = bfRangeRe.exec(streamStr)) !== null) {
    const rangeRe = /<([0-9a-fA-F\s]+)>\s*<([0-9a-fA-F\s]+)>\s*(?:<([0-9a-fA-F\s]+)>|\[([\s\S]*?)\])/g;
    let rm;
    while ((rm = rangeRe.exec(m[1])) !== null) {
      const startHex = rm[1].replace(/\s+/g, '');
      const endHex = rm[2].replace(/\s+/g, '');
      const kLen = Math.max(1, Math.ceil(startHex.length / 2));
      const startCode = Number.parseInt(startHex, 16);
      const endCode = Number.parseInt(endHex, 16);
      if (!Number.isFinite(startCode) || !Number.isFinite(endCode) || endCode < startCode || endCode - startCode > 2048) {
        continue;
      }
      cmapState.keyLengths.add(kLen);
      if (rm[3] !== undefined) {
        const baseStr = hexToUnicode(rm[3]);
        const baseCp = baseStr.codePointAt(0) || 0;
        for (let c = startCode; c <= endCode; c++) {
          cmapState.map.set(`${kLen}:${c}`, String.fromCodePoint(baseCp + (c - startCode)));
        }
      } else if (rm[4] !== undefined) {
        const items = [...rm[4].matchAll(/<([0-9a-fA-F\s]+)>/g)].map((x) => hexToUnicode(x[1]));
        for (let i = 0; i < items.length && startCode + i <= endCode; i++) {
          cmapState.map.set(`${kLen}:${startCode + i}`, items[i]);
        }
      }
    }
  }
}

function readPdfLiteralBytes(src, startIdx) {
  // src[startIdx] === '('
  const bytes = [];
  let depth = 1;
  let i = startIdx + 1;
  while (i < src.length && depth > 0) {
    const ch = src.charCodeAt(i);
    if (ch === 0x5c) {
      // backslash escape
      i += 1;
      if (i >= src.length) break;
      const esc = src.charCodeAt(i);
      if (esc === 0x6e) { bytes.push(0x0a); i += 1; } // \n
      else if (esc === 0x72) { bytes.push(0x0d); i += 1; } // \r
      else if (esc === 0x74) { bytes.push(0x09); i += 1; } // \t
      else if (esc === 0x62) { bytes.push(0x08); i += 1; } // \b
      else if (esc === 0x66) { bytes.push(0x0c); i += 1; } // \f
      else if (esc === 0x0d) {
        // \<CR> or \<CR><LF> line continuation
        i += 1;
        if (i < src.length && src.charCodeAt(i) === 0x0a) i += 1;
      } else if (esc === 0x0a) {
        i += 1;
      } else if (esc >= 0x30 && esc <= 0x37) {
        // 1..3 octal digits
        let oct = src[i];
        i += 1;
        if (i < src.length && src.charCodeAt(i) >= 0x30 && src.charCodeAt(i) <= 0x37) {
          oct += src[i];
          i += 1;
          if (i < src.length && src.charCodeAt(i) >= 0x30 && src.charCodeAt(i) <= 0x37) {
            oct += src[i];
            i += 1;
          }
        }
        bytes.push(Number.parseInt(oct, 8) & 0xff);
      } else {
        bytes.push(esc & 0xff);
        i += 1;
      }
    } else if (ch === 0x28) {
      depth += 1;
      bytes.push(ch);
      i += 1;
    } else if (ch === 0x29) {
      depth -= 1;
      if (depth > 0) bytes.push(ch);
      i += 1;
    } else {
      bytes.push(ch & 0xff);
      i += 1;
    }
  }
  return { bytes, nextIdx: i };
}

function readPdfHexBytes(src, startIdx) {
  // src[startIdx] === '<' (and NOT '<<')
  let hex = '';
  let i = startIdx + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '>') {
      i += 1;
      break;
    }
    if (/[0-9a-fA-F]/.test(ch)) {
      hex += ch;
    }
    i += 1;
  }
  if (hex.length % 2 === 1) hex += '0';
  const bytes = [];
  for (let k = 0; k < hex.length; k += 2) {
    bytes.push(Number.parseInt(hex.slice(k, k + 2), 16));
  }
  return { bytes, nextIdx: i };
}

function tokenizePdfContentStream(src) {
  const tokens = [];
  let i = 0;
  const len = src.length;

  while (i < len) {
    const code = src.charCodeAt(i);
    // Whitespace
    if (code === 0x00 || code === 0x09 || code === 0x0a || code === 0x0c || code === 0x0d || code === 0x20) {
      i += 1;
      continue;
    }
    // Comment %...
    if (code === 0x25) {
      while (i < len && src.charCodeAt(i) !== 0x0a && src.charCodeAt(i) !== 0x0d) i += 1;
      continue;
    }
    // Literal string (...)
    if (code === 0x28) {
      const { bytes, nextIdx } = readPdfLiteralBytes(src, i);
      tokens.push({ type: 'str', bytes });
      i = nextIdx;
      continue;
    }
    // Dictionary << or >> vs Hex string <...>
    if (code === 0x3c) {
      if (i + 1 < len && src.charCodeAt(i + 1) === 0x3c) {
        tokens.push({ type: 'dict_open' });
        i += 2;
      } else {
        const { bytes, nextIdx } = readPdfHexBytes(src, i);
        tokens.push({ type: 'str', bytes });
        i = nextIdx;
      }
      continue;
    }
    if (code === 0x3e) {
      if (i + 1 < len && src.charCodeAt(i + 1) === 0x3e) {
        tokens.push({ type: 'dict_close' });
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }
    // Array [ ... ]
    if (code === 0x5b) {
      tokens.push({ type: 'arr_open' });
      i += 1;
      continue;
    }
    if (code === 0x5d) {
      // Collapse preceding items up to arr_open into an array token
      const items = [];
      while (tokens.length > 0 && tokens[tokens.length - 1].type !== 'arr_open') {
        items.unshift(tokens.pop());
      }
      if (tokens.length > 0 && tokens[tokens.length - 1].type === 'arr_open') {
        tokens.pop();
      }
      tokens.push({ type: 'arr', items });
      i += 1;
      continue;
    }
    // Name /Foo
    if (code === 0x2f) {
      let j = i + 1;
      while (j < len && !/[\s()<>[\]{}/%]/.test(src[j])) j += 1;
      tokens.push({ type: 'name', value: src.slice(i + 1, j) });
      i = j;
      continue;
    }
    // Number or Operator
    let j = i;
    while (j < len && !/[\s()<>[\]{}/%]/.test(src[j])) j += 1;
    const word = src.slice(i, j);
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) {
      tokens.push({ type: 'num', value: Number.parseFloat(word) });
    } else {
      tokens.push({ type: 'op', value: word });
    }
    i = j;
  }

  return tokens;
}

function extractTextFromPdfTokens(tokens, cmapInfo) {
  const out = [];
  const operands = [];
  let lastTmY = null;

  const pushNewline = () => {
    if (out.length > 0 && !out[out.length - 1].endsWith('\n')) {
      out.push('\n');
    }
  };

  for (const tok of tokens) {
    if (tok.type !== 'op') {
      operands.push(tok);
      if (operands.length > 32) operands.shift();
      continue;
    }

    const op = tok.value;
    if (op === 'BT') {
      lastTmY = null;
      operands.length = 0;
    } else if (op === 'ET') {
      pushNewline();
      operands.length = 0;
    } else if (op === 'Tj') {
      const arg = operands.pop();
      if (arg && arg.type === 'str') {
        out.push(decodePdfRawBytes(arg.bytes, cmapInfo));
      }
      operands.length = 0;
    } else if (op === "'") {
      pushNewline();
      const arg = operands.pop();
      if (arg && arg.type === 'str') {
        out.push(decodePdfRawBytes(arg.bytes, cmapInfo));
      }
      operands.length = 0;
    } else if (op === '"') {
      pushNewline();
      const arg = operands.pop();
      if (arg && arg.type === 'str') {
        out.push(decodePdfRawBytes(arg.bytes, cmapInfo));
      }
      operands.length = 0;
    } else if (op === 'TJ') {
      const arr = operands.pop();
      if (arr && arr.type === 'arr') {
        for (const item of arr.items) {
          if (item.type === 'str') {
            out.push(decodePdfRawBytes(item.bytes, cmapInfo));
          } else if (item.type === 'num' && item.value <= -120) {
            // PDF kerning negative displacement >= 0.12em represents an inter-word space
            const prev = out.length > 0 ? out[out.length - 1] : '';
            if (prev && !/\s$/.test(prev)) {
              out.push(' ');
            }
          }
        }
      }
      operands.length = 0;
    } else if (op === 'T*') {
      pushNewline();
      operands.length = 0;
    } else if (op === 'Td' || op === 'TD') {
      if (operands.length >= 2) {
        const ty = operands[operands.length - 1];
        const tx = operands[operands.length - 2];
        if (ty.type === 'num' && Math.abs(ty.value) > 0.5) {
          pushNewline();
        } else if (tx.type === 'num' && tx.value > 4 && out.length > 0 && !/\s$/.test(out[out.length - 1])) {
          out.push(' ');
        }
      }
      operands.length = 0;
    } else if (op === 'Tm') {
      if (operands.length >= 6) {
        const yTok = operands[operands.length - 1];
        if (yTok.type === 'num') {
          if (lastTmY !== null && Math.abs(yTok.value - lastTmY) > 1.5) {
            pushNewline();
          }
          lastTmY = yTok.value;
        }
      }
      operands.length = 0;
    } else {
      operands.length = 0;
    }
  }

  return out.join('');
}

function inflatePdfStreamSlice(rawSlice) {
  let slice = rawSlice;
  // Trim trailing CR/LF right before endstream
  if (slice.length > 0 && slice[slice.length - 1] === 0x0a) {
    slice = slice.subarray(0, slice.length - 1);
    if (slice.length > 0 && slice[slice.length - 1] === 0x0d) {
      slice = slice.subarray(0, slice.length - 1);
    }
  } else if (slice.length > 0 && slice[slice.length - 1] === 0x0d) {
    slice = slice.subarray(0, slice.length - 1);
  }

  for (const candidate of [slice, rawSlice]) {
    try {
      return zlib.inflateSync(candidate, { maxOutputLength: MAX_PDF_INFLATE_BYTES });
    } catch {}
    try {
      return zlib.inflateRawSync(candidate, { maxOutputLength: MAX_PDF_INFLATE_BYTES });
    } catch {}
  }
  return null;
}

export function extractPdfTextNativeBuffer(pdfBuf) {
  if (!Buffer.isBuffer(pdfBuf) || pdfBuf.length < 8) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, 'Dữ liệu PDF rỗng hoặc bị hỏng.');
  }

  const headPreview = pdfBuf.subarray(0, Math.min(1024, pdfBuf.length)).toString('latin1');
  if (!headPreview.includes('%PDF-')) {
    throw new ReelsStudioError(
      ERROR_CODES.SOURCE_INVALID,
      'Tệp đầu vào không có chữ ký định dạng %PDF- hợp lệ.',
    );
  }

  const latin = pdfBuf.toString('latin1');
  const decodedStreams = [];
  const streamRe = /<<([\s\S]*?)>>\s*stream(?:\r\n|\n|\r)/g;

  let m;
  while ((m = streamRe.exec(latin)) !== null) {
    const dictStr = m[1];
    const dataStart = m.index + m[0].length;
    const endIdx = latin.indexOf('endstream', dataStart);
    if (endIdx === -1) break;

    const rawSlice = pdfBuf.subarray(dataStart, endIdx);
    streamRe.lastIndex = endIdx + 'endstream'.length;

    const isFlate = /\/FlateDecode\b|\/Fl\b/.test(dictStr);
    const hasUnsupportedOnly =
      /\/DCTDecode\b|\/JPXDecode\b|\/CCITTFaxDecode\b|\/JBIG2Decode\b/.test(dictStr) && !isFlate;
    if (hasUnsupportedOnly) continue;

    let unpacked = null;
    if (isFlate) {
      unpacked = inflatePdfStreamSlice(rawSlice);
    } else if (!/\/Filter\b/.test(dictStr)) {
      unpacked = rawSlice;
    } else {
      // Attempt opportunistic FlateDecode in case filter array contains FlateDecode
      unpacked = inflatePdfStreamSlice(rawSlice);
    }

    if (unpacked && unpacked.length > 0) {
      decodedStreams.push(unpacked.toString('latin1'));
    }
  }

  // Pass 1: Build ToUnicode CMap tables if any stream defines beginbfchar/beginbfrange
  const cmapState = { map: new Map(), keyLengths: new Set() };
  for (const s of decodedStreams) {
    parseToUnicodeCmap(s, cmapState);
  }
  const cmapInfo = {
    map: cmapState.map,
    keyLengths: [...cmapState.keyLengths].sort((a, b) => b - a),
  };

  // Pass 2: Extract text operators Tj / TJ / ' / " from content streams
  const textBlocks = [];
  for (const s of decodedStreams) {
    if (!/\b(?:Tj|TJ|BT)\b/.test(s) && !s.includes("'") && !s.includes('"')) continue;
    if (s.includes('beginbfchar') || s.includes('beginbfrange')) continue;
    const tokens = tokenizePdfContentStream(s);
    const chunk = extractTextFromPdfTokens(tokens, cmapInfo)
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (chunk) {
      textBlocks.push(chunk);
    }
  }

  return textBlocks.join('\n\n').trim();
}

export function extractPdfTextSync(filePath, opts = {}) {
  const absPath = assertExistingRegularFile(filePath, 'PDF document');
  const pdfBuf = fs.readFileSync(absPath);
  const headPreview = pdfBuf.subarray(0, Math.min(1024, pdfBuf.length)).toString('latin1');
  if (!headPreview.includes('%PDF-')) {
    throw new ReelsStudioError(
      ERROR_CODES.SOURCE_INVALID,
      `Tệp "${filePath}" không phải là tài liệu PDF hợp lệ (thiếu header %PDF-).`,
    );
  }

  const backendMode = String(opts.pdfBackend || 'auto').toLowerCase();
  let extractedText = '';
  let usedBackend = '';

  // Priority (a): Python fitz (PyMuPDF) / pypdf / pdfplumber if available
  if (backendMode === 'auto' || backendMode === 'python') {
    const pyWithPdf =
      findPythonWithPackage(['fitz', 'pymupdf', 'pypdf', 'pdfplumber']) ||
      whichBin(['python3', 'python']);
    if (pyWithPdf) {
      const pyRes = spawnSync(pyWithPdf, ['-c', PY_PDF_OPT_SCRIPT, absPath], {
        shell: false,
        encoding: 'utf8',
        timeout: 20_000,
        maxBuffer: 16 * 1024 * 1024,
      });
      if (!pyRes.error && pyRes.status === 0 && pyRes.stdout) {
        try {
          const parsed = JSON.parse(pyRes.stdout);
          if (parsed?.ok && String(parsed.text || '').trim()) {
            extractedText = String(parsed.text).trim();
            usedBackend = `python-${parsed.backend}`;
          }
        } catch {}
      }
    }
  }

  // Priority (b): pdftotext binary if available
  if (!extractedText && (backendMode === 'auto' || backendMode === 'pdftotext')) {
    const pdftotextBin = findVenvBinary(['pdftotext']);
    if (pdftotextBin) {
      const binRes = spawnSync(pdftotextBin, ['-enc', 'UTF-8', absPath, '-'], {
        shell: false,
        encoding: 'utf8',
        timeout: 20_000,
        maxBuffer: 16 * 1024 * 1024,
      });
      if (!binRes.error && binRes.status === 0 && String(binRes.stdout || '').trim()) {
        extractedText = String(binRes.stdout).replace(/\f/g, '\n\n').trim();
        usedBackend = 'pdftotext';
      }
    }
  }

  // Priority (c): Pure Node.js FlateDecode + Tj/TJ stream parser
  if (!extractedText && (backendMode === 'auto' || backendMode === 'native')) {
    extractedText = extractPdfTextNativeBuffer(pdfBuf);
    if (extractedText) {
      usedBackend = 'node-native-flatedecode';
    }
  }

  const normalized = String(extractedText || '')
    .replace(/\0/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!normalized || !/[\p{L}\p{N}]/u.test(normalized)) {
    throw new ReelsStudioError(
      ERROR_CODES.SOURCE_INVALID,
      `Tệp PDF "${filePath}" không chứa lớp văn bản có thể đọc (có thể là bản PDF ảnh scan trắng chữ). Gợi ý: Hãy nhận dạng chữ (OCR) sang .txt, .md hoặc .docx trước khi dựng video.`,
      {
        hint: 'Chuyển PDF scan qua công cụ OCR tiếng Việt để lấy tệp .txt/.md/.docx rồi chạy lại lệnh doc-video.',
      },
    );
  }

  return {
    format: 'pdf',
    title: '',
    text: normalized,
    backend: usedBackend || 'node-native-flatedecode',
  };
}

// ============================================================================
// 5. UNIFIED FILE EXTRACTOR (.TXT, .MD, .JSON, .DOCX, .EPUB, .PDF)
// ============================================================================

function assertExistingRegularFile(filePath, label = 'Document file') {
  if (!filePath || typeof filePath !== 'string') {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `${label} path is required`);
  }
  const abs = path.resolve(filePath);
  let st;
  try {
    st = fs.statSync(abs);
  } catch {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} not found: ${filePath}`);
  }
  if (!st.isFile()) {
    throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `${label} must be a regular file: ${filePath}`);
  }
  return abs;
}

export function extractDocumentFromFileSync(filePath, opts = {}) {
  const absIn = assertExistingRegularFile(filePath, 'Document file');
  const ext = path.extname(absIn).toLowerCase() || '.txt';

  if (!SUPPORTED_DOC_EXTENSIONS.includes(ext)) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      `Unsupported document extension "${ext}" (supported: ${SUPPORTED_DOC_EXTENSIONS.join(', ')})`,
    );
  }

  if (ext === '.txt' || ext === '.md') {
    const content = fs.readFileSync(absIn, 'utf8');
    return {
      source: absIn,
      ext,
      format: ext.slice(1),
      title: '',
      text: content,
      rawJson: null,
      backend: 'fs-utf8',
    };
  }

  if (ext === '.json') {
    const content = fs.readFileSync(absIn, 'utf8');
    let parsedJson;
    try {
      parsedJson = JSON.parse(content.replace(/^\uFEFF/, ''));
    } catch {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid JSON document: ${filePath}`);
    }
    return {
      source: absIn,
      ext,
      format: 'json',
      title: '',
      text: content,
      rawJson: parsedJson,
      backend: 'json-parse',
    };
  }

  if (ext === '.docx') {
    const res = extractDocxTextSync(absIn);
    return {
      source: absIn,
      ext,
      format: 'docx',
      title: res.title,
      text: res.text,
      rawJson: null,
      backend: res.backend,
    };
  }

  if (ext === '.epub') {
    const res = extractEpubTextSync(absIn);
    return {
      source: absIn,
      ext,
      format: 'epub',
      title: res.title,
      text: res.text,
      rawJson: null,
      backend: res.backend,
    };
  }

  // .pdf
  const res = extractPdfTextSync(absIn, opts);
  return {
    source: absIn,
    ext,
    format: 'pdf',
    title: res.title,
    text: res.text,
    rawJson: null,
    backend: res.backend,
  };
}

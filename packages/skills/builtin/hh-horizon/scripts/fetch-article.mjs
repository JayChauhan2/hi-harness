#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import { lstat, mkdir, readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

const MAX_DOWNLOAD_BYTES = 5 * 1024 * 1024; // 5 MiB
const DEFAULT_TIMEOUT_MS = 12_000;
const MAX_REDIRECT_HOPS = 3;
const MAX_BATCH_URLS = 12;
const DEFAULT_CONCURRENCY = 5;
const DEFAULT_MAX_CHARS = 3200;
const MAX_IMAGES_PER_ARTICLE = 5;

const BLOCKED_LOCAL_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.lan',
  '.home.arpa',
  '.corp',
  '.intranet',
  '.localdomain',
];

const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'access_token',
  'id_token',
  'refresh_token',
  'auth',
  'auth_token',
  'sig',
  'signature',
  'x-amz-signature',
  'x-amz-credential',
  'x-amz-security-token',
  'x-goog-signature',
  'x-oss-signature',
  'x-signature',
  'apikey',
  'api_key',
  'secret',
  'password',
  'passwd',
  'session',
  'session_id',
  'jwt',
  'bearer',
  'xsec_token',
]);

const JUNK_IMAGE_RE =
  /(?:^data:|\.svg(?:$|[?#])|\.ico(?:$|[?#])|\/avatar|cdn-avatars|avatars\d*\.githubusercontent|\/emoji|\/badge|\/icon|\/pixel|\/spacer|\/sprite|favicon|1x1|gravatar\.com|doubleclick\.net|google-analytics|googletagmanager|analytics\.|scorecardresearch|facebook\.com\/tr)/i;

const ANTI_BOT_RE =
  /(?:just a moment\.\.\.|cf-browser-verification|attention required!\s*\|\s*cloudflare|checking your browser before accessing|enable javascript and cookies to continue|access denied|please verify you are a human|ray id:\s*[a-f0-9]+)/i;

const SKIP_PRIMARY_LINK_RE =
  /(?:twitter\.com\/intent|x\.com\/intent|facebook\.com\/sharer|linkedin\.com\/share|service\.weibo\.com|t\.me\/share|reddit\.com\/submit|mailto:|javascript:|#)/i;

const HELP_TEXT = `fetch-article.mjs — Concurrently fetch primary articles, extract clean text & ranked image URLs (zero-dep, T2-lock & anti-SSRF)

Usage:
  node fetch-article.mjs --url <https://...> [--url <https://...> ...] [options]

Flags:
  --url <https://...>     Required (repeatable, 1..12 URLs). Public HTTPS article/AIHOT item URLs.
  --issue-id <issueId>    Issue ID checked once against note/editions.jsonl internalStart T2 lock.
  --dir <goalDir>         Goal workspace directory (default: cwd).
  --save-dir <rel-dir>    Optional. Save clean extracted text per article to <rel-dir>/<idx>-<slug>.txt.
  --out <rel-file>        Optional. Write full JSON manifest to file and print compact summary to stdout.
  --max-chars <200..20000> Max cleaned readable chars per article (default: 3200).
  --help, -h              Print this help and exit 0.

Features & Guardrails:
  - Smart AIHOT resolution: aihot.news/items/* automatically resolves outbound primary article link (falls back gracefully).
  - Extracts clean text (preserving tables/numbers/lists) + up to 5 ranked real HTTPS image candidates per article.
  - Flags JS-shell/403/Cloudflare pages with needsBrowser:true without failing the batch; enforces T2 lock & VPN-safe anti-SSRF.

Example:
  node fetch-article.mjs --url "https://aihot.news/items/abc" --url "https://openai.com/index/foo" --issue-id 2026-12-23 --dir . --save-dir note/drafts/2026-12-23/articles
`;

export class FetchArticleError extends Error {
  constructor(code, reason) {
    super(reason);
    this.code = code;
    this.reason = reason;
  }
}

function isBlockedLocalHostname(hostname) {
  const h = hostname.toLowerCase().replace(/\.+$/, '');
  if (!h || h === 'localhost' || !h.includes('.')) return true;
  return BLOCKED_LOCAL_SUFFIXES.some((suffix) => h.endsWith(suffix));
}

function isVpnTunFakeIpv4(ip) {
  if (typeof ip !== 'string') return false;
  const trimmed = ip.trim().replace(/^\[|\]$/g, '');
  if (!net.isIPv4(trimmed)) return false;
  const [a, b] = trimmed.split('.').map(Number);
  if (a === 10) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isPrivateIpv4(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return true;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = nums;
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && nums[2] === 0) return true;
  if (a === 192 && b === 0 && nums[2] === 2) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function parseIpv6Groups(rawIp) {
  const ip = rawIp.split('%')[0].toLowerCase();
  let normalized = ip;
  const lastColon = ip.lastIndexOf(':');
  if (lastColon !== -1 && ip.slice(lastColon + 1).includes('.')) {
    const v4 = ip.slice(lastColon + 1);
    if (!net.isIPv4(v4)) return null;
    const octets = v4.split('.').map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${ip.slice(0, lastColon)}:${hi}:${lo}`;
  }
  const halves = normalized.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  if (missing < 0 || (halves.length === 1 && left.length !== 8)) return null;
  const full = [...left, ...Array(missing).fill('0'), ...right];
  if (full.length !== 8) return null;
  const groups = full.map((part) =>
    /^[0-9a-f]{1,4}$/.test(part) ? Number.parseInt(part, 16) : -1,
  );
  if (groups.some((g) => g < 0 || g > 0xffff)) return null;
  return groups;
}

export function isPrivateIp(ip) {
  if (typeof ip !== 'string' || !ip.trim()) return true;
  const trimmed = ip.trim().replace(/^\[|\]$/g, '');
  if (net.isIPv4(trimmed)) return isPrivateIpv4(trimmed);
  if (net.isIPv6(trimmed)) {
    const g = parseIpv6Groups(trimmed);
    if (!g) return true;
    const allZeroPrefix6 = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0;
    if (allZeroPrefix6 && g[5] === 0 && g[6] === 0 && (g[7] === 0 || g[7] === 1)) return true;
    if (allZeroPrefix6 && g[5] === 0xffff) return true;
    if (allZeroPrefix6 && g[5] === 0) return true;
    if ((g[0] & 0xfe00) === 0xfc00) return true;
    if ((g[0] & 0xffc0) === 0xfe80) return true;
    if ((g[0] & 0xffc0) === 0xfec0) return true;
    if ((g[0] & 0xff00) === 0xff00) return true;
    if (g[0] === 0x2001 && g[1] === 0x0db8) return true;
    return false;
  }
  return true;
}

export function validateArticleUrl(rawUrl, { checkSensitiveParams = true } = {}) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new FetchArticleError('ERR_UNSAFE_URL', 'Article URL must be a non-empty string.');
  }
  let url;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new FetchArticleError('ERR_UNSAFE_URL', `Malformed URL "${rawUrl}".`);
  }
  if (url.protocol !== 'https:') {
    throw new FetchArticleError(
      'ERR_UNSAFE_URL',
      `Only https:// URLs are allowed; got "${url.protocol}".`,
    );
  }
  if (url.username || url.password) {
    throw new FetchArticleError('ERR_UNSAFE_URL', 'URLs with embedded credentials are forbidden.');
  }
  const host = url.hostname.toLowerCase();
  if (!host) {
    throw new FetchArticleError('ERR_UNSAFE_URL', 'URL must include a hostname.');
  }
  const bareHost = host.replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (net.isIP(bareHost)) {
    if (isPrivateIp(bareHost)) {
      throw new FetchArticleError('ERR_SSRF_BLOCKED', `Blocked private IP literal "${bareHost}".`);
    }
  } else if (isBlockedLocalHostname(bareHost)) {
    throw new FetchArticleError('ERR_SSRF_BLOCKED', `Blocked local/internal host "${host}".`);
  }
  if (checkSensitiveParams) {
    for (const rawKey of url.searchParams.keys()) {
      const lower = rawKey.toLowerCase();
      if (
        SENSITIVE_QUERY_KEYS.has(lower) ||
        lower.endsWith('_token') ||
        lower.endsWith('_sig') ||
        lower.endsWith('_signature') ||
        lower.endsWith('_secret')
      ) {
        throw new FetchArticleError(
          'ERR_UNSAFE_URL',
          `URL contains forbidden credential/signature query parameter "${rawKey}".`,
        );
      }
    }
  }
  return url;
}

async function assertExternalAllowedForIssue(goalDir, issueId) {
  const editionsPath = path.join(goalDir, 'note', 'editions.jsonl');
  let raw;
  try {
    raw = await readFile(editionsPath, 'utf8');
  } catch (err) {
    if (err?.code === 'ENOENT') return;
    throw err;
  }
  const targetIssueId = issueId?.trim() || new Date().toISOString().slice(0, 10);
  const lines = raw.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    let ev;
    try {
      ev = JSON.parse(line);
    } catch {
      throw new FetchArticleError(
        'CORRUPT_LEDGER',
        `Malformed JSON at note/editions.jsonl line ${i + 1}.`,
      );
    }
    if (ev?.type === 'internalStart' && ev?.issueId === targetIssueId) {
      throw new FetchArticleError(
        'ERR_EXTERNAL_LOCKED_AFTER_T2',
        `External article fetch is blocked for issue "${targetIssueId}" after internalStart.`,
      );
    }
  }
}

async function validateSafeRelPath(goalDir, relPath, expectFile = true) {
  if (
    typeof relPath !== 'string' ||
    !relPath.trim() ||
    relPath.trim() !== relPath ||
    path.isAbsolute(relPath) ||
    /[\\\u0000-\u001f\u007f]/.test(relPath)
  ) {
    throw new FetchArticleError(
      'ERR_INVALID_OUTPUT_PATH',
      `Path "${relPath}" must be a clean relative path inside --dir.`,
    );
  }
  const segments = relPath.split('/');
  if (segments.some((s) => !s || s === '.' || s === '..')) {
    throw new FetchArticleError(
      'ERR_INVALID_OUTPUT_PATH',
      `Path "${relPath}" must not contain "..", ".", or empty segments.`,
    );
  }
  let canonicalDir;
  try {
    canonicalDir = await realpath(goalDir);
  } catch {
    throw new FetchArticleError(
      'ERR_INVALID_OUTPUT_PATH',
      `Goal directory "${goalDir}" not found.`,
    );
  }
  let cur = canonicalDir;
  for (let i = 0; i < segments.length; i += 1) {
    cur = path.join(cur, segments[i]);
    try {
      const st = await lstat(cur);
      if (st.isSymbolicLink()) {
        throw new FetchArticleError(
          'ERR_INVALID_OUTPUT_PATH',
          `Symlink encountered along path "${relPath}".`,
        );
      }
      if (i < segments.length - 1 && !st.isDirectory()) {
        throw new FetchArticleError(
          'ERR_INVALID_OUTPUT_PATH',
          `Parent segment "${segments[i]}" is not a directory.`,
        );
      }
      if (i === segments.length - 1) {
        if (expectFile && !st.isFile()) {
          throw new FetchArticleError(
            'ERR_INVALID_OUTPUT_PATH',
            `Target "${relPath}" exists and is not a regular file.`,
          );
        }
        if (!expectFile && !st.isDirectory()) {
          throw new FetchArticleError(
            'ERR_INVALID_OUTPUT_PATH',
            `Target "${relPath}" exists and is not a directory.`,
          );
        }
      }
    } catch (err) {
      if (err instanceof FetchArticleError) throw err;
      if (err?.code === 'ENOENT') break;
      throw err;
    }
  }
  const outPath = path.resolve(canonicalDir, ...segments);
  if (!outPath.startsWith(canonicalDir + path.sep)) {
    throw new FetchArticleError(
      'ERR_INVALID_OUTPUT_PATH',
      `Path "${relPath}" escapes goal directory.`,
    );
  }
  return { outPath, relPath: segments.join('/') };
}

async function atomicWriteBytes(outPath, buf) {
  const dir = path.dirname(outPath);
  await mkdir(dir, { recursive: true });
  const tmpPath = path.join(
    dir,
    `.${path.basename(outPath)}.tmp.${process.pid}.${randomBytes(6).toString('hex')}`,
  );
  try {
    await writeFile(tmpPath, buf, { mode: 0o600 });
    await rename(tmpPath, outPath);
  } catch (err) {
    await unlink(tmpPath).catch(() => {});
    throw err;
  }
}

async function assertHostResolvesPublic(parsedUrl, lookupImpl) {
  const bare = parsedUrl.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '');
  if (net.isIP(bare)) {
    if (isPrivateIp(bare)) {
      throw new FetchArticleError('ERR_SSRF_BLOCKED', `Blocked private IP "${bare}".`);
    }
    return;
  }
  if (isBlockedLocalHostname(bare)) {
    throw new FetchArticleError('ERR_SSRF_BLOCKED', `Blocked local/internal host "${bare}".`);
  }
  const allowVpnTunFakeIp = parsedUrl.protocol === 'https:';
  let records;
  try {
    records = await lookupImpl(bare, { all: true });
  } catch (err) {
    throw new FetchArticleError(
      'ERR_DNS_FAILED',
      `DNS lookup failed for "${bare}": ${err?.message ?? String(err)}`,
    );
  }
  if (!Array.isArray(records) || records.length === 0) {
    throw new FetchArticleError(
      'ERR_DNS_FAILED',
      `DNS lookup returned no addresses for "${bare}".`,
    );
  }
  for (const rec of records) {
    const addr = typeof rec === 'string' ? rec : rec?.address;
    if (!addr) {
      throw new FetchArticleError(
        'ERR_SSRF_BLOCKED',
        `Host "${bare}" resolved to private or blocked IP "${String(addr)}".`,
      );
    }
    if (isPrivateIp(addr)) {
      if (allowVpnTunFakeIp && isVpnTunFakeIpv4(addr)) {
        continue;
      }
      throw new FetchArticleError(
        'ERR_SSRF_BLOCKED',
        `Host "${bare}" resolved to private or blocked IP "${String(addr)}".`,
      );
    }
  }
}

async function downloadPageWithRedirects(initialUrl, lookupImpl, fetchImpl, timeoutMs) {
  const signal = AbortSignal.timeout(timeoutMs);
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
    const parsed = validateArticleUrl(currentUrl);
    await assertHostResolvesPublic(parsed, lookupImpl);

    let res;
    try {
      res = await fetchImpl(parsed.href, {
        method: 'GET',
        redirect: 'manual',
        signal,
        headers: {
          accept: 'text/html,application/xhtml+xml,text/markdown,text/plain;q=0.9,*/*;q=0.1',
          'user-agent': 'Mozilla/5.0 (compatible; hh-horizon/1.0)',
        },
      });
    } catch (err) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        throw new FetchArticleError('ERR_TIMEOUT', `Article fetch timed out after ${timeoutMs}ms.`);
      }
      throw new FetchArticleError(
        'ERR_FETCH_FAILED',
        `Failed to fetch article: ${err?.message ?? String(err)}`,
      );
    }

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers?.get?.('location');
      if (!loc) {
        throw new FetchArticleError(
          'ERR_FETCH_FAILED',
          `Redirect status ${res.status} missing Location header.`,
        );
      }
      if (hop >= MAX_REDIRECT_HOPS) {
        throw new FetchArticleError(
          'ERR_TOO_MANY_REDIRECTS',
          `Exceeded maximum redirect hops (${MAX_REDIRECT_HOPS}).`,
        );
      }
      try {
        currentUrl = new URL(loc, parsed.href).href;
      } catch {
        throw new FetchArticleError('ERR_UNSAFE_URL', `Invalid redirect Location "${loc}".`);
      }
      continue;
    }

    const contentType = (res.headers?.get?.('content-type') ?? '').toLowerCase();
    const contentLengthHeader = res.headers?.get?.('content-length');
    if (contentLengthHeader) {
      const declared = Number(contentLengthHeader);
      if (Number.isFinite(declared) && declared > MAX_DOWNLOAD_BYTES) {
        throw new FetchArticleError(
          'ERR_DOWNLOAD_TOO_LARGE',
          `Declared Content-Length (${declared} bytes) exceeds 5 MiB download cap.`,
        );
      }
    }

    const chunks = [];
    let total = 0;
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const buf = Buffer.from(value);
          total += buf.byteLength;
          if (total > MAX_DOWNLOAD_BYTES) {
            await reader.cancel().catch(() => {});
            throw new FetchArticleError(
              'ERR_DOWNLOAD_TOO_LARGE',
              `Article download exceeded 5 MiB (${MAX_DOWNLOAD_BYTES} bytes) cap.`,
            );
          }
          chunks.push(buf);
        }
      } finally {
        reader.releaseLock?.();
      }
    } else {
      const arr = Buffer.from(await res.arrayBuffer());
      if (arr.byteLength > MAX_DOWNLOAD_BYTES) {
        throw new FetchArticleError(
          'ERR_DOWNLOAD_TOO_LARGE',
          `Article download exceeded 5 MiB (${MAX_DOWNLOAD_BYTES} bytes) cap.`,
        );
      }
      chunks.push(arr);
    }

    return {
      status: res.status,
      ok: res.ok,
      contentType,
      finalUrl: parsed.href,
      text: Buffer.concat(chunks).toString('utf8'),
    };
  }
  throw new FetchArticleError('ERR_TOO_MANY_REDIRECTS', 'Redirect loop terminated unexpectedly.');
}

// ---------- HTML Metadata, Clean Text, AIHOT Outbound Link & Image Extraction ----------

function decodeEntities(raw) {
  if (!raw) return '';
  return raw.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, ent) => {
    switch (ent.toLowerCase()) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      case 'nbsp':
        return ' ';
      case 'mdash':
        return '—';
      case 'ndash':
        return '–';
      case 'hellip':
        return '…';
      case 'middot':
        return '·';
      case 'lsquo':
        return '‘';
      case 'rsquo':
        return '’';
      case 'ldquo':
        return '“';
      case 'rdquo':
        return '”';
      default:
        break;
    }
    if (ent.startsWith('#')) {
      const code =
        ent[1] === 'x' || ent[1] === 'X'
          ? Number.parseInt(ent.slice(2), 16)
          : Number.parseInt(ent.slice(1), 10);
      if (Number.isInteger(code) && code > 0 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return '';
        }
      }
    }
    return full;
  });
}

function parseTagAttrs(attrStr) {
  const attrs = {};
  const re = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let m;
  while ((m = re.exec(attrStr)) !== null) {
    const key = m[1].toLowerCase();
    const val = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
    attrs[key] = val;
  }
  return attrs;
}

function normalizeIsoDate(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

function extractMetaMap(html) {
  const meta = {};
  const re = /<meta\b([^>]*)>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = parseTagAttrs(m[1]);
    const key = (attrs.property ?? attrs.name ?? '').toLowerCase().trim();
    const content = (attrs.content ?? '').trim();
    if (key && content && !meta[key]) {
      meta[key] = content;
    }
  }
  return meta;
}

function extractPublishedAt(html, meta) {
  for (const key of [
    'article:published_time',
    'og:article:published_time',
    'pubdate',
    'publishdate',
    'date',
    'dc.date.issued',
  ]) {
    const iso = normalizeIsoDate(meta[key]);
    if (iso) return iso;
  }
  const jsonLdMatch = /"datePublished"\s*:\s*"([^"]+)"/i.exec(html);
  if (jsonLdMatch) {
    const iso = normalizeIsoDate(jsonLdMatch[1]);
    if (iso) return iso;
  }
  const timeMatch = /<time\b[^>]*\bdatetime\s*=\s*["']([^"']+)["']/i.exec(html);
  if (timeMatch) {
    const iso = normalizeIsoDate(timeMatch[1]);
    if (iso) return iso;
  }
  return null;
}

function stripNoisyBlocks(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(
      /<(script|style|noscript|svg|nav|footer|header|aside|form|button|iframe|template)\b[^>]*>[\s\S]*?<\/\1>/gi,
      ' ',
    );
}

function htmlFragmentToText(fragment) {
  if (!fragment) return '';
  let s = fragment;
  // Convert headings cleanly
  s = s.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, _lvl, inner) => `\n\n## ${inner}\n`);
  // Convert list items
  s = s.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_, inner) => `\n- ${inner}`);
  // Convert tables row by row preserving numbers
  s = s.replace(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi, (_, rowInner) => {
    const cells = [];
    const cellRe = /<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi;
    let cm;
    while ((cm = cellRe.exec(rowInner)) !== null) {
      const cellText = decodeEntities(cm[1].replace(/<[^>]+>/g, ''))
        .replace(/\s+/g, ' ')
        .trim();
      cells.push(cellText);
    }
    return cells.length > 0 ? `\n| ${cells.join(' | ')} |` : '\n';
  });
  // Preserve block boundaries
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(
    /<\/?(?:p|div|section|article|main|blockquote|figcaption|figure|table|thead|tbody|ul|ol|pre|hr)\b[^>]*>/gi,
    '\n',
  );
  // Strip remaining inline tags without inserting stray spaces
  s = s.replace(/<[^>]+>/g, '');
  s = decodeEntities(s);
  const lines = s.split(/\r?\n/).map((line) => line.replace(/[ \t\f\v]+/g, ' ').trim());
  const compact = [];
  let emptyRun = 0;
  for (const line of lines) {
    if (!line) {
      emptyRun += 1;
      if (emptyRun <= 1 && compact.length > 0) compact.push('');
    } else {
      emptyRun = 0;
      compact.push(line);
    }
  }
  return compact.join('\n').trim();
}

function extractLargestTagInner(html, tagName) {
  const re = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'gi');
  let best = '';
  let m;
  while ((m = re.exec(html)) !== null) {
    if (m[1].length > best.length) best = m[1];
  }
  return best;
}

function normalizeCandidateImageUrl(rawUrl, baseUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  let candidate = rawUrl.trim();
  if (!candidate || JUNK_IMAGE_RE.test(candidate)) return null;
  try {
    const resolved = new URL(candidate, baseUrl);
    if (resolved.protocol !== 'https:') return null;
    if (resolved.username || resolved.password) return null;
    // Verify URL passes strict SSRF/sensitive-param rules so fetch-image.mjs will accept it
    validateArticleUrl(resolved.href, { checkSensitiveParams: true });
    if (JUNK_IMAGE_RE.test(resolved.href)) return null;
    return resolved.href;
  } catch {
    return null;
  }
}

function firstUrlFromSrcset(srcset) {
  if (!srcset || typeof srcset !== 'string') return null;
  // Split ONLY on comma followed by whitespace so commas inside Cloudinary/Substack/CDN paths (e.g. w_848,c_limit,f_auto) stay intact.
  const entries = srcset
    .trim()
    .split(/,\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const tokens = part.split(/\s+/);
      const url = tokens[0];
      const desc = tokens[1] ?? '';
      const wMatch = /^(\d+)w$/i.exec(desc);
      const xMatch = /^(\d+(?:\.\d+)?)x$/i.exec(desc);
      const score = wMatch ? Number(wMatch[1]) : xMatch ? Number(xMatch[1]) * 1000 : 0;
      return { url, score };
    })
    .filter((e) => e.url);
  if (entries.length === 0) return null;
  entries.sort((a, b) => b.score - a.score);
  return entries[0].url;
}

function isTinyDimensionAttr(attrs) {
  for (const key of ['width', 'height']) {
    if (attrs[key] !== undefined) {
      const m = /^(\d+(?:\.\d+)?)(?:px)?$/i.exec(attrs[key].trim());
      if (m && Number(m[1]) > 0 && Number(m[1]) < 200) return true;
    }
  }
  return false;
}

export function extractImagesFromHtml(html, baseUrl, maxImages = MAX_IMAGES_PER_ARTICLE) {
  const candidates = new Map(); // url -> { url, alt, caption, role, priority }
  const rolePriority = { figure: 3, og: 2, body: 1 };

  const record = (rawUrl, alt, caption, role) => {
    const url = normalizeCandidateImageUrl(rawUrl, baseUrl);
    if (!url) return;
    const cleanAlt = (alt ?? '').replace(/\s+/g, ' ').trim();
    const cleanCaption = (caption ?? '').replace(/\s+/g, ' ').trim();
    const prio = rolePriority[role] ?? 1;
    const prev = candidates.get(url);
    if (!prev || prio > prev.priority) {
      candidates.set(url, {
        url,
        alt: cleanAlt || prev?.alt || '',
        caption: cleanCaption || prev?.caption || '',
        role,
        priority: prio,
      });
    } else {
      if (!prev.alt && cleanAlt) prev.alt = cleanAlt;
      if (!prev.caption && cleanCaption) prev.caption = cleanCaption;
    }
  };

  // 1) og:image and twitter:image meta tags
  const meta = extractMetaMap(html);
  for (const key of ['og:image', 'og:image:secure_url', 'twitter:image', 'twitter:image:src']) {
    if (meta[key]) {
      record(meta[key], meta['og:image:alt'] ?? meta['twitter:image:alt'] ?? '', '', 'og');
    }
  }

  // Scope content images to <article> or <main> when substantial, else stripped body
  const stripped = stripNoisyBlocks(html);
  const articleChunk = extractLargestTagInner(stripped, 'article');
  const mainChunk = extractLargestTagInner(stripped, 'main');
  const contentHtml =
    articleChunk.length >= 300
      ? articleChunk
      : mainChunk.length >= 300
        ? mainChunk
        : extractLargestTagInner(stripped, 'body') || stripped;

  // 2) <figure> blocks first (preserve nearby <figcaption>)
  const figRe = /<figure\b[^>]*>([\s\S]*?)<\/figure>/gi;
  let fm;
  while ((fm = figRe.exec(contentHtml)) !== null) {
    const figInner = fm[1];
    const capMatch = /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i.exec(figInner);
    const caption = capMatch
      ? decodeEntities(capMatch[1].replace(/<[^>]+>/g, ''))
          .replace(/\s+/g, ' ')
          .trim()
      : '';
    const imgRe = /<img\b([^>]*)>/gi;
    let im;
    while ((im = imgRe.exec(figInner)) !== null) {
      const attrs = parseTagAttrs(im[1]);
      if (isTinyDimensionAttr(attrs)) continue;
      const raw =
        attrs['data-original'] ||
        attrs['data-src'] ||
        attrs['data-lazy-src'] ||
        firstUrlFromSrcset(attrs['data-srcset'] || attrs.srcset) ||
        attrs.src;
      record(raw, attrs.alt ?? attrs.title ?? '', caption, 'figure');
    }
  }

  // 3) Remaining <img> tags in main/article body
  const imgRe = /<img\b([^>]*)>/gi;
  let im;
  while ((im = imgRe.exec(contentHtml)) !== null) {
    const attrs = parseTagAttrs(im[1]);
    if (isTinyDimensionAttr(attrs)) continue;
    const raw =
      attrs['data-original'] ||
      attrs['data-src'] ||
      attrs['data-lazy-src'] ||
      firstUrlFromSrcset(attrs['data-srcset'] || attrs.srcset) ||
      attrs.src;
    record(raw, attrs.alt ?? attrs.title ?? '', '', 'body');
  }

  return [...candidates.values()]
    .sort((a, b) => b.priority - a.priority)
    .slice(0, maxImages)
    .map(({ url, alt, caption, role }) => ({ url, alt, caption, role }));
}

export function extractAihotPrimaryLink(html, aihotUrl) {
  if (!html || typeof html !== 'string') return null;

  const isExternalNonAihot = (raw) => {
    if (!raw || SKIP_PRIMARY_LINK_RE.test(raw)) return null;
    try {
      const resolved = new URL(raw.trim(), aihotUrl);
      if (resolved.protocol !== 'https:') return null;
      const h = resolved.hostname.toLowerCase();
      if (h === 'aihot.news' || h.endsWith('.aihot.news')) return null;
      validateArticleUrl(resolved.href, { checkSensitiveParams: true });
      return resolved.href;
    } catch {
      return null;
    }
  };

  // 1) Explicit anchor matching 阅读原文 / 原文 / Read Original / Source
  const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  const fallbackLinks = [];
  let m;
  while ((m = anchorRe.exec(html)) !== null) {
    const attrs = parseTagAttrs(m[1]);
    const href = attrs.href;
    if (!href) continue;
    const valid = isExternalNonAihot(href);
    if (!valid) continue;
    const label = decodeEntities(m[2].replace(/<[^>]+>/g, ''))
      .replace(/\s+/g, ' ')
      .trim();
    const hint = `${label} ${attrs.title ?? ''} ${attrs['aria-label'] ?? ''}`;
    if (
      /(?:阅读原文|查看原文|原文链接|原文|read original|original article|view source|source)/i.test(
        hint,
      )
    ) {
      return valid;
    }
    fallbackLinks.push(valid);
  }

  // 2) Non-aihot canonical link
  const canonMatch =
    /<link\b[^>]*rel\s*=\s*["']canonical["'][^>]*href\s*=\s*["']([^"']+)["']/i.exec(html);
  if (canonMatch) {
    const valid = isExternalNonAihot(canonMatch[1]);
    if (valid) return valid;
  }

  // 3) Embedded JSON / Next.js hydration fields ("originalUrl", "sourceUrl", "externalUrl", "url")
  for (const key of ['originalUrl', 'sourceUrl', 'externalUrl', 'articleUrl']) {
    const re = new RegExp(`"${key}"\\s*:\\s*"(https?:\\\\/\\\\/[^"]+|https?:\\/\\/[^"]+)"`, 'i');
    const jm = re.exec(html);
    if (jm) {
      const unescaped = jm[1].replace(/\\\//g, '/');
      const valid = isExternalNonAihot(unescaped);
      if (valid) return valid;
    }
  }

  // 4) First non-aihot outbound article link inside <article> or <main>
  const stripped = stripNoisyBlocks(html);
  const scoped =
    extractLargestTagInner(stripped, 'article') || extractLargestTagInner(stripped, 'main');
  if (scoped) {
    const scopedAnchorRe = /<a\b([^>]*)>/gi;
    let sm;
    while ((sm = scopedAnchorRe.exec(scoped)) !== null) {
      const attrs = parseTagAttrs(sm[1]);
      const valid = isExternalNonAihot(attrs.href);
      if (valid) return valid;
    }
  }

  return fallbackLinks[0] ?? null;
}

export function extractArticleFromHtml(html, finalUrl, maxChars = DEFAULT_MAX_CHARS) {
  const meta = extractMetaMap(html);
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const rawTitle =
    meta['og:title'] ||
    meta['twitter:title'] ||
    (titleMatch ? decodeEntities(titleMatch[1].replace(/<[^>]+>/g, '')) : '');
  const title = rawTitle.replace(/\s+/g, ' ').trim();
  const description = (meta.description || meta['og:description'] || '')
    .replace(/\s+/g, ' ')
    .trim();
  const publishedAt = extractPublishedAt(html, meta);

  const stripped = stripNoisyBlocks(html);
  const articleHtml = extractLargestTagInner(stripped, 'article');
  const mainHtml = extractLargestTagInner(stripped, 'main');
  const bodyHtml = extractLargestTagInner(stripped, 'body') || stripped;

  const articleText = articleHtml ? htmlFragmentToText(articleHtml) : '';
  const mainText = mainHtml ? htmlFragmentToText(mainHtml) : '';
  let fullText =
    articleText.length >= 400
      ? articleText
      : mainText.length >= 400
        ? mainText
        : htmlFragmentToText(bodyHtml);

  const rawTextLength = fullText.length;
  const antiBotDetected =
    ANTI_BOT_RE.test(title) || (rawTextLength < 1200 && ANTI_BOT_RE.test(fullText));
  const needsBrowser = antiBotDetected || rawTextLength < 200;

  if (fullText.length > maxChars) {
    fullText = `${fullText.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
  }

  const images = extractImagesFromHtml(html, finalUrl, MAX_IMAGES_PER_ARTICLE);

  return {
    title,
    publishedAt,
    description,
    charCount: fullText.length,
    text: fullText,
    images,
    needsBrowser,
  };
}

function extractArticleFromMarkdown(rawText, finalUrl, maxChars = DEFAULT_MAX_CHARS) {
  const headingMatch = /^#\s+(.+)$/m.exec(rawText);
  const title = headingMatch ? headingMatch[1].trim() : '';
  const images = [];
  const seen = new Set();
  const mdImgRe = /!\[([^\]]*)\]\((https:\/\/[^)\s]+)\)/g;
  let m;
  while ((m = mdImgRe.exec(rawText)) !== null && images.length < MAX_IMAGES_PER_ARTICLE) {
    const valid = normalizeCandidateImageUrl(m[2], finalUrl);
    if (valid && !seen.has(valid)) {
      seen.add(valid);
      images.push({ url: valid, alt: m[1].trim(), caption: '', role: 'body' });
    }
  }
  let text = rawText.trim();
  const needsBrowser = text.length < 200;
  if (text.length > maxChars) {
    text = `${text.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
  }
  return {
    title,
    publishedAt: null,
    description: '',
    charCount: text.length,
    text,
    images,
    needsBrowser,
  };
}

function isAihotItemUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const h = u.hostname.toLowerCase();
    return (h === 'aihot.news' || h === 'www.aihot.news') && u.pathname.startsWith('/items/');
  } catch {
    return false;
  }
}

function slugifyUrlForFile(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const raw = `${u.hostname}-${u.pathname}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    return raw.replace(/^-+|-+$/g, '').slice(0, 48) || 'article';
  } catch {
    return 'article';
  }
}

async function runWithConcurrency(items, concurrency, fn) {
  const results = new Array(items.length);
  let nextIdx = 0;
  const workerCount = Math.min(concurrency, items.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (true) {
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= items.length) break;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

async function fetchSingleArticleInternal(url, index, ctx) {
  const { maxChars, timeoutMs, lookup, fetchImpl, saveDirInfo } = ctx;
  try {
    const page = await downloadPageWithRedirects(url, lookup, fetchImpl, timeoutMs);

    if (!page.ok) {
      const needsBrowser =
        [401, 403, 429, 503].includes(page.status) || ANTI_BOT_RE.test(page.text);
      return {
        url,
        finalUrl: page.finalUrl,
        ok: false,
        title: '',
        publishedAt: null,
        description: '',
        charCount: 0,
        text: '',
        images: [],
        needsBrowser,
        error: { code: 'ERR_HTTP_STATUS', reason: `Upstream returned HTTP ${page.status}.` },
      };
    }

    const isPlainOrMd =
      page.contentType.includes('text/markdown') || page.contentType.includes('text/plain');
    let parsed = isPlainOrMd
      ? extractArticleFromMarkdown(page.text, page.finalUrl, maxChars)
      : extractArticleFromHtml(page.text, page.finalUrl, maxChars);

    let finalUrl = page.finalUrl;
    let resolvedFrom;
    let primaryFallback;
    let primaryUrl;
    let primaryError;

    // Smart AIHOT primary-link resolution
    if (!isPlainOrMd && isAihotItemUrl(page.finalUrl)) {
      const outbound = extractAihotPrimaryLink(page.text, page.finalUrl);
      if (outbound) {
        primaryUrl = outbound;
        try {
          const primaryPage = await downloadPageWithRedirects(
            outbound,
            lookup,
            fetchImpl,
            timeoutMs,
          );
          if (primaryPage.ok) {
            const pIsPlain =
              primaryPage.contentType.includes('text/markdown') ||
              primaryPage.contentType.includes('text/plain');
            const pParsed = pIsPlain
              ? extractArticleFromMarkdown(primaryPage.text, primaryPage.finalUrl, maxChars)
              : extractArticleFromHtml(primaryPage.text, primaryPage.finalUrl, maxChars);
            if (!pParsed.needsBrowser && pParsed.charCount >= 200) {
              resolvedFrom = url;
              finalUrl = primaryPage.finalUrl;
              // Preserve AIHOT description/images if primary lacked them
              parsed = {
                ...pParsed,
                title: pParsed.title || parsed.title,
                publishedAt: pParsed.publishedAt || parsed.publishedAt,
                description: pParsed.description || parsed.description,
                images: pParsed.images.length > 0 ? pParsed.images : parsed.images,
              };
            } else {
              primaryFallback = true;
              primaryError = {
                code: 'ERR_NEEDS_BROWSER',
                reason:
                  'Primary target returned thin JS shell or anti-bot page; fell back to AIHOT.',
              };
            }
          } else {
            primaryFallback = true;
            primaryError = {
              code: 'ERR_HTTP_STATUS',
              reason: `Primary target returned HTTP ${primaryPage.status}; fell back to AIHOT.`,
            };
          }
        } catch (pErr) {
          primaryFallback = true;
          primaryError = {
            code: pErr instanceof FetchArticleError ? pErr.code : 'ERR_FETCH_FAILED',
            reason: pErr?.message ?? String(pErr),
          };
        }
      }
    }

    let textPath;
    if (saveDirInfo && parsed.text) {
      const fileName = `${index + 1}-${slugifyUrlForFile(finalUrl)}.txt`;
      const fullOut = path.join(saveDirInfo.outPath, fileName);
      await atomicWriteBytes(fullOut, Buffer.from(`${parsed.text}\n`, 'utf8'));
      textPath = `${saveDirInfo.relPath}/${fileName}`;
    }

    return {
      url,
      finalUrl,
      ...(resolvedFrom ? { resolvedFrom } : {}),
      ...(primaryFallback ? { primaryFallback: true, primaryUrl, primaryError } : {}),
      ok: true,
      title: parsed.title,
      publishedAt: parsed.publishedAt,
      description: parsed.description,
      charCount: parsed.charCount,
      ...(textPath ? { textPath } : {}),
      text: parsed.text,
      images: parsed.images,
      needsBrowser: parsed.needsBrowser,
    };
  } catch (err) {
    const code = err instanceof FetchArticleError ? err.code : 'ERR_FETCH_FAILED';
    const reason = err?.message ?? String(err);
    return {
      url,
      finalUrl: url,
      ok: false,
      title: '',
      publishedAt: null,
      description: '',
      charCount: 0,
      text: '',
      images: [],
      needsBrowser: code === 'ERR_TIMEOUT',
      error: { code, reason },
    };
  }
}

export async function fetchArticlesBatch(options) {
  const {
    urls,
    dir = process.cwd(),
    issueId = null,
    saveDir = null,
    out = null,
    maxChars = DEFAULT_MAX_CHARS,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    concurrency = DEFAULT_CONCURRENCY,
    lookup = dnsLookup,
    fetchImpl = globalThis.fetch,
  } = options;

  if (!Array.isArray(urls) || urls.length === 0 || urls.length > MAX_BATCH_URLS) {
    throw new FetchArticleError(
      'ERR_INVALID_ARGS',
      `Expected 1..${MAX_BATCH_URLS} URLs via --url.`,
    );
  }
  if (!Number.isInteger(maxChars) || maxChars < 200 || maxChars > 20_000) {
    throw new FetchArticleError(
      'ERR_INVALID_ARGS',
      '--max-chars must be an integer in 200..20000.',
    );
  }

  const goalDir = path.resolve(dir);

  // 1. T2 lock check ONCE up front before any network/DNS call
  await assertExternalAllowedForIssue(goalDir, issueId);

  // 2. Validate optional output paths up front
  const saveDirInfo = saveDir ? await validateSafeRelPath(goalDir, saveDir, false) : null;
  const outFileInfo = out ? await validateSafeRelPath(goalDir, out, true) : null;

  // 3. Fetch concurrently with bounded concurrency
  const articles = await runWithConcurrency(urls, concurrency, (u, idx) =>
    fetchSingleArticleInternal(u, idx, {
      maxChars,
      timeoutMs,
      lookup,
      fetchImpl,
      saveDirInfo,
    }),
  );

  const succeeded = articles.filter((a) => a.ok).length;
  const failed = articles.length - succeeded;

  const fullResult = {
    ok: succeeded > 0,
    requested: urls.length,
    succeeded,
    failed,
    articles,
  };

  if (outFileInfo) {
    await atomicWriteBytes(
      outFileInfo.outPath,
      Buffer.from(`${JSON.stringify(fullResult, null, 2)}\n`, 'utf8'),
    );
    return {
      ok: fullResult.ok,
      out: outFileInfo.relPath,
      requested: fullResult.requested,
      succeeded: fullResult.succeeded,
      failed: fullResult.failed,
      articles: articles.map((a) => ({
        url: a.url,
        finalUrl: a.finalUrl,
        ...(a.resolvedFrom ? { resolvedFrom: a.resolvedFrom } : {}),
        ok: a.ok,
        title: a.title,
        charCount: a.charCount,
        imageCount: a.images.length,
        needsBrowser: a.needsBrowser,
        ...(a.textPath ? { textPath: a.textPath } : {}),
        ...(a.error ? { error: a.error } : {}),
      })),
    };
  }

  return fullResult;
}

export async function fetchArticle(options) {
  const { url, ...rest } = options;
  const res = await fetchArticlesBatch({ ...rest, urls: [url] });
  const entry = res.articles[0];
  if (!entry.ok && entry.error) {
    throw new FetchArticleError(entry.error.code, entry.error.reason);
  }
  return entry;
}

function parseCliArgs(argv) {
  const flags = { urls: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      throw new FetchArticleError('ERR_INVALID_ARGS', `Unexpected positional argument "${arg}".`);
    }
    const key = arg.slice(2);
    const val = argv[i + 1];
    if (val === undefined) {
      throw new FetchArticleError('ERR_INVALID_ARGS', `Missing value for flag "--${key}".`);
    }
    if (key === 'url') {
      flags.urls.push(val);
    } else {
      flags[key] = val;
    }
    i += 1;
  }
  return flags;
}

function parseIntFlag(raw, fallback, name) {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) {
    throw new FetchArticleError('ERR_INVALID_ARGS', `Flag "--${name}" must be a positive integer.`);
  }
  return Number.parseInt(raw, 10);
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(HELP_TEXT);
    return;
  }
  try {
    const flags = parseCliArgs(argv);
    if (flags.urls.length === 0) {
      throw new FetchArticleError(
        'ERR_INVALID_ARGS',
        'Required flag: --url <https://...> (repeatable, 1..12 URLs; run --help for usage)',
      );
    }
    const result = await fetchArticlesBatch({
      urls: flags.urls,
      dir: flags.dir ?? process.cwd(),
      issueId: flags['issue-id'] ?? null,
      saveDir: flags['save-dir'] ?? null,
      out: flags.out ?? null,
      maxChars: parseIntFlag(flags['max-chars'], DEFAULT_MAX_CHARS, 'max-chars'),
    });
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (!result.ok) process.exitCode = 1;
  } catch (err) {
    if (err instanceof FetchArticleError) {
      process.stdout.write(
        `${JSON.stringify({ ok: false, code: err.code, reason: err.reason })}\n`,
      );
      process.exitCode = 1;
      return;
    }
    process.stdout.write(
      `${JSON.stringify({
        ok: false,
        code: 'ERR_INTERNAL',
        reason: err?.message ?? String(err),
      })}\n`,
    );
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}

#!/usr/bin/env node
import { execFile as execFileCb } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import {
  access,
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  unlink,
  writeFile,
} from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFile = promisify(execFileCb);

const MAX_DOWNLOAD_BYTES = 8 * 1024 * 1024; // 8 MiB
const DEFAULT_TIMEOUT_MS = 12_000;
const MAX_REDIRECT_HOPS = 3;
const MAX_BATCH_IMAGES = 20;
const DEFAULT_BATCH_CONCURRENCY = 4;
const DEFAULT_MAX_WIDTH = 960;
const DEFAULT_MAX_BYTES = 110_000;
const DEFAULT_MIN_WIDTH = 320;
const DEFAULT_MIN_HEIGHT = 180;
const DEFAULT_SIPS_PATH = '/usr/bin/sips';

const EXT_TO_MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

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

export class FetchImageError extends Error {
  constructor(code, reason) {
    super(reason);
    this.code = code;
    this.reason = reason;
  }
}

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
  if (a === 10) return true; // 10.0.0.0/8 corporate VPN / TUN virtual pool
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 Clash/Surge TUN Fake-IP
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 Tailscale/TUN CGNAT Fake-IP
  return false;
}

function isPrivateIpv4(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return true;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = nums;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 192 && b === 0 && nums[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && nums[2] === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a >= 224) return true; // 224.0.0.0/4 multicast & 240.0.0.0/4 reserved
  return false;
}

function parseIpv6Groups(rawIp) {
  const ip = rawIp.split('%')[0].toLowerCase();
  // Handle embedded dotted-quad IPv4 suffix (e.g. ::ffff:127.0.0.1)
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
    // :: unspecified & ::1 loopback
    if (allZeroPrefix6 && g[5] === 0 && g[6] === 0 && (g[7] === 0 || g[7] === 1)) return true;
    // ::ffff:0:0/96 IPv4-mapped IPv6 (always reject to block mapped SSRF)
    if (allZeroPrefix6 && g[5] === 0xffff) return true;
    // ::/96 deprecated IPv4-compatible
    if (allZeroPrefix6 && g[5] === 0) return true;
    // fc00::/7 ULA
    if ((g[0] & 0xfe00) === 0xfc00) return true;
    // fe80::/10 link-local
    if ((g[0] & 0xffc0) === 0xfe80) return true;
    // fec0::/10 deprecated site-local
    if ((g[0] & 0xffc0) === 0xfec0) return true;
    // ff00::/8 multicast
    if ((g[0] & 0xff00) === 0xff00) return true;
    // 2001:db8::/32 documentation
    if (g[0] === 0x2001 && g[1] === 0x0db8) return true;
    return false;
  }
  return true;
}

export function validateImageUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new FetchImageError('ERR_UNSAFE_URL', 'Image URL must be a non-empty string.');
  }
  let url;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new FetchImageError('ERR_UNSAFE_URL', `Malformed URL "${rawUrl}".`);
  }
  if (url.protocol !== 'https:') {
    throw new FetchImageError(
      'ERR_UNSAFE_URL',
      `Only https:// URLs are allowed; got "${url.protocol}".`,
    );
  }
  if (url.username || url.password) {
    throw new FetchImageError('ERR_UNSAFE_URL', 'URLs with embedded credentials are forbidden.');
  }
  const host = url.hostname.toLowerCase();
  if (!host) {
    throw new FetchImageError('ERR_UNSAFE_URL', 'URL must include a hostname.');
  }
  const bareHost = host.replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (net.isIP(bareHost)) {
    if (isPrivateIp(bareHost)) {
      throw new FetchImageError('ERR_SSRF_BLOCKED', `Blocked private IP literal "${bareHost}".`);
    }
  } else if (isBlockedLocalHostname(bareHost)) {
    throw new FetchImageError('ERR_SSRF_BLOCKED', `Blocked local/internal host "${host}".`);
  }
  for (const rawKey of url.searchParams.keys()) {
    const lower = rawKey.toLowerCase();
    if (
      SENSITIVE_QUERY_KEYS.has(lower) ||
      lower.endsWith('_token') ||
      lower.endsWith('_sig') ||
      lower.endsWith('_signature') ||
      lower.endsWith('_secret')
    ) {
      throw new FetchImageError(
        'ERR_UNSAFE_URL',
        `Image URL contains forbidden credential/signature query parameter "${rawKey}".`,
      );
    }
  }
  return url;
}

export function sniffImageMime(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return null;
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 6 &&
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return 'image/gif';
  }
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

export function parseImageDimensions(buf, mime = sniffImageMime(buf)) {
  if (!Buffer.isBuffer(buf) || !mime) return null;
  if (mime === 'image/png') {
    if (buf.length < 24 || buf.toString('ascii', 12, 16) !== 'IHDR') return null;
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (mime === 'image/gif') {
    if (buf.length < 10) return null;
    const width = buf.readUInt16LE(6);
    const height = buf.readUInt16LE(8);
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (mime === 'image/jpeg') {
    let pos = 2;
    while (pos + 1 < buf.length) {
      if (buf[pos] !== 0xff) return null;
      while (pos < buf.length && buf[pos] === 0xff) pos += 1;
      if (pos >= buf.length) return null;
      const marker = buf[pos];
      pos += 1;
      if (marker === 0xd9 || marker === 0xda) break; // EOI / SOS
      if ((marker >= 0xd0 && marker <= 0xd8) || marker === 0x01) continue;
      if (pos + 2 > buf.length) return null;
      const segLen = buf.readUInt16BE(pos);
      if (segLen < 2 || pos + segLen > buf.length) return null;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof) {
        if (segLen < 7) return null;
        const height = buf.readUInt16BE(pos + 3);
        const width = buf.readUInt16BE(pos + 5);
        return width > 0 && height > 0 ? { width, height } : null;
      }
      pos += segLen;
    }
    return null;
  }
  if (mime === 'image/webp') {
    if (buf.length < 30) return null;
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8 ') {
      if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
      const width = buf.readUInt16LE(26) & 0x3fff;
      const height = buf.readUInt16LE(28) & 0x3fff;
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (chunk === 'VP8L') {
      if (buf[20] !== 0x2f) return null;
      const bits = buf.readUInt32LE(21);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (chunk === 'VP8X') {
      const width = (buf[24] | (buf[25] << 8) | (buf[26] << 16)) + 1;
      const height = (buf[27] | (buf[28] << 8) | (buf[29] << 16)) + 1;
      return width > 0 && height > 0 ? { width, height } : null;
    }
    return null;
  }
  return null;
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
      throw new FetchImageError(
        'CORRUPT_LEDGER',
        `Malformed JSON at note/editions.jsonl line ${i + 1}.`,
      );
    }
    if (ev?.type === 'internalStart' && ev?.issueId === targetIssueId) {
      throw new FetchImageError(
        'ERR_EXTERNAL_LOCKED_AFTER_T2',
        `External image fetch is blocked for issue "${targetIssueId}" after internalStart.`,
      );
    }
  }
}

async function validateAndPrepareOutputPath(goalDir, outRel) {
  if (
    typeof outRel !== 'string' ||
    !outRel.trim() ||
    outRel.trim() !== outRel ||
    path.isAbsolute(outRel) ||
    /[\\\u0000-\u001f\u007f]/.test(outRel)
  ) {
    throw new FetchImageError(
      'ERR_INVALID_OUTPUT_PATH',
      `Output path "${outRel}" must be a clean relative path inside --dir.`,
    );
  }
  const segments = outRel.split('/');
  if (segments.some((s) => !s || s === '.' || s === '..')) {
    throw new FetchImageError(
      'ERR_INVALID_OUTPUT_PATH',
      `Output path "${outRel}" must not contain "..", ".", or empty segments.`,
    );
  }
  const ext = path.extname(outRel).toLowerCase();
  const targetMime = EXT_TO_MIME[ext];
  if (!targetMime) {
    throw new FetchImageError(
      'ERR_INVALID_OUTPUT_PATH',
      `Unsupported output extension "${ext}"; allowed: .jpg, .jpeg, .png, .webp, .gif.`,
    );
  }
  let canonicalDir;
  try {
    canonicalDir = await realpath(goalDir);
  } catch {
    throw new FetchImageError('ERR_INVALID_OUTPUT_PATH', `Goal directory "${goalDir}" not found.`);
  }
  let cur = canonicalDir;
  for (let i = 0; i < segments.length; i += 1) {
    cur = path.join(cur, segments[i]);
    try {
      const st = await lstat(cur);
      if (st.isSymbolicLink()) {
        throw new FetchImageError(
          'ERR_INVALID_OUTPUT_PATH',
          `Symlink encountered along output path "${outRel}".`,
        );
      }
      if (i < segments.length - 1 && !st.isDirectory()) {
        throw new FetchImageError(
          'ERR_INVALID_OUTPUT_PATH',
          `Parent segment "${segments[i]}" is not a directory.`,
        );
      }
      if (i === segments.length - 1 && !st.isFile()) {
        throw new FetchImageError(
          'ERR_INVALID_OUTPUT_PATH',
          `Output target "${outRel}" exists and is not a regular file.`,
        );
      }
    } catch (err) {
      if (err instanceof FetchImageError) throw err;
      if (err?.code === 'ENOENT') break;
      throw err;
    }
  }
  const outPath = path.resolve(canonicalDir, ...segments);
  if (!outPath.startsWith(canonicalDir + path.sep)) {
    throw new FetchImageError(
      'ERR_INVALID_OUTPUT_PATH',
      `Output path "${outRel}" escapes goal directory.`,
    );
  }
  return { outPath, relPath: segments.join('/'), targetMime };
}

async function assertHostResolvesPublic(parsedUrl, lookupImpl) {
  const bare = parsedUrl.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '');
  if (net.isIP(bare)) {
    if (isPrivateIp(bare)) {
      throw new FetchImageError('ERR_SSRF_BLOCKED', `Blocked private IP "${bare}".`);
    }
    return;
  }
  if (isBlockedLocalHostname(bare)) {
    throw new FetchImageError('ERR_SSRF_BLOCKED', `Blocked local/internal host "${bare}".`);
  }
  const allowVpnTunFakeIp = parsedUrl.protocol === 'https:';
  let records;
  try {
    records = await lookupImpl(bare, { all: true });
  } catch (err) {
    throw new FetchImageError(
      'ERR_DNS_FAILED',
      `DNS lookup failed for "${bare}": ${err?.message ?? String(err)}`,
    );
  }
  if (!Array.isArray(records) || records.length === 0) {
    throw new FetchImageError('ERR_DNS_FAILED', `DNS lookup returned no addresses for "${bare}".`);
  }
  for (const rec of records) {
    const addr = typeof rec === 'string' ? rec : rec?.address;
    if (!addr) {
      throw new FetchImageError(
        'ERR_SSRF_BLOCKED',
        `Host "${bare}" resolved to private or blocked IP "${String(addr)}".`,
      );
    }
    if (isPrivateIp(addr)) {
      if (allowVpnTunFakeIp && isVpnTunFakeIpv4(addr)) {
        continue;
      }
      throw new FetchImageError(
        'ERR_SSRF_BLOCKED',
        `Host "${bare}" resolved to private or blocked IP "${String(addr)}".`,
      );
    }
  }
}

async function downloadWithManualRedirects(initialUrl, lookupImpl, fetchImpl, timeoutMs) {
  const signal = AbortSignal.timeout(timeoutMs);
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
    const parsed = validateImageUrl(currentUrl);
    await assertHostResolvesPublic(parsed, lookupImpl);

    let res;
    try {
      res = await fetchImpl(parsed.href, {
        method: 'GET',
        redirect: 'manual',
        signal,
        headers: {
          accept: 'image/jpeg,image/png,image/webp,image/gif,*/*;q=0.8',
        },
      });
    } catch (err) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        throw new FetchImageError('ERR_TIMEOUT', `Image fetch timed out after ${timeoutMs}ms.`);
      }
      throw new FetchImageError(
        'ERR_FETCH_FAILED',
        `Failed to fetch image: ${err?.message ?? String(err)}`,
      );
    }

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers?.get?.('location');
      if (!loc) {
        throw new FetchImageError(
          'ERR_FETCH_FAILED',
          `Redirect status ${res.status} missing Location header.`,
        );
      }
      if (hop >= MAX_REDIRECT_HOPS) {
        throw new FetchImageError(
          'ERR_TOO_MANY_REDIRECTS',
          `Exceeded maximum redirect hops (${MAX_REDIRECT_HOPS}).`,
        );
      }
      try {
        currentUrl = new URL(loc, parsed.href).href;
      } catch {
        throw new FetchImageError('ERR_UNSAFE_URL', `Invalid redirect Location "${loc}".`);
      }
      continue;
    }

    if (!res.ok) {
      throw new FetchImageError(
        'ERR_HTTP_STATUS',
        `Upstream returned HTTP ${res.status} for image URL.`,
      );
    }

    const contentLengthHeader = res.headers?.get?.('content-length');
    if (contentLengthHeader) {
      const declared = Number(contentLengthHeader);
      if (Number.isFinite(declared) && declared > MAX_DOWNLOAD_BYTES) {
        throw new FetchImageError(
          'ERR_DOWNLOAD_TOO_LARGE',
          `Declared Content-Length (${declared} bytes) exceeds 8 MiB download cap.`,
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
            throw new FetchImageError(
              'ERR_DOWNLOAD_TOO_LARGE',
              `Image download exceeded 8 MiB (${MAX_DOWNLOAD_BYTES} bytes) cap.`,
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
        throw new FetchImageError(
          'ERR_DOWNLOAD_TOO_LARGE',
          `Image download exceeded 8 MiB (${MAX_DOWNLOAD_BYTES} bytes) cap.`,
        );
      }
      chunks.push(arr);
    }
    return Buffer.concat(chunks);
  }
  throw new FetchImageError('ERR_TOO_MANY_REDIRECTS', 'Redirect loop terminated unexpectedly.');
}

async function hasExecutable(filePath) {
  if (!filePath) return false;
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function querySipsDimensions(sipsPath, filePath) {
  try {
    const { stdout } = await execFile(sipsPath, [
      '-g',
      'pixelWidth',
      '-g',
      'pixelHeight',
      filePath,
    ]);
    const wMatch = /pixelWidth:\s*(\d+)/.exec(stdout);
    const hMatch = /pixelHeight:\s*(\d+)/.exec(stdout);
    if (!wMatch || !hMatch) return null;
    const width = Number(wMatch[1]);
    const height = Number(hMatch[1]);
    return width > 0 && height > 0 ? { width, height } : null;
  } catch {
    return null;
  }
}

async function atomicWriteFileBytes(outPath, buf) {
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

async function compressWithSips({
  sipsPath,
  rawBuf,
  rawMime,
  dims,
  outDir,
  targetMime,
  maxWidth,
  maxBytes,
}) {
  const sipsFormatByMime = {
    'image/jpeg': 'jpeg',
    'image/png': 'png',
    'image/gif': 'gif',
  };
  const targetFormat = sipsFormatByMime[targetMime];
  if (!targetFormat) return null;

  const srcExt =
    rawMime === 'image/png'
      ? '.png'
      : rawMime === 'image/jpeg'
        ? '.jpg'
        : rawMime === 'image/gif'
          ? '.gif'
          : '.webp';
  const token = `${process.pid}.${randomBytes(6).toString('hex')}`;
  const srcTmp = path.join(outDir, `.fetch-src.${token}${srcExt}`);
  const candTmp = path.join(
    outDir,
    `.fetch-cand.${token}.${targetFormat === 'jpeg' ? 'jpg' : targetFormat}`,
  );

  await mkdir(outDir, { recursive: true });
  await writeFile(srcTmp, rawBuf, { mode: 0o600 });

  const trySips = async (targetW, quality) => {
    const args = ['-s', 'format', targetFormat];
    if (quality !== undefined && targetFormat === 'jpeg') {
      args.push('-s', 'formatOptions', String(quality));
    }
    if (targetW < dims.width) {
      args.push('--resampleWidth', String(targetW));
    }
    args.push(srcTmp, '--out', candTmp);
    await execFile(sipsPath, args);
    const buf = await readFile(candTmp);
    const outMime = sniffImageMime(buf);
    if (outMime !== targetMime) return null;
    const outDims =
      parseImageDimensions(buf, outMime) ?? (await querySipsDimensions(sipsPath, candTmp));
    if (!outDims) return null;
    return { buf, dims: outDims };
  };

  try {
    const baseW = Math.min(dims.width, maxWidth);
    if (targetFormat === 'jpeg') {
      for (const q of [82, 72, 62, 52]) {
        const res = await trySips(baseW, q);
        if (res && res.buf.byteLength <= maxBytes) return res;
      }
      const fallbackW = Math.min(720, baseW);
      for (const q of [65, 55]) {
        const res = await trySips(fallbackW, q);
        if (res && res.buf.byteLength <= maxBytes) return res;
      }
      return null;
    }

    // PNG / GIF: resize to maxWidth (and fallback to min(720, baseW) if needed)
    const first = await trySips(baseW);
    if (first && first.buf.byteLength <= maxBytes) return first;
    if (baseW > 720) {
      const second = await trySips(720);
      if (second && second.buf.byteLength <= maxBytes) return second;
    }
    return null;
  } catch {
    return null;
  } finally {
    await unlink(srcTmp).catch(() => {});
    await unlink(candTmp).catch(() => {});
  }
}

export function resolveBatchAutoBudget(count) {
  if (count <= 5) return { maxBytes: 110_000, maxWidth: 1080 };
  if (count <= 12) return { maxBytes: 50_000, maxWidth: 840 };
  return { maxBytes: 35_000, maxWidth: 760 };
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

export async function fetchImageBatch(options) {
  const {
    items,
    dir = process.cwd(),
    issueId = null,
    maxWidth: defaultMaxWidth = null,
    maxBytes: defaultMaxBytes = null,
    minWidth = DEFAULT_MIN_WIDTH,
    minHeight = DEFAULT_MIN_HEIGHT,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    concurrency = DEFAULT_BATCH_CONCURRENCY,
    lookup = dnsLookup,
    fetchImpl = globalThis.fetch,
    sipsPath = DEFAULT_SIPS_PATH,
  } = options;

  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_BATCH_IMAGES) {
    throw new FetchImageError(
      'ERR_INVALID_ARGS',
      `Batch mode expects a JSON array of 1..${MAX_BATCH_IMAGES} { url, out } items.`,
    );
  }
  const goalDir = path.resolve(dir);

  // 1. Check T2 lock ONCE up front before any network/DNS calls
  await assertExternalAllowedForIssue(goalDir, issueId);

  const autoBudget = resolveBatchAutoBudget(items.length);
  const effectiveDefaultWidth = defaultMaxWidth ?? autoBudget.maxWidth;
  const effectiveDefaultBytes = defaultMaxBytes ?? autoBudget.maxBytes;

  const results = await runWithConcurrency(items, concurrency, async (item) => {
    if (!item || typeof item !== 'object' || !item.url || !item.out) {
      return {
        url: item?.url ?? '',
        out: item?.out ?? '',
        ok: false,
        code: 'ERR_INVALID_ARGS',
        reason: 'Each batch item must include non-empty "url" and "out" fields.',
      };
    }
    try {
      const res = await fetchImage({
        url: item.url,
        out: item.out,
        dir: goalDir,
        issueId: issueId ?? 'batch-auto',
        skipT2Check: true,
        maxWidth: item.maxWidth ?? effectiveDefaultWidth,
        maxBytes: item.maxBytes ?? effectiveDefaultBytes,
        minWidth: item.minWidth ?? minWidth,
        minHeight: item.minHeight ?? minHeight,
        timeoutMs,
        lookup,
        fetchImpl,
        sipsPath,
      });
      return { url: item.url, ...res };
    } catch (err) {
      const code = err instanceof FetchImageError ? err.code : 'ERR_INTERNAL';
      return {
        url: item.url,
        out: item.out,
        ok: false,
        code,
        reason: err?.message ?? String(err),
      };
    }
  });

  const succeeded = results.filter((r) => r.ok).length;
  const failed = results.length - succeeded;
  return {
    ok: succeeded > 0,
    mode: 'batch',
    requested: items.length,
    succeeded,
    failed,
    autoBudget: { maxBytes: effectiveDefaultBytes, maxWidth: effectiveDefaultWidth },
    results,
  };
}

export async function fetchImage(options) {
  const {
    url,
    out,
    dir = process.cwd(),
    issueId,
    skipT2Check = false,
    maxWidth = DEFAULT_MAX_WIDTH,
    maxBytes = DEFAULT_MAX_BYTES,
    minWidth = DEFAULT_MIN_WIDTH,
    minHeight = DEFAULT_MIN_HEIGHT,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    lookup = dnsLookup,
    fetchImpl = globalThis.fetch,
    sipsPath = DEFAULT_SIPS_PATH,
  } = options;

  if (!skipT2Check && (!issueId || typeof issueId !== 'string' || !issueId.trim())) {
    throw new FetchImageError('ERR_INVALID_ARGS', 'Required flag --issue-id is missing.');
  }
  if (!Number.isInteger(maxWidth) || maxWidth < 320 || maxWidth > 1920) {
    throw new FetchImageError('ERR_INVALID_ARGS', '--max-width must be an integer in 320..1920.');
  }
  if (!Number.isInteger(maxBytes) || maxBytes < 1024 || maxBytes > MAX_DOWNLOAD_BYTES) {
    throw new FetchImageError(
      'ERR_INVALID_ARGS',
      `--max-bytes must be an integer in 1024..${MAX_DOWNLOAD_BYTES}.`,
    );
  }
  if (
    !Number.isInteger(minWidth) ||
    minWidth < 1 ||
    !Number.isInteger(minHeight) ||
    minHeight < 1
  ) {
    throw new FetchImageError('ERR_INVALID_ARGS', '--min-width and --min-height must be >= 1.');
  }

  const goalDir = path.resolve(dir);

  // 1. T2 lock check FIRST before any DNS/HTTP activity
  if (!skipT2Check) {
    await assertExternalAllowedForIssue(goalDir, issueId.trim());
  }

  // 2. Validate output path & URL before downloading
  const { outPath, relPath, targetMime } = await validateAndPrepareOutputPath(goalDir, out);
  validateImageUrl(url);

  // 3. Download with manual redirects & per-hop anti-SSRF DNS checks
  const rawBuf = await downloadWithManualRedirects(url, lookup, fetchImpl, timeoutMs);

  // 4. Sniff raster magic bytes
  const rawMime = sniffImageMime(rawBuf);
  if (!rawMime) {
    throw new FetchImageError(
      'ERR_UNSUPPORTED_IMAGE_FORMAT',
      'Downloaded content is not a valid PNG, JPEG, WebP, or GIF image.',
    );
  }

  const sipsAvailable = await hasExecutable(sipsPath);
  let dims = parseImageDimensions(rawBuf, rawMime);
  if (!dims && sipsAvailable) {
    const probeTmp = path.join(
      path.dirname(outPath),
      `.fetch-probe.${process.pid}.${randomBytes(6).toString('hex')}`,
    );
    try {
      await mkdir(path.dirname(outPath), { recursive: true });
      await writeFile(probeTmp, rawBuf, { mode: 0o600 });
      dims = await querySipsDimensions(sipsPath, probeTmp);
    } finally {
      await unlink(probeTmp).catch(() => {});
    }
  }
  if (!dims) {
    throw new FetchImageError(
      'ERR_UNSUPPORTED_IMAGE_FORMAT',
      'Could not parse raster image pixel dimensions.',
    );
  }

  // 5. Reject small icons/avatars/tracking pixels
  if (dims.width < minWidth || dims.height < minHeight) {
    throw new FetchImageError(
      'ERR_IMAGE_TOO_SMALL',
      `Image dimensions ${dims.width}x${dims.height} are smaller than minimum ${minWidth}x${minHeight}.`,
    );
  }

  // 6. Fast path if already within limits and matching target format
  if (rawBuf.byteLength <= maxBytes && dims.width <= maxWidth && rawMime === targetMime) {
    await atomicWriteFileBytes(outPath, rawBuf);
    return {
      ok: true,
      out: outPath,
      relPath,
      bytes: rawBuf.byteLength,
      width: dims.width,
      height: dims.height,
      mime: targetMime,
      aspectRatio: Number((dims.width / dims.height).toFixed(4)),
      resized: false,
    };
  }

  // 7. Resize / compress via macOS sips when available
  if (sipsAvailable) {
    const compressed = await compressWithSips({
      sipsPath,
      rawBuf,
      rawMime,
      dims,
      outDir: path.dirname(outPath),
      targetMime,
      maxWidth,
      maxBytes,
    });
    if (compressed && compressed.buf.byteLength <= maxBytes) {
      await atomicWriteFileBytes(outPath, compressed.buf);
      return {
        ok: true,
        out: outPath,
        relPath,
        bytes: compressed.buf.byteLength,
        width: compressed.dims.width,
        height: compressed.dims.height,
        mime: targetMime,
        aspectRatio: Number((compressed.dims.width / compressed.dims.height).toFixed(4)),
        resized: true,
      };
    }
  }

  throw new FetchImageError(
    'ERR_IMAGE_TOO_LARGE',
    `Image (${rawBuf.byteLength} bytes, ${dims.width}x${dims.height}, ${rawMime}) could not fit within ${maxBytes} bytes and width <= ${maxWidth}px as ${targetMime}.`,
  );
}

function parseCliArgs(argv) {
  const flags = { pairs: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      throw new FetchImageError('ERR_INVALID_ARGS', `Unexpected positional argument "${arg}".`);
    }
    const key = arg.slice(2);
    if (key === 'pair') {
      const u = argv[i + 1];
      const o = argv[i + 2];
      if (u === undefined || o === undefined) {
        throw new FetchImageError('ERR_INVALID_ARGS', 'Flag "--pair" requires <url> <out>.');
      }
      flags.pairs.push({ url: u, out: o });
      i += 2;
      continue;
    }
    const val = argv[i + 1];
    if (val === undefined) {
      throw new FetchImageError('ERR_INVALID_ARGS', `Missing value for flag "--${key}".`);
    }
    flags[key] = val;
    i += 1;
  }
  return flags;
}

function parseIntFlag(raw, fallback, name) {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) {
    throw new FetchImageError('ERR_INVALID_ARGS', `Flag "--${name}" must be a positive integer.`);
  }
  return Number.parseInt(raw, 10);
}

async function readBatchManifest(batchFlag) {
  let raw;
  if (batchFlag === '-') {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    raw = Buffer.concat(chunks).toString('utf8');
  } else {
    raw = await readFile(path.resolve(batchFlag), 'utf8');
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new FetchImageError('ERR_INVALID_ARGS', `Malformed --batch JSON: ${err.message}`);
  }
  if (!Array.isArray(parsed)) {
    throw new FetchImageError('ERR_INVALID_ARGS', '--batch JSON must be an array of { url, out }.');
  }
  return parsed;
}

const HELP_TEXT = `fetch-image.mjs — Safely fetch, validate, and compress public original-article images (single & concurrent batch, T2-lock & anti-SSRF)

Usage:
  Single: node fetch-image.mjs --url <https://...> --out <rel-path> --issue-id <issueId> [options]
  Batch:  node fetch-image.mjs --batch <manifest.json|-> --issue-id <issueId> [--dir <goalDir>]
          node fetch-image.mjs --pair <url1> <out1> --pair <url2> <out2> --issue-id <issueId> [--dir <goalDir>]

Flags:
  --url <https://...>     Single mode: Public HTTPS image URL (no credentials, tokens, or signed params).
  --out <rel-path>        Single mode: Relative output path inside --dir (.jpg|.jpeg|.png|.webp|.gif).
  --batch <file|->        Batch mode: JSON array [{"url":"...","out":"...","maxBytes?":50000,"maxWidth?":840}] (or "-" for stdin).
  --pair <url> <out>      Batch mode: Repeatable URL + relative output path pair (safe with "=" in URLs).
  --issue-id <issueId>    Issue ID checked against note/editions.jsonl internalStart T2 lock.
  --dir <goalDir>         Goal workspace directory (default: cwd).
  --max-width <320..1920> Max output width in px (single default: 960; batch auto-scales 1080/840/760).
  --max-bytes <bytes>     Max output bytes (single default: 110000; batch auto-scales 110k/50k/35k for 1-5/6-12/13+).
  --min-width / --min-height  Minimum pixel filter to reject icons/avatars (default: 320 / 180).
  --help, -h              Print this help and exit 0.

Batch Example:
  echo '[{"url":"https://example.org/a.png","out":"note/drafts/2026-12-23/img-1.jpg"}]' | node fetch-image.mjs --batch - --issue-id 2026-12-23 --dir .
`;

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(HELP_TEXT);
    return;
  }
  try {
    const flags = parseCliArgs(argv);
    if (flags.batch !== undefined || flags.pairs.length > 0) {
      const items = flags.batch !== undefined ? await readBatchManifest(flags.batch) : flags.pairs;
      const result = await fetchImageBatch({
        items,
        dir: flags.dir ?? process.cwd(),
        issueId: flags['issue-id'] ?? null,
        maxWidth:
          flags['max-width'] !== undefined
            ? parseIntFlag(flags['max-width'], DEFAULT_MAX_WIDTH, 'max-width')
            : null,
        maxBytes:
          flags['max-bytes'] !== undefined
            ? parseIntFlag(flags['max-bytes'], DEFAULT_MAX_BYTES, 'max-bytes')
            : null,
        minWidth: parseIntFlag(flags['min-width'], DEFAULT_MIN_WIDTH, 'min-width'),
        minHeight: parseIntFlag(flags['min-height'], DEFAULT_MIN_HEIGHT, 'min-height'),
      });
      process.stdout.write(`${JSON.stringify(result)}\n`);
      if (!result.ok) process.exitCode = 1;
      return;
    }

    if (!flags.url || !flags.out || !flags['issue-id']) {
      throw new FetchImageError(
        'ERR_INVALID_ARGS',
        'Required flags: --url <https://...> --out <rel-path> --issue-id <issueId>, or --batch <file|-> (run --help for usage)',
      );
    }
    const result = await fetchImage({
      url: flags.url,
      out: flags.out,
      dir: flags.dir ?? process.cwd(),
      issueId: flags['issue-id'],
      maxWidth: parseIntFlag(flags['max-width'], DEFAULT_MAX_WIDTH, 'max-width'),
      maxBytes: parseIntFlag(flags['max-bytes'], DEFAULT_MAX_BYTES, 'max-bytes'),
      minWidth: parseIntFlag(flags['min-width'], DEFAULT_MIN_WIDTH, 'min-width'),
      minHeight: parseIntFlag(flags['min-height'], DEFAULT_MIN_HEIGHT, 'min-height'),
    });
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch (err) {
    if (err instanceof FetchImageError) {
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

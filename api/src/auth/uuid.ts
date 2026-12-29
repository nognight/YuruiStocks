/**
 * UUID v7 (time-ordered) generation.
 *
 * UUID v7 encodes a 48-bit Unix timestamp in milliseconds followed by
 * random bits, which keeps ids unique AND roughly sortable by creation time.
 *
 * Uses the Web Crypto `crypto.getRandomValues` API available both in Node 18+
 * and on Cloudflare Workers.
 */

const HEX = "0123456789abcdef";

function randomBytes(count: number): Uint8Array {
  const bytes = new Uint8Array(count);
  crypto.getRandomValues(bytes);
  return bytes;
}

function bytesToHex(bytes: Uint8Array, start: number, end: number): string {
  let out = "";
  for (let i = start; i < end; i++) {
    const b = bytes[i];
    out += HEX[(b >> 4) & 0xf] + HEX[b & 0xf];
  }
  return out;
}

/**
 * Generates a UUID v7 string in the canonical 8-4-4-4-12 form (RFC 9562).
 *
 * Layout:
 *   bit 0-47   : Unix timestamp (ms)
 *   bit 48-51  : version (7)
 *   bit 52-63  : rand_a (12 bits)
 *   bit 64-65  : variant (10)
 *   bit 66-127 : rand_b (62 bits)
 */
export function uuidv7(): string {
  const ts = Date.now();
  const bytes = randomBytes(16);

  // 48-bit big-endian Unix timestamp in milliseconds
  bytes[0] = Math.floor(ts / 2 ** 40) & 0xff;
  bytes[1] = Math.floor(ts / 2 ** 32) & 0xff;
  bytes[2] = Math.floor(ts / 2 ** 24) & 0xff;
  bytes[3] = Math.floor(ts / 2 ** 16) & 0xff;
  bytes[4] = Math.floor(ts / 2 ** 8) & 0xff;
  bytes[5] = ts & 0xff;

  // Set version to 7 (0111xxxx)
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  // Set RFC 4122/9562 variant (10xxxxxx)
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  return (
    bytesToHex(bytes, 0, 4) +
    "-" +
    bytesToHex(bytes, 4, 6) +
    "-" +
    bytesToHex(bytes, 6, 8) +
    "-" +
    bytesToHex(bytes, 8, 10) +
    "-" +
    bytesToHex(bytes, 10, 16)
  );
}

/** Generates a cryptographically random opaque session token. */
export function randomToken(bytes = 32): string {
  const raw = randomBytes(bytes);
  return Array.from(raw, (b) => b.toString(16).padStart(2, "0")).join("");
}

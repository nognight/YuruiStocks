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

function toHex(value: number, bytes: number): string {
  let out = "";
  for (let i = bytes - 1; i >= 0; i--) {
    out += HEX[(value >> (i * 4)) & 0xf];
  }
  return out;
}

function randomBytes(count: number): Uint8Array {
  const bytes = new Uint8Array(count);
  crypto.getRandomValues(bytes);
  return bytes;
}

/**
 * Generates a UUID v7 string in the canonical 8-4-4-4-12 form.
 *
 * Layout:
 *   bit 0-47   : Unix timestamp (ms)
 *   bit 48-51  : version (7)
 *   bit 52-63  : rand_a
 *   bit 64-69  : variant (10)
 *   bit 70-127 : rand_b
 */
export function uuidv7(): string {
  const ts = Date.now();

  // 48-bit timestamp -> 6 bytes
  const tsBytes = new Uint8Array(6);
  new DataView(tsBytes.buffer).setUint32(0, Math.floor(ts / 2 ** 16));
  new DataView(tsBytes.buffer).setUint16(4, ts & 0xffff);

  // 10 bits rand_a
  const randA = randomBytes(2);
  const randAByte = randA[1];

  // 62 bits rand_b
  const randB = randomBytes(8);

  const hex =
    toHex(tsBytes[0], 2) +
    toHex(tsBytes[1], 2) +
    toHex(tsBytes[2], 2) +
    toHex(tsBytes[3], 2) +
    "-" +
    toHex(tsBytes[4], 2) +
    toHex(tsBytes[5], 2) +
    "-" +
    "7" +
    toHex(randA[0] & 0x0f, 1) +
    "-" +
    "8" +
    toHex(randAByte & 0x3f, 1) +
    "-" +
    toHex(randB[0], 2) +
    toHex(randB[1], 2) +
    toHex(randB[2], 2) +
    toHex(randB[3], 2) +
    toHex(randB[4], 2) +
    toHex(randB[5], 2) +
    toHex(randB[6], 2) +
    toHex(randB[7], 2);

  return hex.toLowerCase();
}

/** Generates a cryptographically random opaque session token. */
export function randomToken(bytes = 32): string {
  const raw = randomBytes(bytes);
  return Array.from(raw, (b) => b.toString(16).padStart(2, "0")).join("");
}

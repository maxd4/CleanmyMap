import { isIP } from "node:net";

const NON_PUBLIC_IPV4_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x00000000, 8], [0x0a000000, 8], [0x64400000, 10], [0x7f000000, 8],
  [0xa9fe0000, 16], [0xac100000, 12], [0xc0000000, 24], [0xc0000200, 24],
  [0xc0586300, 24], [0xc0a80000, 16], [0xc6120000, 15], [0xc6336400, 24],
  [0xcb007100, 24], [0xe0000000, 4], [0xf0000000, 4],
];

function parseIpv4(address: string): number | null {
  const octets = address.split(".").map(Number);
  if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return (((octets[0]! << 24) | (octets[1]! << 16) | (octets[2]! << 8) | octets[3]!) >>> 0);
}

function ipv4IsPublic(address: string): boolean {
  const value = parseIpv4(address);
  if (value === null) return false;
  return !NON_PUBLIC_IPV4_RANGES.some(([network, prefix]) => (value >>> (32 - prefix)) === (network >>> (32 - prefix)));
}

function ipv6Words(address: string): number[] | null {
  const normalized = address.toLowerCase().split("%")[0] ?? "";
  if (normalized.includes(".")) return null;
  const halves = normalized.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null;
  const words = [...left, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...right]
    .map((part) => /^[\da-f]{1,4}$/.test(part) ? Number.parseInt(part, 16) : Number.NaN);
  return words.length === 8 && words.every(Number.isFinite) ? words : null;
}

function ipv6UsesNonPublicRange(words: number[]): boolean {
  const [a, b] = words;
  return (
    words.slice(0, 6).every((word) => word === 0) ||
    (a! & 0xfe00) === 0xfc00 || (a! & 0xffc0) === 0xfe80 || (a! & 0xffc0) === 0xfec0 || (a! & 0xff00) === 0xff00 ||
    (a === 0x0064 && b === 0xff9b && (words[2] === 0 || words[2] === 1)) ||
    (a === 0x0100 && b === 0) ||
    (a === 0x2001 && (b! <= 0x01ff || b === 0x0db8 || (b! & 0xfff0) === 0x0020)) ||
    a === 0x2002 || (a === 0x3fff && b! < 0x1000)
  );
}

function ipv6IsPublic(address: string): boolean {
  const words = ipv6Words(address);
  if (!words) return false;
  const mappedIpv4 = words.slice(0, 5).every((word) => word === 0) && words[5] === 0xffff;
  if (mappedIpv4) return ipv4IsPublic(`${words[6]! >> 8}.${words[6]! & 255}.${words[7]! >> 8}.${words[7]! & 255}`);
  return !ipv6UsesNonPublicRange(words);
}

export function isPublicIpAddress(address: string): boolean {
  const family = isIP(address.split("%")[0] ?? address);
  return family === 4 ? ipv4IsPublic(address) : family === 6 && ipv6IsPublic(address);
}

import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { checkServerIdentity } from "node:tls";
import { isPublicIpAddress } from "./network-address-policy";

type ResolvedAddress = { address: string; family: 4 | 6 };

export type ServerOutboundRequestOptions = {
  allowedHosts: readonly string[];
  headers?: HeadersInit;
  maxBytes: number;
  timeoutMs: number;
  maxRedirects?: number;
};

type TransportInput = {
  url: URL;
  address: ResolvedAddress;
  headers: Headers;
  timeoutMs: number;
  maxBytes: number;
};

type TransportResponse = {
  status: number;
  headers: Headers;
  body: Uint8Array<ArrayBuffer>;
};

type OutboundDependencies = {
  resolve: (hostname: string) => Promise<readonly ResolvedAddress[]>;
  transport: (input: TransportInput) => Promise<TransportResponse>;
};

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const SENSITIVE_HEADERS = ["authorization", "cookie", "proxy-authorization"] as const;

function validateUrl(raw: string | URL, allowedHosts: ReadonlySet<string>): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Destination sortante invalide.");
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (url.protocol !== "https:" || url.username || url.password || url.port && url.port !== "443") {
    throw new Error("Destination sortante refusée.");
  }
  if (!allowedHosts.has(host)) throw new Error("Hôte sortant non autorisé.");
  const family = isIP(host);
  if (family !== 0 && !isPublicIpAddress(host)) throw new Error("Adresse IP sortante non publique.");
  return url;
}

async function resolvePublic(hostname: string): Promise<readonly ResolvedAddress[]> {
  if (isIP(hostname)) {
    const family = isIP(hostname) as 4 | 6;
    return [{ address: hostname, family }];
  }
  const addresses = await dnsLookup(hostname, { all: true, verbatim: true });
  return addresses.map(({ address, family }) => ({ address, family: family as 4 | 6 }));
}

async function resolveWithTimeout(
  hostname: string,
  timeoutMs: number,
  resolve: OutboundDependencies["resolve"],
): Promise<readonly ResolvedAddress[]> {
  return await withTimeout(
    resolve(hostname),
    timeoutMs,
    "Délai de résolution DNS dépassé.",
  );
}

async function withTimeout<T>(operation: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let rejectTimeout: (error: Error) => void = () => undefined;
  const timeoutPromise = new Promise<never>((_, reject) => { rejectTimeout = reject; });
  const timeout = setTimeout(() => rejectTimeout(new Error(message)), timeoutMs);
  try {
    return await Promise.race([operation, timeoutPromise]);
  } finally {
    clearTimeout(timeout);
  }
}

function remainingTime(deadline: number): number {
  const remainingMs = deadline - Date.now();
  if (remainingMs <= 0) throw new Error("Délai total de requête sortante dépassé.");
  return remainingMs;
}

async function requestPinned(input: TransportInput): Promise<TransportResponse> {
  return await new Promise((resolve, reject) => {
    let settled = false;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error("Délai de requête sortante dépassé.")), input.timeoutMs);
    const clearDeadline = () => clearTimeout(timeout);
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      clearDeadline();
      reject(error);
    };
    const request = httpsRequest({
      protocol: "https:",
      hostname: input.address.address,
      family: input.address.family,
      port: 443,
      servername: input.url.hostname,
      checkServerIdentity: (_hostname, certificate) => checkServerIdentity(input.url.hostname, certificate),
      method: "GET",
      path: `${input.url.pathname}${input.url.search}`,
      headers: { ...Object.fromEntries(input.headers), host: input.url.host },
      signal: controller.signal,
    }, (response) => {
      const status = response.statusCode ?? 0;
      const headers = new Headers();
      for (const [name, value] of Object.entries(response.headers)) {
        if (typeof value === "string") headers.set(name, value);
      }
      if (REDIRECT_STATUSES.has(status) && headers.has("location")) {
        settled = true;
        clearDeadline();
        response.destroy();
        resolve({ status, headers, body: new Uint8Array(new ArrayBuffer(0)) });
        return;
      }
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      const declaredLength = Number(response.headers["content-length"] ?? "");
      if (Number.isFinite(declaredLength) && declaredLength > input.maxBytes) {
        request.destroy(new Error("Réponse sortante trop volumineuse."));
        fail(new Error("Réponse sortante trop volumineuse."));
        return;
      }
      response.on("data", (chunk: Buffer | Uint8Array) => {
        const bytes = Buffer.from(chunk);
        totalBytes += bytes.byteLength;
        if (totalBytes > input.maxBytes) {
          request.destroy(new Error("Réponse sortante trop volumineuse."));
          fail(new Error("Réponse sortante trop volumineuse."));
          return;
        }
        chunks.push(bytes);
      });
      response.on("end", () => {
        clearDeadline();
        if (settled) return;
        settled = true;
        const body = Buffer.concat(chunks);
        const copy = new Uint8Array(new ArrayBuffer(body.byteLength));
        copy.set(body);
        resolve({ status, headers, body: copy });
      });
      response.on("error", (error) => fail(error));
    });
    request.on("error", fail);
    request.end();
  });
}

const productionDependencies: OutboundDependencies = { resolve: resolvePublic, transport: requestPinned };

export function createServerOutboundRequester(dependencies: OutboundDependencies) {
  return async function requestAllowedResource(
    rawUrl: string | URL,
    options: ServerOutboundRequestOptions,
): Promise<Response> {
    const deadline = Date.now() + options.timeoutMs;
    const allowedHosts = new Set(options.allowedHosts.map((host) => host.toLowerCase()));
    if (
      allowedHosts.size === 0 ||
      [...allowedHosts].some((host) => !host || host.includes("*") || host.startsWith(".")) ||
      !Number.isSafeInteger(options.maxBytes) || options.maxBytes <= 0 ||
      !Number.isSafeInteger(options.timeoutMs) || options.timeoutMs <= 0
    ) {
      throw new Error("Politique de requête sortante invalide.");
    }

    let url = validateUrl(rawUrl, allowedHosts);
    const headers = new Headers(options.headers);
    const maxRedirects = Math.max(0, Math.min(3, options.maxRedirects ?? 0));

    for (let redirectCount = 0; ; redirectCount += 1) {
      const addresses = await resolveWithTimeout(
        url.hostname.replace(/^\[|\]$/g, ""),
        remainingTime(deadline),
        dependencies.resolve,
      );
      if (addresses.length === 0 || addresses.some((address) => !isPublicIpAddress(address.address))) {
        throw new Error("Résolution DNS sortante non publique.");
      }
      const timeoutMs = remainingTime(deadline);
      const result = await withTimeout(
        dependencies.transport({
          url,
          address: addresses[0]!,
          headers,
          timeoutMs,
          maxBytes: options.maxBytes,
        }),
        timeoutMs,
        "Délai total de requête sortante dépassé.",
      );
      remainingTime(deadline);
      const location = result.headers.get("location");
      if (!REDIRECT_STATUSES.has(result.status) || !location) {
        if (result.body.byteLength > options.maxBytes) throw new Error("Réponse sortante trop volumineuse.");
        return new Response(result.body, { status: result.status, headers: result.headers });
      }
      if (redirectCount >= maxRedirects) throw new Error("Trop de redirections sortantes.");
      const nextUrl = validateUrl(new URL(location, url), allowedHosts);
      if (nextUrl.origin !== url.origin) {
        for (const name of SENSITIVE_HEADERS) headers.delete(name);
      }
      url = nextUrl;
    }
  };
}

export const requestAllowedServerResource = createServerOutboundRequester(productionDependencies);

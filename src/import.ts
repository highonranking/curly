import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  buildManifestFromVariants,
  normalizePathname,
  requestMatcher,
} from "./contract.js";
import {
  redactHeaders,
  redactRequest,
  redactSecretValue,
} from "./curl.js";
import type {
  HttpMethod,
  ProjectScenarioManifest,
  RequestVariant,
  ResponseFixture,
} from "./types.js";

interface HarHeader {
  name?: unknown;
  value?: unknown;
}

interface HarContent {
  mimeType?: unknown;
  text?: unknown;
  encoding?: unknown;
}

interface HarPostData {
  mimeType?: unknown;
  text?: unknown;
}

interface HarEntry {
  request?: {
    method?: unknown;
    url?: unknown;
    headers?: unknown;
    postData?: HarPostData;
    queryString?: unknown;
  };
  response?: {
    status?: unknown;
    headers?: unknown;
    content?: HarContent;
  };
}

export interface ImportHarOptions {
  include?: string;
}

export async function importHarFile(
  filePath: string,
  options: ImportHarOptions = {},
): Promise<ProjectScenarioManifest> {
  const source = await readFile(path.resolve(filePath), "utf8");
  return importHar(source, path.basename(filePath), options);
}

export function importHar(
  source: string,
  sourceName = "capture.har",
  options: ImportHarOptions = {},
): ProjectScenarioManifest {
  const document = JSON.parse(source) as {
    log?: { entries?: unknown };
  };
  if (!Array.isArray(document.log?.entries)) {
    throw new Error("HAR file is missing log.entries.");
  }

  const variants: RequestVariant[] = [];
  for (const value of document.log.entries) {
    const variant = parseHarEntry(value, sourceName, options.include);
    if (variant !== undefined) {
      variants.push(variant);
    }
  }

  if (variants.length === 0) {
    throw new Error("HAR file contains no matching JSON API responses.");
  }
  const deduplicated = deduplicateVariants(variants);
  return buildManifestFromVariants(deduplicated);
}

function parseHarEntry(
  value: unknown,
  source: string,
  include?: string,
): RequestVariant | undefined {
  if (value === null || typeof value !== "object") {
    return undefined;
  }
  const entry = value as HarEntry;
  const request = entry.request;
  const response = entry.response;
  if (
    request === undefined ||
    response === undefined ||
    typeof request.url !== "string"
  ) {
    return undefined;
  }

  const method = String(request.method ?? "GET").toUpperCase() as HttpMethod;
  if (method === "OPTIONS" || !isHttpMethod(method)) {
    return undefined;
  }
  if (isStaticAsset(request.url, entry.response?.content?.mimeType)) {
    return undefined;
  }
  if (include !== undefined && !matchesInclude(request.url, include)) {
    return undefined;
  }

  const content = response.content;
  const text = decodeContent(content);
  const mimeType = typeof content?.mimeType === "string"
    ? content.mimeType.toLowerCase()
    : "";
  const status =
    typeof response.status === "number" ? response.status : Number(response.status);
  if (!isJsonMime(mimeType) && !looksLikeJson(text)) {
    return undefined;
  }
  if (
    status >= 200 &&
    status < 400 &&
    (text === undefined || text.trim() === "")
  ) {
    return undefined;
  }

  let responseBody: unknown = null;
  if (text !== undefined && text.trim() !== "") {
    try {
      responseBody = JSON.parse(text);
    } catch {
      return undefined;
    }
  }

  const originalUrl = new URL(request.url);
  originalUrl.pathname = normalizePathname(originalUrl.pathname);
  const sanitizedRequest = redactRequest({
    method,
    url: originalUrl.toString(),
    headers: parseHeaders(request.headers),
    ...parseRequestBody(request.postData),
  });
  const fixture: ResponseFixture = {
    status,
    headers: redactHeaders(parseHeaders(response.headers)),
    body: redactResponseBody(responseBody),
    source,
  };

  return {
    id: "variant-1",
    source,
    request: sanitizedRequest,
    match: requestMatcher(sanitizedRequest),
    response: fixture,
  };
}

function parseRequestBody(
  postData: HarPostData | undefined,
): { body?: unknown; rawBody?: string } {
  if (postData === undefined || typeof postData.text !== "string") {
    return {};
  }
  try {
    return { body: JSON.parse(postData.text) as unknown };
  } catch {
    return { rawBody: postData.text };
  }
}

function parseHeaders(value: unknown): Record<string, string> {
  if (!Array.isArray(value)) {
    return {};
  }
  const headers: Record<string, string> = {};
  for (const item of value as HarHeader[]) {
    if (typeof item.name === "string" && typeof item.value === "string") {
      headers[item.name] = item.value;
    }
  }
  return headers;
}

function redactResponseBody(value: unknown): unknown {
  return redactSecretValue(value);
}

function decodeContent(content: HarContent | undefined): string | undefined {
  if (typeof content?.text !== "string") {
    return undefined;
  }
  if (content.encoding !== "base64") {
    return content.text;
  }
  return Buffer.from(content.text, "base64").toString("utf8");
}

function deduplicateVariants(variants: RequestVariant[]): RequestVariant[] {
  const unique = new Map<string, RequestVariant>();
  for (const variant of variants) {
    const response = variant.response;
    const key = JSON.stringify({
      method: variant.request.method,
      path: new URL(variant.request.url).pathname,
      match: variant.match,
      status: response?.status,
    });
    if (!unique.has(key)) {
      unique.set(key, variant);
    }
  }
  return [...unique.values()].map((variant, index) => ({
    ...variant,
    id: `variant-${index + 1}`,
  }));
}

function matchesInclude(url: string, pattern: string): boolean {
  if (url.includes(pattern) || new URL(url).pathname.includes(pattern)) {
    return true;
  }
  let glob = "";
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index]!;
    if (character === "*" && pattern[index + 1] === "*") {
      glob += ".*";
      index += 1;
    } else if (character === "*") {
      glob += "[^/]*";
    } else if (character === "?") {
      glob += ".";
    } else {
      glob += character.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${glob}$`).test(url) ||
    new RegExp(`^${glob}$`).test(new URL(url).pathname);
}

function isJsonMime(mimeType: string): boolean {
  return mimeType.includes("application/json") || mimeType.includes("+json");
}

function isStaticAsset(url: string, mimeValue: unknown): boolean {
  const mimeType = typeof mimeValue === "string" ? mimeValue.toLowerCase() : "";
  if (
    mimeType.startsWith("image/") ||
    mimeType.startsWith("font/") ||
    mimeType.includes("javascript") ||
    mimeType.includes("ecmascript") ||
    mimeType.includes("text/css")
  ) {
    return true;
  }
  return /\.(?:css|js|mjs|map|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|otf)(?:$|\?)/i.test(
    url,
  );
}

function looksLikeJson(text: string | undefined): boolean {
  return text !== undefined && /^[\s]*[\[{]/.test(text);
}

function isHttpMethod(value: string): value is HttpMethod {
  return ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(
    value,
  );
}

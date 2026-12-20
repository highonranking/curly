import { readFile } from "node:fs/promises";
import path from "node:path";
import type { HttpMethod, ParsedRequest } from "./types.js";

const HTTP_METHODS = new Set<HttpMethod>([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
]);

const SENSITIVE_HEADER_NAMES = [
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "api-key",
];

const SENSITIVE_KEY_PATTERN =
  /^(?:.*(?:password|passwd|secret|token|credential|api[_-]?key).*)$/i;

export async function parseCurlFile(filePath: string): Promise<ParsedRequest> {
  const absolutePath = path.resolve(filePath);
  const source = await readFile(absolutePath, "utf8");
  return parseCurl(source, path.dirname(absolutePath));
}

export async function parseCurl(
  source: string,
  baseDirectory = process.cwd(),
): Promise<ParsedRequest> {
  const tokens = tokenizeCurl(source.replace(/\\\r?\n/g, " "));
  if (tokens.length === 0 || tokens[0] !== "curl") {
    throw new Error("Input must start with the curl command.");
  }

  let method: HttpMethod | undefined;
  let url: string | undefined;
  let bodySource: string | undefined;
  const headers: Record<string, string> = {};

  for (let index = 1; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === undefined) {
      continue;
    }
    if (
      token === "-X" ||
      token === "--request" ||
      token === "-H" ||
      token === "--header" ||
      token === "-d" ||
      token === "--data" ||
      token === "--data-raw" ||
      token === "--data-binary" ||
      token === "--url"
    ) {
      const value = tokens[index + 1];
      if (value === undefined) {
        throw new Error(`Missing value after ${token}.`);
      }

      if (token === "-X" || token === "--request") {
        const candidate = value.toUpperCase() as HttpMethod;
        if (!HTTP_METHODS.has(candidate)) {
          throw new Error(`Unsupported HTTP method: ${value}`);
        }
        method = candidate;
      } else if (token === "-H" || token === "--header") {
        const separator = value.indexOf(":");
        if (separator < 1) {
          throw new Error(`Invalid header: ${value}`);
        }
        const name = value.slice(0, separator).trim();
        headers[name] = value.slice(separator + 1).trim();
      } else if (
        token === "-d" ||
        token === "--data" ||
        token === "--data-raw" ||
        token === "--data-binary"
      ) {
        bodySource =
          token === "--data-binary" && value.startsWith("@")
            ? await readFile(path.resolve(baseDirectory, value.slice(1)), "utf8")
            : value.startsWith("@")
              ? await readFile(path.resolve(baseDirectory, value.slice(1)), "utf8")
              : value;
      } else {
        url = value;
      }
      index += 1;
      continue;
    }

    if (token === "--") {
      continue;
    }

    if (token.startsWith("-")) {
      throw new Error(`Unsupported curl option: ${token}`);
    }

    if (url === undefined && /^https?:\/\//i.test(token)) {
      url = token;
    }
  }

  if (url === undefined) {
    throw new Error("Curl request is missing a URL.");
  }

  const redactedUrl = redactUrl(url);
  const redactedHeaders = redactHeaders(headers);
  const request: ParsedRequest = {
    method: method ?? (bodySource === undefined ? "GET" : "POST"),
    url: redactedUrl,
    headers: redactedHeaders,
  };

  if (bodySource !== undefined) {
    const parsedBody = parseBody(bodySource);
    if (parsedBody !== undefined) {
      request.body = parsedBody;
    } else {
      request.rawBody = redactText(bodySource);
    }
  }

  return request;
}

function tokenizeCurl(source: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: "'" | '"' | undefined;
  let escaping = false;

  for (const character of source) {
    if (escaping) {
      current += character;
      escaping = false;
      continue;
    }

    if (character === "\\" && quote !== "'") {
      escaping = true;
      continue;
    }

    if (quote !== undefined) {
      if (character === quote) {
        quote = undefined;
      } else {
        current += character;
      }
      continue;
    }

    if (character === "'" || character === '"') {
      quote = character;
      continue;
    }

    if (/\s/.test(character)) {
      if (current.length > 0) {
        tokens.push(current);
        current = "";
      }
      continue;
    }

    current += character;
  }

  if (escaping) {
    current += "\\";
  }
  if (quote !== undefined) {
    throw new Error("Unterminated quote in curl command.");
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

function parseBody(source: string): unknown | undefined {
  try {
    return redactValue(JSON.parse(source));
  } catch {
    return undefined;
  }
}

export function redactHeaders(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [
      name,
      SENSITIVE_HEADER_NAMES.includes(name.toLowerCase())
        ? placeholder(name)
        : redactText(value),
    ]),
  );
}

export function redactRequest(request: ParsedRequest): ParsedRequest {
  const redacted: ParsedRequest = {
    method: request.method,
    url: redactUrl(request.url),
    headers: redactHeaders(request.headers),
  };
  if (request.body !== undefined) {
    redacted.body = redactValue(request.body);
  }
  if (request.rawBody !== undefined) {
    redacted.rawBody = redactText(request.rawBody);
  }
  return redacted;
}

function redactValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactValue);
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [
        key,
        SENSITIVE_KEY_PATTERN.test(key) ? placeholder(key) : redactValue(child),
      ]),
    );
  }
  return value;
}

function redactUrl(url: string): string {
  const parsed = new URL(url);
  if (parsed.username || parsed.password) {
    parsed.username = "{{USERNAME}}";
    parsed.password = "{{PASSWORD}}";
  }
  for (const key of parsed.searchParams.keys()) {
    if (
      SENSITIVE_KEY_PATTERN.test(key) ||
      SENSITIVE_HEADER_NAMES.includes(key.toLowerCase())
    ) {
      parsed.searchParams.set(key, placeholder(key));
    }
  }
  return parsed.toString();
}

function redactText(value: string): string {
  return value
    .replace(/\bBearer\s+[^\s"']+/gi, "Bearer {{TOKEN}}")
    .replace(/\bBasic\s+[A-Za-z0-9+/=]+/gi, "Basic {{BASIC_TOKEN}}")
    .replace(
      /\b(password|passwd|token|secret|credential|api[_-]?key)=([^\s&]+)/gi,
      (_match, key: string) => `${key}={{REDACTED}}`,
    );
}

function placeholder(name: string): string {
  return `{{${name.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}}}`;
}

export function redactSecretValue(value: unknown): unknown {
  return redactValue(value);
}

export function redactString(value: string): string {
  return redactText(value);
}

export function isSensitiveHeader(name: string): boolean {
  return SENSITIVE_HEADER_NAMES.includes(name.toLowerCase());
}

export function isSensitiveKey(name: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(name);
}

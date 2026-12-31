import * as NodeNet from "node:net";
import * as NodeTls from "node:tls";

import { isValidEntryPath } from "@t3tools/secret-provider-keepassxc/shared/definition";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

const NoControlChars = (max: number) =>
  Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(max),
    Schema.makeFilter((value) => !/[\p{Cc}]/u.test(value)),
  );

const Hostname = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(253),
  Schema.makeFilter((value) =>
    /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/.test(
      value,
    ),
  ),
);

const AddressMatcher = Schema.String.check(
  Schema.isMinLength(3),
  Schema.isMaxLength(254),
  Schema.makeFilter((value) => {
    if (value !== value.toLowerCase() || /[\s\p{Cc}]/u.test(value)) return false;
    return /^(?:[^@]+)?@[a-z0-9.-]+\.[a-z]{2,}$/.test(value);
  }),
);

export const EmailImapConfig = Schema.Struct({
  host: Hostname,
  port: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65535 }))),
  entry: Schema.String.check(Schema.makeFilter((value) => isValidEntryPath(value))),
  mailbox: Schema.optional(NoControlChars(256)),
});
export type EmailImapConfig = typeof EmailImapConfig.Type;

export const EmailOtpPolicy = Schema.Struct({
  from: AddressMatcher,
  to: Schema.optional(AddressMatcher),
  subjectContains: Schema.optional(NoControlChars(128)),
  codePrefix: Schema.optional(NoControlChars(64)),
  codeLength: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 4, maximum: 10 }))),
  maxAgeSeconds: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 600 }))),
});
export type EmailOtpPolicy = typeof EmailOtpPolicy.Type;

export interface FetchedImapMessage {
  readonly uid: number;
  readonly internalDateMs: number;
  readonly rawHeaders: string;
  readonly rawBody: string;
}

const MAX_MESSAGES_TO_FETCH = 10;
const MAX_BODY_BYTES = 32 * 1024;
const IMAP_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_AGE_SECONDS = 300;
const CLOCK_SKEW_MS = 60_000;

const IMAP_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function formatImapDate(ms: number): string {
  const parts = DateTime.toPartsUtc(DateTime.makeUnsafe(ms));
  const day = String(parts.day).padStart(2, "0");
  const month = IMAP_MONTHS[parts.month - 1] ?? "Jan";
  return `${day}-${month}-${parts.year}`;
}

function unfoldHeaders(raw: string): Map<string, string> {
  const unfolded = raw.replace(/\r?\n[ \t]+/g, " ");
  const headers = new Map<string, string>();
  for (const line of unfolded.split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    const existing = headers.get(name);
    headers.set(name, existing ? `${existing}, ${value}` : value);
  }
  return headers;
}

function decodeRfc2047Word(input: string): string {
  return input.replace(
    /=\?([A-Za-z0-9_-]+)\?([BQ])\?([^?]*)\?=/gi,
    (full, _charset: string, encoding: string, payload: string) => {
      try {
        if (encoding.toUpperCase() === "B") {
          return Buffer.from(payload, "base64").toString("utf8");
        }
        const bytes: number[] = [];
        const normalized = payload.replace(/_/g, " ");
        for (let i = 0; i < normalized.length; i++) {
          if (normalized[i] === "=" && i + 2 < normalized.length) {
            const hex = normalized.slice(i + 1, i + 3);
            if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
              bytes.push(Number.parseInt(hex, 16));
              i += 2;
              continue;
            }
          }
          bytes.push(normalized.charCodeAt(i));
        }
        return Buffer.from(bytes).toString("utf8");
      } catch {
        return full;
      }
    },
  );
}

function extractAddresses(headerValue: string | undefined): ReadonlyArray<string> {
  if (!headerValue) return [];
  const results: string[] = [];
  for (const segment of headerValue.split(",")) {
    const bracketed = /<([^<>\s]+@[^<>\s]+)>/.exec(segment);
    const candidate = bracketed?.[1] ?? /([^\s<>",;]+@[^\s<>",;]+)/.exec(segment)?.[1];
    if (candidate) results.push(candidate.trim().toLowerCase());
  }
  return results;
}

function matchesAddress(address: string, matcher: string): boolean {
  if (matcher.startsWith("@")) {
    return address.endsWith(matcher) && address.length > matcher.length;
  }
  return address === matcher;
}

function decodeQuotedPrintable(input: string): string {
  const joined = input.replace(/=\r?\n/g, "");
  const bytes: number[] = [];
  for (let i = 0; i < joined.length; i++) {
    if (joined[i] === "=" && i + 2 < joined.length) {
      const hex = joined.slice(i + 1, i + 3);
      if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
        bytes.push(Number.parseInt(hex, 16));
        i += 2;
        continue;
      }
    }
    bytes.push(joined.charCodeAt(i));
  }
  return Buffer.from(bytes).toString("utf8");
}

function decodeTransferEncoding(body: string, encoding: string | undefined): string {
  const normalized = encoding?.trim().toLowerCase();
  if (normalized === "quoted-printable") return decodeQuotedPrintable(body);
  if (normalized === "base64") {
    try {
      return Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8");
    } catch {
      return body;
    }
  }
  return body;
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, num: string) => String.fromCharCode(Number(num)))
    .replace(/\s+/g, " ")
    .trim();
}

function extractReadableText(headers: Map<string, string>, rawBody: string): string {
  const contentType = headers.get("content-type") ?? "";
  const boundaryMatch = /boundary=(?:"([^"]+)"|([^\s;]+))/i.exec(contentType);
  if (/multipart\//i.test(contentType) && boundaryMatch) {
    const boundary = boundaryMatch[1] ?? boundaryMatch[2]!;
    const parts = rawBody.split(`--${boundary}`);
    let htmlFallback = "";
    for (const part of parts.slice(1)) {
      if (part.startsWith("--")) break;
      const splitIndex = part.search(/\r?\n\r?\n/);
      if (splitIndex < 0) continue;
      const partHeaders = unfoldHeaders(part.slice(0, splitIndex));
      const partBody = part.slice(splitIndex).replace(/^\r?\n\r?\n/, "");
      const partType = (partHeaders.get("content-type") ?? "text/plain").toLowerCase();
      const decoded = decodeTransferEncoding(
        partBody,
        partHeaders.get("content-transfer-encoding"),
      );
      if (partType.includes("text/plain")) return decoded;
      if (partType.includes("text/html") && !htmlFallback) htmlFallback = stripHtml(decoded);
    }
    if (htmlFallback) return htmlFallback;
  }
  const decoded = decodeTransferEncoding(rawBody, headers.get("content-transfer-encoding"));
  return contentType.toLowerCase().includes("text/html") ? stripHtml(decoded) : decoded;
}

function extractCode(text: string, policy: EmailOtpPolicy): string | undefined {
  const min = policy.codeLength ?? 6;
  const max = policy.codeLength ?? 8;
  const digitPattern = new RegExp(`(?<!\\d)(\\d{${min},${max}})(?!\\d)`);
  if (policy.codePrefix) {
    const lowerText = text.toLowerCase();
    const lowerPrefix = policy.codePrefix.toLowerCase();
    let offset = 0;
    while (offset < lowerText.length) {
      const idx = lowerText.indexOf(lowerPrefix, offset);
      if (idx < 0) return undefined;
      const after = text.slice(idx + lowerPrefix.length, idx + lowerPrefix.length + 48);
      const match = new RegExp(`^[\\s:\\-#]*?(\\d{${min},${max}})(?!\\d)`).exec(after);
      if (match?.[1]) return match[1];
      offset = idx + lowerPrefix.length;
    }
    return undefined;
  }
  return digitPattern.exec(text)?.[1];
}

export function extractEmailOtpFromMessages(
  messages: ReadonlyArray<FetchedImapMessage>,
  policy: EmailOtpPolicy,
  nowMs: number,
): Redacted.Redacted<string> | undefined {
  const maxAgeMs = (policy.maxAgeSeconds ?? DEFAULT_MAX_AGE_SECONDS) * 1000;
  const sorted = [...messages].sort((a, b) => b.internalDateMs - a.internalDateMs || b.uid - a.uid);
  for (const message of sorted) {
    if (
      !Number.isFinite(message.internalDateMs) ||
      message.internalDateMs > nowMs + CLOCK_SKEW_MS ||
      nowMs - message.internalDateMs > maxAgeMs
    ) {
      continue;
    }
    const headers = unfoldHeaders(message.rawHeaders);
    const fromAddresses = extractAddresses(headers.get("from"));
    if (
      fromAddresses.length === 0 ||
      !fromAddresses.every((address) => matchesAddress(address, policy.from))
    ) {
      continue;
    }
    if (policy.to) {
      const toAddresses = extractAddresses(headers.get("to"));
      if (!toAddresses.some((address) => matchesAddress(address, policy.to!))) continue;
    }
    if (policy.subjectContains) {
      const subject = decodeRfc2047Word(headers.get("subject") ?? "").toLowerCase();
      if (!subject.includes(policy.subjectContains.toLowerCase())) continue;
    }
    const text = extractReadableText(headers, message.rawBody);
    const code = extractCode(text, policy);
    if (code) return Redacted.make(code);
  }
  return undefined;
}

interface ImapFrame {
  readonly line: string;
  readonly literals: ReadonlyArray<Buffer>;
}

class ImapResponseParser {
  #buffer: Buffer<ArrayBufferLike> = Buffer.alloc(0);
  #lineParts: string[] = [];
  #literals: Buffer[] = [];
  #pendingLiteralBytes: number | null = null;

  push(chunk: Buffer): ReadonlyArray<ImapFrame> {
    this.#buffer = this.#buffer.length ? Buffer.concat([this.#buffer, chunk]) : chunk;
    const frames: ImapFrame[] = [];
    while (true) {
      if (this.#pendingLiteralBytes !== null) {
        if (this.#buffer.length < this.#pendingLiteralBytes) break;
        this.#literals.push(Buffer.from(this.#buffer.subarray(0, this.#pendingLiteralBytes)));
        this.#buffer = this.#buffer.subarray(this.#pendingLiteralBytes);
        this.#pendingLiteralBytes = null;
        continue;
      }
      const crlf = this.#buffer.indexOf("\r\n");
      if (crlf < 0) break;
      const segment = this.#buffer.subarray(0, crlf).toString("latin1");
      this.#buffer = this.#buffer.subarray(crlf + 2);
      const literalMatch = /\{(\d+)\}$/.exec(segment);
      if (literalMatch) {
        const size = Number.parseInt(literalMatch[1]!, 10);
        if (!Number.isSafeInteger(size) || size < 0 || size > 256 * 1024) {
          throw new Error("IMAP literal exceeds safety limit.");
        }
        this.#lineParts.push(segment);
        this.#pendingLiteralBytes = size;
        continue;
      }
      this.#lineParts.push(segment);
      frames.push({
        line: this.#lineParts.join("\r\n"),
        literals: this.#literals,
      });
      this.#lineParts = [];
      this.#literals = [];
    }
    return frames;
  }
}

class ImapSession {
  readonly #socket: NodeTls.TLSSocket;
  readonly #parser = new ImapResponseParser();
  readonly #queue: ImapFrame[] = [];
  #waiter: { resolve: (frame: ImapFrame) => void; reject: (err: Error) => void } | null = null;
  #closedError: Error | null = null;
  #tagCounter = 0;

  constructor(socket: NodeTls.TLSSocket) {
    this.#socket = socket;
    socket.on("data", (chunk: Buffer) => {
      try {
        for (const frame of this.#parser.push(chunk)) {
          if (this.#waiter) {
            const waiter = this.#waiter;
            this.#waiter = null;
            waiter.resolve(frame);
          } else {
            this.#queue.push(frame);
          }
        }
      } catch (error) {
        this.#fail(error instanceof Error ? error : new Error("IMAP parse error"));
      }
    });
    socket.on("error", (err) => this.#fail(err));
    socket.on("close", () => this.#fail(new Error("IMAP connection closed")));
  }

  #fail(err: Error) {
    if (!this.#closedError) this.#closedError = err;
    if (this.#waiter) {
      const waiter = this.#waiter;
      this.#waiter = null;
      waiter.reject(err);
    }
  }

  nextFrame(): Promise<ImapFrame> {
    const queued = this.#queue.shift();
    if (queued) return Promise.resolve(queued);
    if (this.#closedError) return Promise.reject(this.#closedError);
    return new Promise((resolve, reject) => {
      this.#waiter = { resolve, reject };
    });
  }

  async waitGreeting(): Promise<void> {
    const frame = await this.nextFrame();
    if (!/^\* (?:OK|PREAUTH)\b/i.test(frame.line)) {
      throw new Error("Unexpected IMAP greeting");
    }
  }

  async command(
    verb: string,
    args: ReadonlyArray<{ readonly kind: "raw" | "string"; readonly value: string }>,
  ): Promise<ReadonlyArray<ImapFrame>> {
    const tag = `A${++this.#tagCounter}`;
    const chunks: Array<string | Buffer> = [`${tag} ${verb}`];
    for (const arg of args) {
      if (arg.kind === "raw") {
        chunks.push(` ${arg.value}`);
      } else {
        const bytes = Buffer.from(arg.value, "utf8");
        chunks.push(` {${bytes.length}}\r\n`, bytes);
      }
    }
    const untagged: ImapFrame[] = [];
    for (let i = 0; i < chunks.length; i++) {
      const part = chunks[i]!;
      this.#socket.write(part);
      if (typeof part === "string" && part.endsWith("}\r\n")) {
        while (true) {
          const frame = await this.nextFrame();
          if (frame.line.startsWith("+")) break;
          if (frame.line.startsWith(`${tag} `)) {
            throw new Error(`IMAP ${verb} rejected`);
          }
          untagged.push(frame);
        }
      }
    }
    this.#socket.write("\r\n");
    while (true) {
      const frame = await this.nextFrame();
      if (frame.line.startsWith(`${tag} `)) {
        if (!frame.line.slice(tag.length + 1).startsWith("OK")) {
          throw new Error(`IMAP ${verb} failed`);
        }
        return untagged;
      }
      untagged.push(frame);
    }
  }

  close() {
    this.#socket.destroy();
  }
}

function parseFetchFrames(frames: ReadonlyArray<ImapFrame>): ReadonlyArray<FetchedImapMessage> {
  const messages: FetchedImapMessage[] = [];
  for (const frame of frames) {
    if (!/^\* \d+ FETCH \(/i.test(frame.line)) continue;
    const uidMatch = /\bUID (\d+)\b/i.exec(frame.line);
    const dateMatch = /\bINTERNALDATE "([^"]+)"/i.exec(frame.line);
    if (!uidMatch || !dateMatch) continue;
    const uid = Number.parseInt(uidMatch[1]!, 10);
    const internalDateMs = Date.parse(dateMatch[1]!);
    if (!Number.isSafeInteger(uid) || !Number.isFinite(internalDateMs)) continue;
    // Match each literal to the BODY[...] token immediately preceding it.
    const sections = [...frame.line.matchAll(/BODY\[([^\]]+)\](?:<\d+>)? \{\d+\}/gi)].map((m) =>
      m[1]!.toUpperCase(),
    );
    let rawHeaders = "";
    let rawBody = "";
    for (let i = 0; i < Math.min(sections.length, frame.literals.length); i++) {
      const text = frame.literals[i]!.toString("utf8");
      if (sections[i]!.startsWith("HEADER")) rawHeaders = text;
      else if (sections[i]!.startsWith("TEXT")) rawBody = text;
    }
    messages.push({ uid, internalDateMs, rawHeaders, rawBody });
  }
  return messages;
}

export interface ReadEmailOtpOptions {
  readonly imap: EmailImapConfig;
  readonly policy: EmailOtpPolicy;
  readonly username: string;
  readonly password: Redacted.Redacted<string>;
  readonly nowMs: number;
  readonly tlsOptions?: Readonly<Pick<NodeTls.ConnectionOptions, "ca" | "rejectUnauthorized">>;
}

export const readEmailOtp = Effect.fn("EmailOtpReader.read")(function* (
  options: ReadEmailOtpOptions,
) {
  return yield* Effect.promise(async (): Promise<Redacted.Redacted<string> | undefined> => {
    const port = options.imap.port ?? 993;
    const mailbox = options.imap.mailbox ?? "INBOX";
    let session: ImapSession | undefined;
    try {
      const socket = await new Promise<NodeTls.TLSSocket>((resolve, reject) => {
        const sock = NodeTls.connect(
          {
            host: options.imap.host,
            port,
            ...(NodeNet.isIP(options.imap.host) ? {} : { servername: options.imap.host }),
            rejectUnauthorized: true,
            ...options.tlsOptions,
          },
          () => resolve(sock),
        );
        sock.setTimeout(IMAP_TIMEOUT_MS, () => {
          sock.destroy(new Error("IMAP timeout"));
        });
        sock.once("error", reject);
      });
      session = new ImapSession(socket);
      await session.waitGreeting();
      await session.command("LOGIN", [
        { kind: "string", value: options.username },
        { kind: "string", value: Redacted.value(options.password) },
      ]);
      await session.command("EXAMINE", [{ kind: "string", value: mailbox }]);
      const maxAgeMs = (options.policy.maxAgeSeconds ?? DEFAULT_MAX_AGE_SECONDS) * 1000;
      const sinceDate = formatImapDate(options.nowMs - maxAgeMs - 86_400_000);
      const searchFrames = await session.command("UID SEARCH", [
        { kind: "raw", value: `SINCE ${sinceDate}` },
      ]);
      const uids: number[] = [];
      for (const frame of searchFrames) {
        const match = /^\* SEARCH(?:\s+(.*))?$/i.exec(frame.line);
        if (!match?.[1]) continue;
        for (const token of match[1].trim().split(/\s+/)) {
          const uid = Number.parseInt(token, 10);
          if (Number.isSafeInteger(uid) && uid > 0) uids.push(uid);
        }
      }
      if (uids.length === 0) {
        await session.command("LOGOUT", []).catch(() => undefined);
        return undefined;
      }
      const recentUids = [...new Set(uids)].sort((a, b) => a - b).slice(-MAX_MESSAGES_TO_FETCH);
      const fetchFrames = await session.command("UID FETCH", [
        { kind: "raw", value: recentUids.join(",") },
        {
          kind: "raw",
          value: `(UID INTERNALDATE BODY.PEEK[HEADER.FIELDS (FROM TO SUBJECT CONTENT-TYPE CONTENT-TRANSFER-ENCODING)] BODY.PEEK[TEXT]<0.${MAX_BODY_BYTES}>)`,
        },
      ]);
      await session.command("LOGOUT", []).catch(() => undefined);
      const messages = parseFetchFrames(fetchFrames);
      return extractEmailOtpFromMessages(messages, options.policy, options.nowMs);
    } catch {
      return undefined;
    } finally {
      session?.close();
    }
  }).pipe(
    Effect.timeout(`${IMAP_TIMEOUT_MS} millis`),
    Effect.orElseSucceed(() => undefined),
  );
});

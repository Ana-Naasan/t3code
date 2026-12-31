import * as NodeNet from "node:net";
import * as NodeTls from "node:tls";

import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

import {
  extractEmailOtpFromMessages,
  readEmailOtp,
  type FetchedImapMessage,
} from "./EmailOtpReader.ts";

// Non-secret self-signed 127.0.0.1 test certificate (valid until 2126).
const TEST_KEY = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQg3EwCztQysKTvzdcR
g0LWq+axzUd4tHi9PyMdqh7PlGShRANCAARfQpoLgv/tOsHWCLriDza7Ruaey2b7
mR/nS6mLu6W7+agkEqDm0mE3F/ngpPjL4Jj0IGadeMcKNKFRSBgiLdfn
-----END PRIVATE KEY-----
`;
const TEST_CERT = `-----BEGIN CERTIFICATE-----
MIIBsDCCAVagAwIBAgIUWbn2Wt5kTxii1UU57NJMt/wTaUgwCgYIKoZIzj0EAwIw
JDEiMCAGA1UEAwwZdDNjb2RlIG91dGJvdW5kIGh0dHAgdGVzdDAgFw0yNjEwMTEy
MjQyMzZaGA8yMTI2MDkxNzIyNDIzNlowJDEiMCAGA1UEAwwZdDNjb2RlIG91dGJv
dW5kIGh0dHAgdGVzdDBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABF9CmguC/+06
wdYIuuIPNrtG5p7LZvuZH+dLqYu7pbv5qCQSoObSYTcX+eCk+MvgmPQgZp14xwo0
oVFIGCIt1+ejZDBiMB0GA1UdDgQWBBSsekAc30Q/zdIE/tvVDQKJL5oiCDAfBgNV
HSMEGDAWgBSsekAc30Q/zdIE/tvVDQKJL5oiCDAPBgNVHRMBAf8EBTADAQH/MA8G
A1UdEQQIMAaHBH8AAAEwCgYIKoZIzj0EAwIDSAAwRQIgebUrkyP56242EJB7nCV7
A+Ke/q0rNPya3fjQa9O5B+kCIQC1SfmdNaFcNJ4JINlus4FfrRnfKiADS2MIJR9f
99BN0A==
-----END CERTIFICATE-----
`;

const NOW = Date.parse("2026-12-31T19:50:00Z");

describe("extractEmailOtpFromMessages", () => {
  it("selects the newest valid matching message and ignores expired or spoofed senders", () => {
    const messages: FetchedImapMessage[] = [
      {
        uid: 1,
        internalDateMs: NOW - 400_000,
        rawHeaders: "From: no-reply@example.org\r\nTo: agent+ci@my.test\r\nSubject: Code\r\n",
        rawBody: "Expired code: 111111",
      },
      {
        uid: 2,
        internalDateMs: NOW - 10_000,
        rawHeaders:
          "From: no-reply@example.org, attacker@evil.test\r\nTo: agent+ci@my.test\r\nSubject: Code\r\n",
        rawBody: "Spoofed code: 222222",
      },
      {
        uid: 3,
        internalDateMs: NOW - 60_000,
        rawHeaders:
          "From: Example Auth <no-reply@example.org>\r\nTo: agent+ci@my.test\r\nSubject: Sign-in code\r\n",
        rawBody: "Older valid code: 333333",
      },
      {
        uid: 4,
        internalDateMs: NOW - 5_000,
        rawHeaders:
          "From: Example Auth <no-reply@example.org>\r\nTo: agent+ci@my.test\r\nSubject: =?UTF-8?B?U2lnbi1pbiBjb2Rl?=\r\n",
        rawBody: "Order #999999999 — Verification code: 482910 (valid 5 min)",
      },
    ];

    const code = extractEmailOtpFromMessages(
      messages,
      {
        from: "no-reply@example.org",
        to: "agent+ci@my.test",
        subjectContains: "sign-in code",
        codePrefix: "Verification code",
        codeLength: 6,
        maxAgeSeconds: 300,
      },
      NOW,
    );
    assert.isDefined(code);
    assert.strictEqual(Redacted.value(code), "482910");
  });

  it("decodes multipart HTML and quoted-printable bodies and respects domain matchers", () => {
    const boundary = "b123";
    const messages: FetchedImapMessage[] = [
      {
        uid: 7,
        internalDateMs: NOW - 20_000,
        rawHeaders: [
          "From: security@auth.example.org",
          `Content-Type: multipart/alternative; boundary="${boundary}"`,
          "",
        ].join("\r\n"),
        rawBody: [
          `--${boundary}`,
          "Content-Type: text/html; charset=utf-8",
          "Content-Transfer-Encoding: quoted-printable",
          "",
          "<p>Your one-time code is <b>739=0A204</b></p>",
          `--${boundary}--`,
        ].join("\r\n"),
      },
    ];
    // Soft line break inside HTML quoted-printable
    const qpMessage: FetchedImapMessage = {
      ...messages[0]!,
      rawBody: [
        `--${boundary}`,
        "Content-Type: text/html; charset=utf-8",
        "Content-Transfer-Encoding: quoted-printable",
        "",
        "<p>Your one-time code is <b>739=\r\n204</b></p>",
        `--${boundary}--`,
      ].join("\r\n"),
    };
    const code = extractEmailOtpFromMessages(
      [qpMessage],
      { from: "@auth.example.org", codePrefix: "code is", codeLength: 6 },
      NOW,
    );
    assert.isDefined(code);
    assert.strictEqual(Redacted.value(code), "739204");
  });
});

describe("readEmailOtp over IMAPS", () => {
  it.effect("reads a recent OTP over TLS using read-only EXAMINE and synchronizing literals", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const observedCommands: string[] = [];
        const headers = [
          "From: Auth <no-reply@login.example.org>",
          "To: agent+staging@my.test",
          "Subject: Your login code",
          "Content-Type: text/plain; charset=utf-8",
          "",
        ].join("\r\n");
        const body = "Hello,\r\nYour verification code is 619402.\r\n";

        const server = yield* Effect.acquireRelease(
          Effect.promise(async () => {
            const srv = NodeTls.createServer({ key: TEST_KEY, cert: TEST_CERT }, (socket) => {
              socket.write("* OK Mock IMAPS Ready\r\n");
              let buf: Buffer<ArrayBufferLike> = Buffer.alloc(0);
              let expectingLiteral: {
                bytes: number;
                parts: string[];
                tag: string;
                verb: string;
              } | null = null;

              const handleCommand = (tag: string, verb: string, parts: string[]) => {
                observedCommands.push(`${verb} ${parts.join("|")}`);
                if (verb === "LOGIN") {
                  const ok = parts[0] === "agent@my.test" && parts[1] === 'p"ass\\word';
                  socket.write(
                    ok ? `${tag} OK LOGIN completed\r\n` : `${tag} NO invalid credentials\r\n`,
                  );
                } else if (verb === "EXAMINE") {
                  socket.write(`* 1 EXISTS\r\n${tag} OK [READ-ONLY] EXAMINE completed\r\n`);
                } else if (verb === "UID SEARCH") {
                  socket.write(`* SEARCH 41 42\r\n${tag} OK SEARCH completed\r\n`);
                } else if (verb === "UID FETCH") {
                  const hdrBytes = Buffer.byteLength(headers, "utf8");
                  const bodyBytes = Buffer.byteLength(body, "utf8");
                  socket.write(
                    `* 2 FETCH (UID 42 INTERNALDATE "31-Dec-2026 19:49:10 +0000" ` +
                      `BODY[HEADER.FIELDS (FROM TO SUBJECT CONTENT-TYPE CONTENT-TRANSFER-ENCODING)] {${hdrBytes}}\r\n` +
                      headers +
                      ` BODY[TEXT]<0> {${bodyBytes}}\r\n` +
                      body +
                      `)\r\n${tag} OK FETCH completed\r\n`,
                  );
                } else if (verb === "LOGOUT") {
                  socket.write(`* BYE Closing\r\n${tag} OK LOGOUT completed\r\n`);
                  socket.end();
                } else {
                  socket.write(`${tag} BAD unknown\r\n`);
                }
              };

              const process = () => {
                while (true) {
                  if (expectingLiteral) {
                    if (buf.length < expectingLiteral.bytes) return;
                    const value = buf.subarray(0, expectingLiteral.bytes).toString("utf8");
                    buf = buf.subarray(expectingLiteral.bytes);
                    expectingLiteral.parts.push(value);
                    const pending = expectingLiteral;
                    expectingLiteral = null;
                    const crlf = buf.indexOf("\r\n");
                    if (crlf < 0) {
                      buf = Buffer.concat([
                        Buffer.from(
                          `__CONT__ ${pending.tag} ${pending.verb} ${JSON.stringify(pending.parts)}`,
                        ),
                        buf,
                      ]);
                      return;
                    }
                    const tail = buf.subarray(0, crlf).toString("latin1");
                    buf = buf.subarray(crlf + 2);
                    const nextLit = /\{(\d+)\}$/.exec(tail);
                    if (nextLit) {
                      expectingLiteral = {
                        bytes: Number.parseInt(nextLit[1]!, 10),
                        parts: pending.parts,
                        tag: pending.tag,
                        verb: pending.verb,
                      };
                      socket.write("+ Ready for literal\r\n");
                      continue;
                    }
                    handleCommand(pending.tag, pending.verb, pending.parts);
                    continue;
                  }
                  const crlf = buf.indexOf("\r\n");
                  if (crlf < 0) return;
                  const line = buf.subarray(0, crlf).toString("latin1");
                  buf = buf.subarray(crlf + 2);
                  const contMatch = /^__CONT__ (\S+) (LOGIN|EXAMINE) (\[.*?\])(.*)$/.exec(line);
                  if (contMatch) {
                    const parts = JSON.parse(contMatch[3]!) as string[];
                    const nextLit = /\{(\d+)\}$/.exec(contMatch[4]!);
                    if (nextLit) {
                      expectingLiteral = {
                        bytes: Number.parseInt(nextLit[1]!, 10),
                        parts,
                        tag: contMatch[1]!,
                        verb: contMatch[2]!,
                      };
                      socket.write("+ Ready for literal\r\n");
                      continue;
                    }
                    handleCommand(contMatch[1]!, contMatch[2]!, parts);
                    continue;
                  }
                  const match = /^(\S+)\s+(UID SEARCH|UID FETCH|LOGIN|EXAMINE|LOGOUT)(.*)$/i.exec(
                    line,
                  );
                  if (!match) continue;
                  const tag = match[1]!;
                  const verb = match[2]!.toUpperCase();
                  const rest = match[3]!.trim();
                  const litMatch = /\{(\d+)\}$/.exec(rest);
                  if (litMatch) {
                    expectingLiteral = {
                      bytes: Number.parseInt(litMatch[1]!, 10),
                      parts: [],
                      tag,
                      verb,
                    };
                    socket.write("+ Ready for literal\r\n");
                    continue;
                  }
                  handleCommand(tag, verb, rest ? [rest] : []);
                }
              };

              socket.on("data", (chunk: Buffer) => {
                buf = Buffer.concat([buf, chunk]);
                process();
              });
            });
            await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
            return srv;
          }),
          (srv) => Effect.promise(() => new Promise<void>((resolve) => srv.close(() => resolve()))),
        );

        const { port } = server.address() as NodeNet.AddressInfo;
        const result = yield* readEmailOtp({
          imap: { host: "127.0.0.1", port, entry: "Email/Agent", mailbox: "INBOX" },
          policy: {
            from: "no-reply@login.example.org",
            to: "agent+staging@my.test",
            subjectContains: "login code",
            codeLength: 6,
            maxAgeSeconds: 300,
          },
          username: "agent@my.test",
          password: Redacted.make('p"ass\\word'),
          nowMs: NOW,
          tlsOptions: { ca: TEST_CERT },
        });
        assert.isDefined(result);
        assert.strictEqual(Redacted.value(result), "619402");
        assert.isTrue(observedCommands.some((cmd) => cmd.startsWith("EXAMINE INBOX")));
        assert.isFalse(observedCommands.some((cmd) => cmd.startsWith("SELECT")));

        // Untrusted cert must fail closed when CA is not trusted.
        const rejected = yield* readEmailOtp({
          imap: { host: "127.0.0.1", port, entry: "Email/Agent", mailbox: "INBOX" },
          policy: { from: "no-reply@login.example.org" },
          username: "agent@my.test",
          password: Redacted.make('p"ass\\word'),
          nowMs: NOW,
        });
        assert.isUndefined(rejected);
      }),
    ),
  );
});

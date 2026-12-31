// FORK:BEGIN pip
import { ORCHESTRATION_V2_WS_METHODS as rpc, type ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { request } from "../rpc/client.ts";

// Require a named recipient. An idle run or a generic "waiting for a reply" isn't evidence.
const recipient = /(@[\w-]+(?:\.[\w-]+)*|[A-Z][\p{L}'’-]+(?: [A-Z][\p{L}'’-]+)?)/u.source;
const waiting = new RegExp(
  /\b(?:[Ww]aiting (?:on|for)|[Aa]waiting) (?:a |an |the )?(?:(?:reply|response|approval|confirmation|feedback|answer|update) from )?/
    .source +
    recipient +
    /(?=['’]s\b| to | for | on |[.,:!?]|$)/.source,
  "u",
);
const lowercaseRequest =
  /\b(?:waiting (?:on|for)|awaiting|(?:i|we) asked) ([a-z]{2,})(?= to (?:reply|respond|confirm|approve|review|send|check|answer)\b|['’]s (?:reply|response|approval)\b)/i;
const asked = new RegExp(
  /\b(?:I|[Ww]e)(?:'ve|’ve| have)? (?:just )?asked /.source +
    recipient +
    /(?= (?:to|for|whether|if) )/.source,
  "u",
);
const answered = new RegExp(
  recipient +
    / (?:has |already |just )*(?:replied|responded|answered|approved|confirmed|declined|sent|got back)\b/
      .source,
  "u",
);

export function pendingReplies(
  messages: readonly { text: string; role: string; streaming: boolean }[],
) {
  const pending = new Map<string, { name: string; evidence: string }>();
  for (const message of messages) {
    if (message.streaming || message.role === "system") continue;
    const prose = message.text.replace(/```[\s\S]*?(?:```|$)/g, "").replace(/\*\*/g, "");
    for (const line of prose.split(/\n|(?<=[.!?])\s+|;\s+/)) {
      const sentence = line.trim();
      if (!sentence || sentence.startsWith(">") || sentence.endsWith("?")) continue;
      const match =
        waiting.exec(sentence) ?? asked.exec(sentence) ?? lowercaseRequest.exec(sentence);
      const name = match?.[1]?.replace(/['’]s$/, "");
      if (
        match &&
        name &&
        !/^(?:I|You|Me|The|Someone|Others|Them|Him|Her|Anyone|Us|It|They|People|Everyone|Pip|T3|CI|GitHub|Beta|Dev|Codex|Claude|ChatGPT|OpenAI|Parley|Mac)$/i.test(
          name,
        )
      ) {
        const key = name.toLowerCase().replace(/^@/, "");
        if (/\b(?:no longer|stopped|not|aren't|isn't) waiting/i.test(sentence)) pending.delete(key);
        else if (
          !/\b(?:if|example|suppose|was|were|would|could|might|instead of|avoid)\b/i.test(
            sentence.slice(0, match.index),
          )
        ) {
          pending.set(key, {
            name,
            evidence: sentence.slice(Math.max(0, match.index - 40), match.index + 155),
          });
        }
      }
      // A conditional or a request to check for a reply is not evidence of one.
      const response = answered.exec(sentence);
      if (
        response &&
        (/\bif at all(?=\s*(?:\p{P}|$))/iu.test(
          sentence
            .slice(response.index + response[0].length)
            .replace(/[*_~`]+(?=\p{L})/gu, "")
            .split(/\b(?:and|but|then)\b/i, 1)[0] ?? "",
        ) ||
          /\b(?:if|whether|unless|suppose|assuming|not yet)\b/i.test(
            sentence.slice(0, response.index + response[0].length),
          ))
      )
        continue;
      const reply = response?.[1];
      if (reply) pending.delete(reply.toLowerCase().replace(/^@/, ""));
      const plainReply =
        /^([a-z]+) (?:has )?(?:replied|responded|approved|confirmed|answered)\b/.exec(sentence);
      if (plainReply) pending.delete(plainReply[1]!);
      if (/^(?:I |We )?(?:heard back|got (?:a |an )?(?:reply|response)) from /i.test(sentence)) {
        const from = new RegExp("from " + recipient, "u").exec(sentence)?.[1];
        if (from) pending.delete(from.toLowerCase().replace(/^@/, ""));
      }
    }
  }
  return [...pending.values()];
}

export const readPipReplies = Effect.fn("pip.readReplies")(function* (ids: readonly ThreadId[]) {
  const visible = new Set(ids);
  const candidates = new Set<ThreadId>();
  const fallback = new Set<ThreadId>();
  let truncated = false;
  for (const query of ["waiting", "awaiting", "asked"]) {
    const result = yield* request(rpc.searchThreads, { query, limit: 50 });
    if (result.matches.length === 50) truncated = true;
    for (const m of result.matches) {
      if (!visible.has(m.threadId)) continue;
      fallback.add(m.threadId);
      const snippet = m.snippet.replace(/\*\*/g, "");
      if (waiting.test(snippet) || asked.test(snippet) || lowercaseRequest.test(snippet))
        candidates.add(m.threadId);
    }
  }
  const results = [];
  // Search returns a single snippet per thread. Prefer strong evidence but check other hits too.
  const ranked = [
    ...ids.filter((id) => candidates.has(id)),
    ...ids.filter((id) => fallback.has(id) && !candidates.has(id)),
  ];
  let incomplete = truncated || ranked.length > 8;
  for (const threadId of ranked.slice(0, 8)) {
    const result = yield* Effect.option(
      request(rpc.getThreadProjection, {
        threadId,
        fields: ["messages"],
        acceptPrunedOffWindowMessages: true,
        omitCheckpointFiles: true,
      }),
    );
    if (result._tag === "None") {
      incomplete = true;
      continue;
    }
    for (const reply of pendingReplies(result.value.messages)) results.push({ threadId, ...reply });
  }
  return { results, incomplete };
});
// FORK:END pip

import { expect, it } from "vite-plus/test";
import { pendingReplies } from "./pipReplies.ts";

const names = (...lines: string[]) =>
  pendingReplies(lines.map((text) => ({ role: "assistant", streaming: false, text }))).map(
    (r) => r.name,
  );

it("retains each named request until that person answers", () => {
  expect(
    names("Waiting on **Hana** to review the draft. We asked @sal to confirm.", "Hana replied."),
  ).toEqual(["@sal"]);
  expect(names("Awaiting Omar’s reply.")).toEqual(["Omar"]);
  expect(names("waiting for hamza to reply")).toEqual(["hamza"]);
  expect(names("waiting for hamza to reply", "hamza replied.")).toEqual([]);
  expect(names("Awaiting Omar’s reply.", "Omar has responded.")).toEqual([]);
  expect(names("I am waiting for a response from Ana Lee.", "I heard back from Ana Lee.")).toEqual(
    [],
  );
  expect(names("Waiting for Sam to reply.", "No longer waiting for Sam.")).toEqual([]);
});
it("ignores runtime waits, questions, examples, and unnamed requests", () => {
  expect(
    names(
      "Waiting on CI. Waiting for a reply. Are we waiting on Hana?",
      "If waiting for Omar to respond, check the inbox.",
      "> Waiting on Sam.",
    ),
  ).toEqual([]);
});

it("shows the source sentence and ignores unfinished answers", () => {
  const text = "Waiting on Hana to review the draft.";
  expect(
    pendingReplies([
      { role: "user", text, streaming: false },
      { role: "assistant", text: "Hana replied", streaming: true },
    ]),
  ).toEqual([{ name: "Hana", evidence: text }]);
});

it("does not mistake a request to check for a reply for evidence of one", () => {
  expect(names("Waiting on Hana.", "Check if Hana replied, then update me.")).toEqual(["Hana"]);
  expect(names("Waiting on Hana.", "Hana replied and asked whether we can ship.")).toEqual([]);
  expect(names("Waiting on Hana.", "Hana replied, if at all, by email.")).toEqual(["Hana"]);
  expect(names("Waiting on Hana.", "Hana replied by email, if at all.")).toEqual(["Hana"]);
  expect(names("Waiting on Hana.", "Hana replied (if at all) by email.")).toEqual(["Hana"]);
  expect(
    names("Waiting on Hana.", "Hana replied and asked us to call if at all possible."),
  ).toEqual([]);
  expect(names("Waiting on Hana.", "Hana replied asking us to call if at all possible.")).toEqual(
    [],
  );
  expect(names("Waiting on Hana.", "Hana replied, if at all…")).toEqual(["Hana"]);
  expect(names("Waiting on Hana.", "Hana replied asking us to call _if at all_ possible.")).toEqual(
    [],
  );
  for (const word of ["*possible*", "_possible_"]) {
    expect(names("Waiting on Hana.", `Hana replied asking us to call if at all ${word}.`)).toEqual(
      [],
    );
  }
  expect(names("Waiting on Hana.", "Please check whether Hana replied.")).toEqual(["Hana"]);
});

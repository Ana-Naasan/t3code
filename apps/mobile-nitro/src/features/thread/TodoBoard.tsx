import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { appAtomRegistry } from "../../state/registry.ts";
import { serverEnvironment, useEnvironmentScope } from "../../state/server.ts";
import { threadEnvironment } from "../../state/threads.ts";
import { useMessages } from "../../i18n/messages.ts";
import { msg } from "gt-i18n";
import { ScrollView, ScrollViewContent, Text, View } from "nitro-ui-renderer";
import { Pressable } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";
import { alert } from "../../ui/uikit.ts";
import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ProjectId,
  type ThreadId,
  type TodoItem,
} from "@t3tools/contracts";
import { atomCommandFailureMessage } from "@t3tools/client-runtime/state/runtime";
import { useState } from "react";

export function TodoBoard({
  environmentId,
  projectId,
  visit,
}: {
  environmentId: EnvironmentId;
  projectId: ProjectId;
  visit: (id: ThreadId) => void;
}) {
  const m = useMessages();
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState(false);
  const [busy, setBusy] = useState(false);
  const permitted = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const result = useAtomValue(serverEnvironment.todosLive({ environmentId, input: { projectId } }));
  const items = AsyncResult.getOrElse(result, () => null)?.items;
  const theme = useTheme();
  const send = (target: {
    environmentId: EnvironmentId;
    input: { source: "mobile"; item: TodoItem; config: NonNullable<typeof config> };
  }) =>
    runAtomCommand(appAtomRegistry, threadEnvironment.startTodo, target, { reportFailure: false });
  const change = (item: TodoItem) =>
    runAtomCommand(appAtomRegistry, serverEnvironment.updateTodo, {
      environmentId,
      input: {
        projectId,
        id: item.id,
        generation: item.generation ?? 0,
        status: history ? "open" : "done",
      },
    });

  if (!items?.length) return null;
  const count = items.filter((item) => item.status === "open").length;
  async function start(item: TodoItem) {
    if (!config || busy) return;
    setBusy(true);
    const launch = await send({ environmentId, input: { source: "mobile", item, config } });
    setBusy(false);
    if (launch._tag === "Failure") {
      alert(m(msg("Could not start thread")), atomCommandFailureMessage(launch, m));
      return;
    }
    if (!launch.value.recorded) alert(m(msg("Thread started, but the to-do is still open.")), "");
    visit(launch.value.threadId);
  }
  function action(label: string, onPress: () => void) {
    return (
      <Pressable
        disabled={busy}
        onPress={onPress}
        layout={{ minHeight: 44, justifyContent: "center" }}
      >
        <Text fontSize={14} color={theme.primaryText}>
          {label}
        </Text>
      </Pressable>
    );
  }
  return (
    <View layout={{ paddingLeft: 16, paddingRight: 16 }}>
      <View
        layout={{ flexDirection: "row", justifyContent: "flex-end", gap: 12, flexWrap: "wrap" }}
      >
        {open &&
          action(history ? m(msg("Open items")) : m(msg("History")), () => setHistory(!history))}
        {action(open ? m(msg("Close")) : m(msg("To-do")) + " · " + count, () => setOpen(!open))}
      </View>
      {open && (
        <ScrollView layout={{ flex: 0, maxHeight: 220 }} isNestedScrollingEnabled>
          <ScrollViewContent>
            {items
              .filter((item) => (item.status !== "open") === history)
              .map((item) => (
                <View key={item.id}>
                  <Text fontSize={15} fontWeight="medium" color={theme.foreground}>
                    {item.title}
                  </Text>
                  <Text fontSize={14} color={theme.secondary}>
                    {item.context}
                  </Text>
                  <View
                    layout={{
                      flexDirection: "row",
                      justifyContent: "flex-end",
                      gap: 12,
                      flexWrap: "wrap",
                    }}
                  >
                    {permitted &&
                      !history &&
                      action(m(msg("Start thread")), () => void start(item))}
                    {item.threadId && action(m(msg("Open thread")), () => visit(item.threadId!))}
                    {permitted &&
                      !item.claimed &&
                      action(history ? m(msg("Reopen")) : m(msg("Done")), () => void change(item))}
                    {action(m(msg("Source")), () => visit(item.source))}
                  </View>
                </View>
              ))}
          </ScrollViewContent>
        </ScrollView>
      )}
    </View>
  );
}

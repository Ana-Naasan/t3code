import { useAtomCommand } from "../../state/use-atom-command";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { msg, useMessages } from "gt-react-native";
import { Pressable, ScrollView, View } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";
import { alert } from "../../components/ui/Dialog";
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
  const send = useAtomCommand(threadEnvironment.startTodo, { reportFailure: false });
  const update = useAtomCommand(serverEnvironment.updateTodo);
  const change = (item: TodoItem) =>
    update({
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
      <Pressable disabled={busy} onPress={onPress} className="min-h-[44px] justify-center">
        <Text className="text-sm text-primary-text">{label}</Text>
      </Pressable>
    );
  }
  return (
    <View className="px-4">
      <View className="flex-row flex-wrap justify-end gap-3">
        {open &&
          action(history ? m(msg("Open items")) : m(msg("History")), () => setHistory(!history))}
        {action(open ? m(msg("Close")) : m(msg("To-do")) + " · " + count, () => setOpen(!open))}
      </View>
      {open && (
        <ScrollView className="max-h-56" nestedScrollEnabled>
          {items
            .filter((item) => (item.status !== "open") === history)
            .map((item) => (
              <View key={item.id}>
                <Text className="font-t3-medium">{item.title}</Text>
                <Text className="text-sm">{item.context}</Text>
                <View className="flex-row flex-wrap justify-end gap-3">
                  {permitted && !history && action(m(msg("Start thread")), () => void start(item))}
                  {item.threadId && action(m(msg("Open thread")), () => visit(item.threadId!))}
                  {permitted &&
                    !item.claimed &&
                    action(history ? m(msg("Reopen")) : m(msg("Done")), () => void change(item))}
                  {action(m(msg("Source")), () => visit(item.source))}
                </View>
              </View>
            ))}
        </ScrollView>
      )}
    </View>
  );
}

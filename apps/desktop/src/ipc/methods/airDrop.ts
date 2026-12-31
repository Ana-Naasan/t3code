import { DesktopAirDropCommand, DesktopAirDropState } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { app, webContents } from "electron";

import { AirDropReceiver } from "../../airDrop/AirDropReceiver.ts";
import { DesktopEnvironment } from "../../app/DesktopEnvironment.ts";
import * as DesktopIpc from "../DesktopIpc.ts";
import * as Channels from "../channels.ts";

class AirDropError extends Schema.TaggedError<AirDropError>()("AirDropError", {
  cause: Schema.Defect(),
}) {}

export const installAirDrop = Effect.fn("desktop.airDrop.install")(function* () {
  const { platform } = yield* DesktopEnvironment;
  if (platform !== "darwin") return;
  const ipc = yield* DesktopIpc.DesktopIpc;
  let owner: number | undefined;
  const receiver = yield* Effect.acquireRelease(
    Effect.sync(
      () =>
        new AirDropReceiver(app.getPath("downloads"), (state) => {
          if (owner !== undefined)
            webContents.fromId(owner)?.send(Channels.AIR_DROP_STATE_CHANNEL, state);
        }),
    ),
    (receiver) => Effect.sync(() => receiver.dispose()),
  );
  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: Channels.AIR_DROP_COMMAND_CHANNEL,
      payload: DesktopAirDropCommand,
      result: DesktopAirDropState,
      handler: Effect.fn("desktop.airDrop.command")(function* (command, event) {
        if (!event) return yield* new AirDropError({ cause: "Missing app window" });
        if (command.action === "start") {
          // Notify the previous renderer before routing events to the new owner.
          const previous = receiver.state().sessionId;
          if (previous !== null && owner !== event.sender.id) receiver.stop(previous);
          owner = event.sender.id;
          return yield* Effect.tryPromise({
            try: () => receiver.start(command.sessionId),
            catch: (cause) => new AirDropError({ cause }),
          });
        }
        if (owner !== event.sender.id)
          return yield* new AirDropError({ cause: "Different app window" });
        return command.action === "stop"
          ? receiver.stop(command.sessionId)
          : receiver.acknowledge(command.sessionId, command.id);
      }),
    }),
  );
  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: Channels.AIR_DROP_READ_CHANNEL,
      payload: Schema.Struct({ sessionId: Schema.String, id: Schema.String }),
      result: Schema.Uint8Array,
      handler: Effect.fn("desktop.airDrop.read")(function* (input, event) {
        if (!event || event.sender.id !== owner)
          return yield* new AirDropError({ cause: "Different app window" });
        return yield* Effect.tryPromise({
          try: () => receiver.read(input.sessionId, input.id),
          catch: (cause) => new AirDropError({ cause }),
        });
      }),
    }),
  );
});

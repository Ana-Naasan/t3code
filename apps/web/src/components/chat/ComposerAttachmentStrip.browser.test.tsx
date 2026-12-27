import { useAirDrop } from "./useAirDrop";
import { setForkTweakEnabled, resetForkTweak } from "~/fork-tweaks/store";
import { EnvironmentId, type DesktopAirDropState, type DesktopBridge } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";

import { act, render, stubGlobal } from "../../../test/render";
import type { ComposerFileAttachment } from "../../composerDraftStore";
import { DraftId } from "../../composerDraftStore";
import { ComposerAttachButton, ComposerAttachmentFileList } from "./ComposerAttachmentStrip";

it("lays a right-to-left attached file name out right to left", async () => {
  const name = "تقرير المبيعات للربع الأول من السنة المالية الحالية.pdf";
  const file = {
    type: "file",
    id: "file-1",
    name,
    mimeType: "application/pdf",
    sizeBytes: 5,
    file: new File(["%PDF-"], name, { type: "application/pdf" }),
  } satisfies ComposerFileAttachment;
  await using screen = await render(
    <ComposerAttachmentFileList
      files={[file]}
      resolvedTheme="light"
      supportsAttachmentUploads={false}
      maxFileAttachmentBytes={null}
      fileStagingLimit={null}
      environmentId={EnvironmentId.make("environment")}
      attachmentDraftTarget={DraftId.make("draft")}
      canOperateThread
      onPreviewFile={() => {}}
      onRemoveFile={() => {}}
    />,
  );
  await expect.element(screen.getByText(name, { exact: true })).toHaveAttribute("dir", "rtl");
});

// FORK:BEGIN air-drop
function AirDropHarness(props: {
  targetKey: string;
  stage: (files: File[]) => Promise<{ staged: number }>;
}) {
  const airDrop = useAirDrop({ ...props, available: true });
  return (
    <ComposerAttachButton
      onOpenPicker={() => {}}
      airDrop={airDrop.available ? airDrop : undefined}
    />
  );
}

it("receives once and cancels a pending AirDrop read on draft switches or disabling the tweak", async () => {
  let state: DesktopAirDropState = { sessionId: null, expiresAt: null, files: [], error: null };
  let receive: ((state: DesktopAirDropState) => void) | undefined;
  const read = vi.fn(async () => new TextEncoder().encode("received file"));
  const command = vi.fn<NonNullable<DesktopBridge["airDrop"]>["command"]>(async (input) => {
    if (input.action === "start") state = { ...state, sessionId: input.sessionId };
    if (input.action === "stop" && input.sessionId === state.sessionId)
      state = { ...state, sessionId: null, files: [] };
    if (input.action === "acknowledge")
      state = { ...state, files: state.files.filter((file) => file.id !== input.id) };
    receive?.(state);
    return state;
  });
  using _bridge = stubGlobal("desktopBridge", {
    airDrop: {
      command,
      read,
      onChange: (listener: (state: DesktopAirDropState) => void) => {
        receive = listener;
        return () => {
          receive = undefined;
        };
      },
    },
  });
  const stage = vi.fn(async (_files: File[]) => ({ staged: 1 }));
  setForkTweakEnabled("air-drop", true);
  try {
    await using screen = await render(<AirDropHarness targetKey="first" stage={stage} />);
    await screen.getByRole("button", { name: "Attach", exact: true }).click();
    await screen.getByRole("menuitem", { name: "Receive AirDrop…" }).click();
    await act(() => {
      state = { ...state, files: [{ id: "one", name: "received.txt", sizeBytes: 13 }] };
      receive?.(state);
      receive?.(state);
    });
    await vi.waitFor(() => expect(stage).toHaveBeenCalledTimes(1));
    expect(await stage.mock.calls[0]![0][0]!.text()).toBe("received file");
    await vi.waitFor(() => expect(state.files).toHaveLength(0));
    const pendingRead = Promise.withResolvers<Uint8Array<ArrayBuffer>>();
    read.mockImplementationOnce(() => pendingRead.promise);
    await act(() => {
      state = { ...state, files: [{ id: "two", name: "late.txt", sizeBytes: 4 }] };
      receive?.(state);
    });
    await screen.rerender(<AirDropHarness targetKey="second" stage={stage} />);
    await act(() => pendingRead.resolve(new TextEncoder().encode("late")));
    expect(stage).toHaveBeenCalledTimes(1);
    expect(state.sessionId).toBeNull();
    await screen.getByRole("button", { name: "Attach", exact: true }).click();
    await screen.getByRole("menuitem", { name: "Receive AirDrop…" }).click();
    await act(() => setForkTweakEnabled("air-drop", false));
    await expect
      .element(screen.getByRole("button", { name: "Attach files", exact: true }))
      .toBeVisible();
    expect(state.sessionId).toBeNull();
  } finally {
    resetForkTweak("air-drop");
  }
});
// FORK:END air-drop

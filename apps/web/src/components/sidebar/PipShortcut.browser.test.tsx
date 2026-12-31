import { EnvironmentId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { SidebarProvider } from "../ui/sidebar";
import { PipShortcut } from "./PipShortcut";

const session = vi.hoisted(() => ({ operate: false, launch: vi.fn() }));
vi.mock(import("~/hooks/useOpenPip"), () => ({
  useOpenPip: () => (session.operate ? { active: false, launch: session.launch } : null),
}));
vi.mock(import("~/state/environments"), async (original) => ({
  ...(await original()),
  useConnectedEnvironmentIds: () => [EnvironmentId.make("reader")],
  usePrimaryEnvironmentId: () => EnvironmentId.make("reader"),
}));
vi.mock(import("~/state/entities"), async (original) => ({
  ...(await original()),
  useVisibleThreadShells: () => [],
}));

it("keeps the dashboard available without exposing launch controls to a reader", async () => {
  session.operate = false;
  await using screen = await render(
    <SidebarProvider>
      <PipShortcut />
    </SidebarProvider>,
  );
  await screen.getByRole("button", { name: /Pip All projects/ }).click();
  const dialog = page.getByRole("dialog");
  await expect.element(dialog).toBeVisible();
  await expect.element(dialog.getByText("Waiting on others")).toBeVisible();
  await expect.element(dialog.getByRole("button", { name: "Ask Pip" })).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  expect(session.launch).not.toHaveBeenCalled();
});

it("opens the dashboard without starting work and launches only on explicit action", async () => {
  session.operate = true;
  session.launch.mockClear();
  await using screen = await render(
    <SidebarProvider>
      <PipShortcut />
    </SidebarProvider>,
  );
  await screen.getByRole("button", { name: /Pip All projects/ }).click();
  const dialog = page.getByRole("dialog");
  await expect.element(dialog).toBeVisible();
  expect(session.launch).not.toHaveBeenCalled();
  await dialog.getByRole("button", { name: "Ask Pip" }).click();
  expect(session.launch).toHaveBeenCalledExactlyOnceWith(false);
  await expect.element(dialog).not.toBeInTheDocument();
});

import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { SidebarProvider } from "../ui/sidebar";
import { PipLauncher } from "./PipShortcut";

it("keeps the dashboard available without exposing launch controls to a reader", async () => {
  await using screen = await render(
    <SidebarProvider>
      <PipLauncher pip={null} />
    </SidebarProvider>,
  );
  await screen.getByRole("button", { name: /Pip All projects/ }).click();
  const dialog = page.getByRole("dialog");
  await expect.element(dialog).toBeVisible();
  await expect.element(dialog.getByText("Waiting on others")).toBeVisible();
  await expect.element(dialog.getByRole("button", { name: "Ask Pip" })).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
});

it("opens the dashboard without starting work and launches only on explicit action", async () => {
  const width = window.innerWidth;
  const height = window.innerHeight;
  await page.viewport(360, 640);
  await using _viewport = { [Symbol.asyncDispose]: () => page.viewport(width, height) };
  const launch = vi.fn(async () => {});
  await using screen = await render(
    <SidebarProvider>
      <PipLauncher pip={{ active: false, launch }} />
    </SidebarProvider>,
  );
  await screen.getByRole("button", { name: /Pip All projects/ }).click();
  const dialog = page.getByRole("dialog");
  await expect.element(dialog).toBeVisible();
  expect(launch).not.toHaveBeenCalled();
  const action = dialog.getByRole("button", { name: "Ask Pip" });
  await expect.element(action).toBeVisible();
  const bounds = action.element().getBoundingClientRect();
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(window.innerWidth);
  expect(dialog.element().scrollWidth).toBeLessThanOrEqual(dialog.element().clientWidth);
  await action.click();
  expect(launch).toHaveBeenCalledExactlyOnceWith(false);
  await expect.element(dialog).not.toBeInTheDocument();
});

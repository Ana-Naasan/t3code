// oxlint-disable effecttsgo/node-builtin-import -- exercises the native file intake boundary using real files and macOS metadata.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeChildProcess from "node:child_process";
import * as NodeUtil from "node:util";
import { expect, it, vi } from "vite-plus/test";
import { AirDropReceiver } from "./AirDropReceiver.ts";

const execFile = NodeUtil.promisify(NodeChildProcess.execFile);
const mark = (file: string) =>
  execFile("/usr/bin/xattr", [
    "-w",
    "com.apple.quarantine",
    "0081;00000000;sharingd;fixture",
    file,
  ]);

// oxlint-disable-next-line t3code/no-global-process-runtime -- this fixture requires the host macOS xattr command.
it.runIf(NodeOS.platform() === "darwin")(
  "only receives new stable AirDrop files and refuses changed files and expired sessions",
  async () => {
    const directory = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3-airdrop-"));
    const receiver = new AirDropReceiver(directory, () => {});
    vi.useFakeTimers();
    try {
      const old = NodePath.join(directory, "old.txt");
      await NodeFSP.writeFile(old, "old");
      await mark(old);
      await receiver.start("first");
      await NodeFSP.writeFile(NodePath.join(directory, "browser.txt"), "unrelated");
      await NodeFSP.symlink(old, NodePath.join(directory, "link.txt"));
      const received = NodePath.join(directory, "received.txt");
      await NodeFSP.writeFile(received, "received");
      await mark(received);
      await receiver.scan();
      expect(receiver.state().files).toHaveLength(0);
      await receiver.scan();
      const files = receiver.state().files;
      expect(files.map((file) => file.name)).toEqual(["received.txt"]);
      const id = files[0]!.id;
      expect(new TextDecoder().decode(await receiver.read("first", id))).toBe("received");
      await receiver.scan();
      expect(receiver.state().files).toHaveLength(1);
      await expect(receiver.read("other", id)).rejects.toThrow();
      await NodeFSP.writeFile(received, "changed contents");
      await expect(receiver.read("first", id)).rejects.toThrow();
      await NodeFSP.unlink(received);
      await NodeFSP.symlink(old, received);
      await expect(receiver.read("first", id)).rejects.toThrow();
      receiver.acknowledge("first", id);
      expect(receiver.state().files).toHaveLength(0);
      await receiver.start("second");
      receiver.stop("first");
      expect(receiver.state().sessionId).toBe("second");
      await vi.advanceTimersByTimeAsync(120_000);
      expect(receiver.state().sessionId).toBeNull();
      await expect(receiver.read("second", id)).rejects.toThrow();
    } finally {
      receiver.dispose();
      vi.useRealTimers();
      await NodeFSP.rm(directory, { recursive: true, force: true });
    }
  },
);

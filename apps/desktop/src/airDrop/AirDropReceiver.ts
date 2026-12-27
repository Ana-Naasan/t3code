// oxlint-disable effecttsgo/node-builtin-import -- macOS file intake uses O_NOFOLLOW, inode checks, xattr and an fs.watch lifetime at the Node adapter boundary.
// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date -- the bounded native watcher owns and cancels its timers outside the Effect runtime.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import {
  PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
  type DesktopAirDropState,
} from "@t3tools/contracts";

const execFileAsync = NodeUtil.promisify(NodeChildProcess.execFile);
const signature = (stat: NodeFS.Stats) => `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}`;
const identity = (stat: NodeFS.Stats) => `${stat.dev}:${stat.ino}`;

// sharingd's quarantine marker is a macOS implementation detail, not an AirDrop API.
export async function isAirDropFile(path: string): Promise<boolean> {
  const result = await execFileAsync("/usr/bin/xattr", ["-p", "com.apple.quarantine", path], {
    timeout: 2_000,
    maxBuffer: 4096,
  }).catch(() => null);
  return result?.stdout.trim().split(";")[2] === "sharingd";
}

export class AirDropReceiver {
  private watcher: NodeFS.FSWatcher | undefined;
  private deadline: ReturnType<typeof setTimeout> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private session: string | null = null;
  private expiresAt: number | null = null;
  private generation = 0;
  private initial = new Set<string>();
  private delivered = new Set<string>();
  private candidates = new Map<string, { version: string; attempts: number }>();
  private pending = new Map<
    string,
    { path: string; version: string; name: string; sizeBytes: number }
  >();
  private error: DesktopAirDropState["error"] = null;
  private scanning = false;

  private readonly directory: string;
  private readonly changed: (state: DesktopAirDropState) => void;
  private receivedCount = 0;

  constructor(directory: string, changed: (state: DesktopAirDropState) => void) {
    this.directory = directory;
    this.changed = changed;
  }

  state(): DesktopAirDropState {
    return {
      sessionId: this.session,
      expiresAt: this.expiresAt,
      files: Array.from(this.pending, ([id, file]) => ({
        id,
        name: file.name,
        sizeBytes: file.sizeBytes,
      })),
      error: this.error,
    };
  }

  async start(sessionId: string): Promise<DesktopAirDropState> {
    this.dispose();
    const generation = this.generation;
    const entries = await NodeFSP.readdir(this.directory);
    const stats = await Promise.all(
      entries.map((name) => NodeFSP.lstat(NodePath.join(this.directory, name)).catch(() => null)),
    );
    if (generation !== this.generation) return this.state();
    this.initial = new Set(entries);
    this.delivered = new Set(stats.filter((stat) => stat !== null).map(identity));
    this.session = sessionId;
    this.expiresAt = Date.now() + 120_000;
    this.watcher = NodeFS.watch(this.directory, { persistent: false }, () => this.schedule());
    this.watcher.on("error", () => this.fail("unavailable"));
    this.deadline = setTimeout(() => this.stop(sessionId), 120_000);
    this.changed(this.state());
    return this.state();
  }

  stop(sessionId: string): DesktopAirDropState {
    if (sessionId !== this.session) return this.state();
    this.dispose();
    this.changed(this.state());
    return this.state();
  }

  dispose(): void {
    this.generation++;
    this.watcher?.close();
    this.watcher = undefined;
    clearTimeout(this.deadline);
    clearTimeout(this.retry);
    this.retry = undefined;
    this.session = null;
    this.expiresAt = null;
    this.receivedCount = 0;
    this.error = null;
    this.pending.clear();
    this.candidates.clear();
  }

  private fail(error: NonNullable<DesktopAirDropState["error"]>): void {
    this.dispose();
    this.error = error;
    this.changed(this.state());
  }

  private schedule(): void {
    if (!this.session || this.retry) return;
    const generation = this.generation;
    this.retry = setTimeout(() => {
      this.retry = undefined;
      void this.scan().catch(() => {
        if (generation === this.generation) this.fail("unavailable");
      });
    }, 750);
  }

  async scan(): Promise<void> {
    if (!this.session) return;
    if (this.scanning) {
      this.schedule();
      return;
    }
    this.scanning = true;
    const generation = this.generation;
    try {
      for (const name of await NodeFSP.readdir(this.directory)) {
        if (generation !== this.generation) return;
        if (name.startsWith(".") || this.initial.has(name)) continue;
        const path = NodePath.join(this.directory, name);
        const stat = await NodeFSP.lstat(path).catch(() => null);
        if (generation !== this.generation) return;
        if (!stat?.isFile() || stat.size === 0 || this.delivered.has(identity(stat))) continue;
        const version = signature(stat);
        const prior = this.candidates.get(name);
        this.candidates.set(name, { version, attempts: (prior?.attempts ?? 0) + 1 });
        if (prior?.version !== version) {
          this.schedule();
          continue;
        }
        const received = await isAirDropFile(path);
        if (generation !== this.generation) return;
        if (!received) {
          if ((prior?.attempts ?? 0) < 12) this.schedule();
          continue;
        }
        const after = await NodeFSP.lstat(path).catch(() => null);
        if (generation !== this.generation) return;
        if (!after?.isFile() || signature(after) !== version) {
          this.schedule();
          continue;
        }
        if (stat.size > PROVIDER_SEND_TURN_MAX_FILE_BYTES) return this.fail("too-large");
        if (
          this.receivedCount >= PROVIDER_SEND_TURN_MAX_ATTACHMENTS ||
          this.pending.size >= PROVIDER_SEND_TURN_MAX_ATTACHMENTS
        )
          return this.fail("too-many");
        this.receivedCount++;
        this.delivered.add(identity(stat));
        this.pending.set(NodeCrypto.randomUUID(), { path, version, name, sizeBytes: stat.size });
        this.changed(this.state());
      }
    } finally {
      this.scanning = false;
    }
  }

  async read(sessionId: string, id: string): Promise<Uint8Array> {
    const item = this.session === sessionId ? this.pending.get(id) : undefined;
    if (!item) throw new Error("AirDrop reception ended. Attach the file from Downloads.");
    const file = await NodeFSP.open(
      item.path,
      NodeFS.constants.O_RDONLY | NodeFS.constants.O_NOFOLLOW,
    );
    try {
      const before = await file.stat();
      if (!before.isFile() || signature(before) !== item.version)
        throw new Error("Received file changed.");
      const bytes = new Uint8Array(item.sizeBytes);
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
        if (bytesRead === 0) throw new Error("Received file changed.");
        offset += bytesRead;
      }
      if (signature(await file.stat()) !== item.version || this.session !== sessionId)
        throw new Error("Received file changed or reception ended.");
      return bytes;
    } finally {
      await file.close();
    }
  }

  acknowledge(sessionId: string, id: string): DesktopAirDropState {
    if (this.session === sessionId) this.pending.delete(id);
    this.changed(this.state());
    return this.state();
  }
}

# Private Pip workers

Use a Mac or Linux machine as the controller and add Linux VPS workers without a T3 Connect account. Headscale coordinates WireGuard connections between Tailscale clients. Only controllers can initiate connections to workers, and only on TCP 13773. T3 still requires authentication and enforces the link's approval level.

This is an opt-in deployment. It uses T3's existing peer registry, task history, cancellation and remote delegation. It does not replace T3's database or copy the controller's working tree to workers. The controller and a worker are separate trust roles. Anyone with controller access can reach every worker's T3 port. Use a separate deployment for a different trust group.

## Run the control server once

Use a dedicated public DNS name pointed directly at a host with Docker Compose. Allow TCP 443 for Headscale, automatic TLS certificates and relay traffic, and UDP 3478 for STUN. Keep the name out of HTTP proxies that terminate TLS. Leave management SSH restricted to your operators. The T3 service itself stays on loopback.

Run from this directory on the control host, substituting your DNS name.

```sh
export PIP_CONTROL_HOST=control.example.org
docker compose config --quiet
docker compose up -d --wait
docker compose exec -T headscale headscale health
```

The pinned [Headscale container](https://headscale.net/stable/setup/install/container/) stores the node registry, TLS cache and private keys in the state volume. Back it up encrypted while stopped. Preserve the volume on upgrades. Only the control server needs public inbound ports. The embedded relay handles cases where clients cannot connect directly.

## Enroll each machine once

Install Python 3.10+, the T3 CLI and the Tailscale CLI with its daemon running on each machine. Use fresh clients or dedicated profiles. The helper refuses to replace an active network. On Linux, grant the T3 service user Tailscale operator rights on this dedicated worker if needed. That grants control over local Tailscale configuration. Never run T3 as root.

Create a different short-lived, single-use enrollment key for each machine on the control host. Use the controller tag for the Mac and the worker tag for each VPS. Keep these files outside the checkout and transfer each through a trusted channel to the intended user only.

```sh
umask 077
docker compose exec -T headscale headscale preauthkeys create --tags tag:pip-controller --expiration 10m > "$HOME/controller.key"
docker compose exec -T headscale headscale preauthkeys create --tags tag:pip-worker --expiration 10m > "$HOME/worker.key"
```

On each machine, run just the matching command from this directory. Remove both copies of each key after use.

```sh
python3 workers.py join controller https://control.example.org "$HOME/controller.key"
python3 workers.py join worker https://control.example.org "$HOME/worker.key"
```

On a Mac with a graphical Tailscale client, use a client that supports a custom control server and tagged enrollment. The CLI must be available on PATH. The policy does not grant SSH, DNS management or subnet routing. Keep your existing management SSH route for onboarding.

## Register a worker from the controller

Use a trusted SSH config alias with a verified host key and noninteractive key-based login. The remote shell needs python3, tailscale and t3 on PATH. Start Pip first and check the loopback port. The default here is 3773. The worker's CLI must use the same T3 data directory as the running worker. On the controller, ensure the CLI uses your actual Pip profile, especially for development builds. Set T3CODE_HOME if needed. Check the profile with `t3 environment list` before registering.

```sh
python3 workers.py register swarm --port 3773
python3 workers.py list
```

Registration sends the local helper over SSH to publish only the worker's loopback T3 endpoint via [Tailscale Serve TCP forwarding](https://tailscale.com/docs/reference/tailscale-cli/serve). It checks the worker's public node key, tag, private IPv6 address and T3 environment ID. It passes a two-minute credential from SSH into T3's standard input. No credential appears in command arguments or normal output. The link is one-way with approval required. Repeating registration verifies the existing link. A stale link, a different access level or a conflicting port requires operator review.

If SSH setup is unavailable, run `python3 workers.py publish --port 3773` on the worker. Use the returned URL in T3's **Linked environments** screen on the controller. Use only the bracketed private IPv6 address the helper returns. The HTTP connection is protected by WireGuard and T3 accepts that IPv6 range for peer authentication. Never publish this port to the public internet.

## Use and remove workers

Check that the link reports **reachable** and **approval-required**. Open the repository on each worker and configure the intended provider there. In a controller thread, ask Pip to delegate a small read-only task to the named worker. Check the result and the worker's thread before enabling regular work. For independent changes ask for an isolated worktree. Push or transfer required local changes first. Native links do not chain.

To balance ordinary new threads automatically, connect the desktop client to the desired workers as well, then enable **Settings → Environments → Load balancing** for shared projects. A server-to-server link alone does not connect the desktop client. See [remote access](../../docs/user/remote-access.md).

To retire a worker, use `t3 environment unlink <environment-id>` on the controller and check **Sharing & access → Authorized clients** on the worker, especially if it was offline. Run `tailscale serve --tcp=13773 off` on that worker. Remove its node from Headscale with `headscale nodes delete --identifier <id>` after checking `headscale nodes list`. If registration fails after publishing, the private forward remains until turned off.

## Verify

```sh
python3 -B -m unittest -v
docker compose exec -T headscale headscale policy check --file /etc/headscale/policy.json
```

From the controller, check the worker URL followed by `/.well-known/t3/environment` and compare the ID to the worker's local endpoint. Verify the same request fails from a second worker. Do not send a pairing credential during these checks.

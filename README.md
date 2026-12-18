# OmaDeploy

[Русская версия](README.ru.md)

![OmaDeploy preview showing Dokploy services in the Omarchy bar](preview.webp)

Omarchy 4.5 or 4.6+ bar widget for Dokploy. The popup shows project
and service counts, lets you search by name, project or environment, and can
request a deployment for an application or a Compose stack after confirmation.

The counters reflect Dokploy's last reported service statuses. They describe
Dokploy's deployment state. A successful deploy request means Dokploy accepted
the request. Refresh to check its outcome.

## Install

Requires Omarchy 4.5 or 4.6+, Node.js 22.18+ with built-in TypeScript support and
`secret-tool` with a running Secret Service provider.

Download the versioned archive from the GitHub release. Verify its signed build
provenance with an authenticated [GitHub CLI](https://cli.github.com/) before
installing. From the download directory:

```sh
gh attestation verify omadeploy-1.0.1.tar.gz \
  --repo Al3xanderMakunin/omadeploy \
  --signer-workflow Al3xanderMakunin/omadeploy/.github/workflows/ci.yml \
  --source-ref refs/tags/v1.0.1 \
  --deny-self-hosted-runners &&
tar -xzf omadeploy-1.0.1.tar.gz &&
cd omadeploy-1.0.1 &&
./install.sh
```

The attestation ties the archive to this repository, its release workflow and
the version tag. The `.sha256` file comes from the same build, so it only
detects a corrupted download and does not prove the archive's origin.

From a repository checkout, run `./install.sh` in the project directory.

Run the same installer for updates. It preserves `instance.json`, saved API
keys, and an existing bar position. If the popup still shows the older
interface, run `omarchy restart shell` in an unlocked session. Pass
`--no-enable` to copy the plugin and CLI without changing the bar.

For a fresh Marketplace installation, add the repository through Omarchy,
then run the bundled installer to install the CLI and place the widget:

```sh
omarchy plugin add https://github.com/Al3xanderMakunin/omadeploy.git
"${XDG_CONFIG_HOME:-$HOME/.config}/omarchy/plugins/makunin.omadeploy/install.sh"
```

## Connect Dokploy

Generate an API key in Dokploy under **Settings → Profile → API/CLI Keys**.
In a terminal, pass only your HTTPS origin to the configuration command and
enter the key when Secret Service prompts for it.

```sh
omadeploy configure https://dokploy.example.com
```

The key is stored in Secret Service under the instance origin. The local
`instance.json` stores the HTTPS origin. The widget reads `project.all` once
per minute after connecting. Left click opens the list and right click refreshes
it. Disable the widget to stop polling.

```sh
omarchy plugin disable makunin.omadeploy
```

API reference: [Dokploy REST API](https://docs.dokploy.com/docs/api).

## Developer tools

The **Actions** button opens controls for the selected service. Applications
support deploy, start, stop, restart and runtime logs. Compose stacks support
deploy, start and stop. Each lifecycle action requires confirmation in the
popup. While application logs are open, the popup reloads the last 150 lines
every five seconds.

Use the panel shortcut in Hyprland's personal bindings file. Choose an unused
combination, then reload Hyprland and check its configuration errors.

```lua
o.bind("SUPER + ALT + D", "OmaDeploy", { panel = "makunin.omadeploy" })
```

### CLI

The installer adds `omadeploy` to `~/.local/bin`. That directory must be on
your PATH.

The CLI shares the instance configuration and keyring entry with the widget.

```sh
omadeploy status
omadeploy instances
omadeploy servers
omadeploy projects
omadeploy apps
omadeploy deploy backend
omadeploy start backend
omadeploy stop backend
omadeploy restart backend
omadeploy logs backend -f
omadeploy logs stack -f --container=0123456789ab
```

Inventory and action results are JSON. Log commands return plain text. Use a
service ID if a display name matches multiple services. Lifecycle commands
submit the action immediately from the CLI. Follow mode polls every three
seconds and prints new lines by comparing successive snapshots.

## Monitoring and multiple instances

Run `omadeploy configure https://second.example.com` to add another instance.
Each API key is stored separately in Secret Service. The first configured
instance is the default. The popup offers an instance selector when there are
at least two entries. Use `--instance=https://second.example.com` with CLI
commands to target a different instance.

The **Deployments** tab shows the latest 50 deployment records accessible to
the API key. The **Servers** tab displays server status as reported by Dokploy.
Enable deployment notifications explicitly:

```sh
omadeploy alerts on
omadeploy alerts off
```

With alerts enabled, the widget checks deployment history for the selected
instance during its one-minute refresh. The first successful check establishes
a baseline. Later checks notify about new successful and failed deployments.
SQLite stores the last observed completion timestamp per instance under
`$XDG_STATE_HOME/omadeploy` (default `~/.local/state/omadeploy`).

Server resource metrics require a Dokploy monitoring agent already reachable
over HTTPS through a trusted endpoint. Look up the server ID first and then
register the monitoring origin. Enter the agent's bearer token at the prompt.

```sh
omadeploy servers
omadeploy configure-metrics your-server-id https://metrics.example.com
omadeploy metrics your-server-id
```

The server then has a **Metrics** button in the popup. The plugin reads
`/metrics?limit=1` on demand and never sends the Dokploy API key to that origin.

## Troubleshooting

- If Dokploy denies access, verify the API key and its project, deployment, or
  server permissions. Server access and deploy permission can differ.
- Logs and metrics depend on the installed Dokploy version and the available
  API endpoints. A service with status `done` has a successful deployment
  status. Container health is a separate signal.
- To turn off polling while keeping your configuration, run
  `omarchy plugin disable makunin.omadeploy`.

## Build and release

Run `node dokploy.test.ts` for client tests and `bash scripts/test-package.sh`
to check installation and settings preservation from an extracted archive.
Run `bash scripts/package.sh` to build the archive and checksum under `dist/`.
A tag matching the manifest version triggers CI, attests the archive and creates
a draft release for review in GitHub.


## Removal

Back up `instance.json` from the plugin directory if you want to keep your
instance configuration. Run `omarchy plugin remove makunin.omadeploy` and
remove the `omadeploy` launcher from `~/.local/bin` (or `OMADEPLOY_BIN_DIR`).
Saved API keys can be removed separately through your Secret Service provider.

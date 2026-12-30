# dotpiroam

Independent plugins for Pi Roam 1.10. This is a source collection, not a backup. No accounts, saved profiles, machine definitions or credentials are required to clone it.

## Try one

Review the source first: plugins run with your Pi's privileges. From the checkout, with a default Pi on macOS or Linux:

```sh
root="$HOME/.config/pi/server/default/plugins"
mkdir -p "$root"
name=wein.popout
mkdir "$root/$name" && cp -R "plugins/$name/." "$root/$name/"
```

Apply changes in Pi Roam's Plugins page. Install dependencies if prompted and reload. Change `name` for another plugin. The command avoids merging into existing installations. To undo, turn the plugin off and move its folder out of the plugin directory, then apply again.

| Plugin | What it does | Setup |
|---|---|---|
| wein.popout | Opens widgets in separate windows | Allow pop-ups |
| wein.voice | English and Hebrew dictation | See plugin README for permissions and model downloads |
| wein.machine-marks | Machine icons in Coding and Chat | Optionally set the two machine placeholders in web.tsx |
| wein.tether | SSH reverse-tunnel machine provider | Supply your own tunnel and machines.wein-tether.json per tether-file.ts |

## Reference templates — not drop-in installs

Do not bulk-install `templates/`. Browser and Phone need your own machine and owner IDs in contract.ts and server.ts, plus separate host infrastructure not shipped here. Browser requires isolated container networking, browser packages and verified hashes; Phone requires a signed USB device bridge. Passkeys is an authentication integration, not a standalone login system. Configure your HTTPS relying party and trusted relay, audit its header handling and test recovery on a disposable instance before enabling it. Search for `REPLACE_` and `example.invalid` before use.

### Dockyard with filtered egress

`templates/wein.dockyard` creates Linux ARM64 workspaces on Apple Container. The container starts with `--network none` and `NET_ADMIN` for a guest TUN interface. The guest sends framed IPv4 packets over stdio to a macOS user-space proxy built on gVisor. The proxy allows public TCP/UDP destinations only, rejects local interfaces and reserved ranges, and requires the default gateway on an `en` interface. No private routes or inbound listeners. DNS goes to Cloudflare. VPNs or other route layouts may prevent connectivity. This is not a guarantee of isolation; review before running untrusted code.

On an Apple Silicon Mac with Go (see go.mod), build both helpers from the repository root:

```sh
cd dockyard-net
out="$HOME/.local/share/dockyard-net"
mkdir -p "$out"
go test . && go build -o "$out/relay" . && \
  GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build -o "$out/guest-arm64" ./guest
```

Provide the Apple Container CLI at `~/.local/bin/container` and build a local `dockyard-dev:local` Ubuntu 24.04 image with a `dev` user, home `/home/dev`, writable `/home/dev/workspace` and access to `/dev/net/tun`. Pi must supply the Linux ARM64 pi-env daemon. Copy only `templates/wein.dockyard` into the plugin directory and apply. The supervisor attaches to matching running `dnet-` containers with no network and NET_ADMIN. Use a disposable workspace first: deleting it deletes its container and files.

## Bundled plugins

[bundled.json](bundled.json) lists the 43 Pi Roam plugins used alongside this collection. They ship with Pi Roam; check them in Plugins rather than copying them into your plugins folder. This file is a reference, not an installer. Voice is also available [upstream](https://github.com/yairwein/roam-voice).

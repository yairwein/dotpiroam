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

# Recaptcha Solver Antidetect Browser (Windows)

A desktop manager for isolated browser profiles (like MoreLogin / AdsPower). It does not
contain its own browser engine: it drives the **AliasMode** desktop app through the
AliasMode Local API (`http://127.0.0.1:50400`, docs: https://aliasmode.com/docs/local-api/).
**AliasMode must be installed and running** for profiles to open.

## What it does
- List, search, create, edit, delete profiles (`user/list|create|update|delete`)
- Open / close browsers, live Running/Idle status (`browser/start|stop|active`), bulk open/close
- Per-profile proxy (HTTP/HTTPS/SOCKS5) with a "Check proxy" geo test, saved proxy list
- Groups (`group/list|create`), cookies viewer/export, clear cache, extra launch args
- **Import / export profiles as CSV** (columns: name, group, proxy, proxy_type, platform, tags, notes).
  Export never includes proxy usernames or passwords; cells starting with = + - @ are neutralised.
- **Bulk proxy tools**: paste many proxies at once (duplicates skipped), test them all, and set
  one proxy (or a rotation across several) on the selected profiles.
- **Tags and notes** on profiles, tag filter, bulk tagging.
- **Activity log** of what was done in this app (stored locally, never contains secrets).
- Solver and Extensions pages (settings are saved; no solving service is connected yet)

## Run (Windows)
Option A, ready-made: unzip `win-unpacked` and run `Recaptcha Solver Antidetect Browser.exe`.

Option B, from source (Node 20+):
```
npm ci
npm run dev        # Electron + Vite
npm test           # logic tests (no AliasMode needed)
```
No AliasMode handy? `npm run mock` starts a fake Local API with demo data on :50400, and
`npm run dev:web` runs the UI in a normal browser against it.

## Build the installer and portable .exe
Needs Windows (or Linux with Wine). Easiest: push to GitHub and run the
"Build Windows app" workflow (`.github/workflows/build.yml`); the .exe files appear as a
build artifact. Locally: `npm ci && npm run dist` -> `release/`.

## Limits of the AliasMode API (so they are limits here too)
- Group, engine and screen size cannot be changed after a profile is created.
- Groups cannot be renamed or deleted via the API.
- `user/list` returns no proxy info, so this app keeps its own notes of the proxy you set
  (without the password). Profiles created inside AliasMode show "—" for proxy.
- No API for extensions or fingerprint editing.

## Security notes
- The Local API has no password: the app only accepts `127.0.0.1` / `localhost`.
- The browser debugging (CDP) address returned by `browser/start` is never sent to the UI.
- Saved-proxy passwords are encrypted with Windows (Electron safeStorage).
- Renderer is sandboxed with context isolation and a strict CSP in production builds.

## Status
Tested against a mock of the documented API (9/9 logic tests, UI rendered and clicked
through). Not yet tested against the real AliasMode app: do a first run with it and
report anything that differs.

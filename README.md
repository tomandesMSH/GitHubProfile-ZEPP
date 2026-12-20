# GitHub Profile for Zepp OS

A Zepp OS mini-app (API_LEVEL 3.0, Zeus CLI) that shows your GitHub profile and contribution heatmap on your watch.

Interactive preview and install guide: https://tomandes.eu/GitHubProfile-ZEPP/

- **Profile screen:** avatar, name, @username, followers, and contributions this calendar year.
- **Heatmap screen:** a GitHub-style green grid of the last 13–16 weeks. Scroll back through the whole year with the ‹ › buttons or the digital crown.
- **Refresh:** syncs automatically when the app opens. Tap **Refresh** to sync again. The last data is cached on the watch, so it still shows when the phone is out of range.
- Works on **round and square** screens. All layout is computed from the real screen size and kept inside the round safe area.

## How it works

```
Settings App (phone)    ──settingsStorage──▶  Side Service (phone)  ──BLE──▶  Device App (watch)
 username + token                              GitHub GraphQL               profile + heatmap
                                               avatar → image.convert       pages
```

| Part | Path | What it does |
| --- | --- | --- |
| Settings App | `setting/index.js` | Username and token fields, stored in `settingsStorage`. The token is never shown again in full. It shows `Saved (…abcd)` and has a *Remove token* button. Also shows the last sync status. |
| Side Service | `app-side/index.js` | Calls `https://api.github.com/graphql` for the profile and `contributionsCollection.contributionCalendar` (the last year). Downloads the avatar at the exact size the watch draws, converts it, and sends it to the watch as a file. |
| Device App | `page/profile.js`, `page/heatmap.js` | Renders the two screens and caches data with `LocalStorage`. |
| Shared logic | `shared/github.js`, `shared/avatar.js`, `shared/grid.js` | Pure functions: data compaction, avatar helpers, heatmap windowing. Unit tested. |

Messaging uses the official [`@zeppos/zml`](https://www.npmjs.com/package/@zeppos/zml) library (`BaseApp` / `BasePage` / `BaseSideService`).

### Compact payload

The side service sends a small JSON object, not the raw GraphQL response:

```json
{ "v": 1, "login": "octocat", "name": "The Octocat", "followers": 1234,
  "total": 812, "ytd": 790, "year": "2026", "start": "2025-12-21",
  "levels": "x0123401…", "avatarUrl": "https://avatars.githubusercontent.com/…" }
```

`levels` has one character per day, starting on the Sunday `start`. `0`–`4` is GitHub's contribution level and `x` is padding. A full year is about 370 bytes.

### Avatar and Zepp OS image limits

The watch can't display PNG or JPEG files downloaded at runtime. Images must first go through the side service's `image.convert`, which turns them into the device's native format (the same TGA-style format Zeus uses for bundled assets). The pipeline:

1. The watch asks for an avatar exactly as large as it will draw it: 24% of the smaller screen side, between 32 and 200 px. The side service sets GitHub's `s=` size parameter on the avatar URL, so GitHub's CDN does the resizing and nothing is scaled on the phone or watch.
2. The side service downloads it from `avatars.githubusercontent.com`. No credentials are involved.
3. GitHub serves either PNG or JPEG, and `image.convert` chooses the decoder from the file extension. So the file is renamed to match its real type, found from its magic bytes.
4. The phone runs `image.convert`, then keeps the result in memory. The watch pulls it over the normal messaging channel in base64 chunks of 4 KB, writes it to its `/data` folder with `writeFileSync`, and displays it as `data://<file>`. Each new avatar gets a new file name so the image widget can't show a cached copy. The old file is deleted, and a new avatar is only fetched when the URL changes or you tap Refresh. BLE file transfer (`sendFile`) is not used: on an Amazfit Bip 6 the transferred file never reached the app's inbox.

## Token safety

- The token is attached in exactly one place, `githubGraphQL()` in `app-side/index.js`. Its URL is the constant `GITHUB_GRAPHQL_URL = 'https://api.github.com/graphql'`, so no code path can send the token to another host.
- Avatar downloads carry no headers, and only URLs matching `https://avatars.githubusercontent.com/…` are accepted (`isAvatarUrl`, covered by unit tests).
- The token is never sent to the watch, logged, or echoed into the settings UI.
- Use a token with the least access possible (see below). It only needs to read public profile data.

## Setup

### 1. Prerequisites

- Node.js 18+ and the Zeus CLI: `npm i -g @zeppos/zeus-cli`
- A Zepp OS watch on OS 3.0 or later (API_LEVEL 3.0), paired with the Zepp app. Or the Zepp OS Simulator.
- A Zepp developer account (https://console.zepp.com) to install on a real watch.

### 2. Install

```sh
npm install
```

### 3. Set your app ID

`app.json` ships with the placeholder `"appId": 20001`. To install on a real device, create a mini program in the [Zepp Open Platform console](https://console.zepp.com) and put its app ID in `app.json` → `app.appId`.

### 4. Create a GitHub token

The GitHub GraphQL API always requires authentication, even for public data. Either kind works:

- **Fine-grained token (recommended):** GitHub → Settings → Developer settings → Personal access tokens → *Fine-grained tokens* → *Generate new token*. Set *Repository access* to **Public repositories** and add **no permissions**. Public profile and contribution data are readable without any.
- **Classic token:** check **no scopes**, or only `read:user`.

Set an expiry you're comfortable with. When the token expires, the watch shows *Token rejected by GitHub (401)*.

### 5. Run it

```sh
zeus dev        # Simulator (start the Zepp OS Simulator first)
zeus preview    # Real watch: log in, then scan the QR code with the Zepp app (Profile → your watch → Developer Mode)
zeus build      # Produces dist/*.zab
```

### 6. Configure on the phone

In the Zepp app, open the mini program's settings (Profile → your watch → App Settings → **GitHub Profile**):

1. Enter your **GitHub username**.
2. Paste your **personal access token**.

Then open **GitHub Profile** on the watch. It syncs on launch. The **Status** card in the phone settings shows the result or any error.

## Using it on the watch

- **Profile:** tap **Details** to open the full heatmap, or **Refresh** to sync again (this also re-sends the avatar). The status line shows when the data was last updated, or *Phone not reachable*.
- **QR code:** swipe from right to left on the profile to show a QR code linking to `https://github.com/<username>`. Swipe right or press back to return.
- **Heatmap:** the newest week is on the right. **‹ Older** goes 4 weeks back and **Newer ›** goes 4 weeks forward; the one that can't be used is dimmed. The digital crown moves one week at a time. The header shows the visible date range and your total for the last year. Swipe right or press back to return.

## Troubleshooting

The phone settings page has a **Status** card:

- **Sync:** the last GitHub sync result, or the error (bad token, unknown user, …).
- **Avatar:** where the avatar pipeline stopped: `download: …`, `convert .jpg/.png: …`, `read: …` (phone couldn't read the converted file), or `Watch: …` (chunk transfer or file write failed on the watch). It shows *On watch · data://… · N B on watch* once the watch has written and displayed it. Until then, the watch shows your initial in the avatar box.

## Development

```sh
npm test        # Unit tests: compaction, avatar host allowlist and sizing, heatmap windowing
npm run icon    # Regenerate assets/common.{r,s}/icon.png
```

**`@zeppos/zml` is pinned to `0.0.43` on purpose.** Version 0.0.50 bundles a class field named `set` (`set = new Set()`), which the older QuickJS compiler used for some watches (e.g. Amazfit Bip 6) rejects with `SyntaxError: invalid property name` during `zeus preview`. Plain `zeus build` uses a newer compiler, so it won't show the error. Don't upgrade without testing a preview on such a device.

Layout notes: positions come from `getDeviceInfo()` (real pixels) and `SCREEN_SHAPE_ROUND`. Round screens show 13–14 weeks with content kept inside the circle. Square screens show 14–16 weeks.

## Limitations

- `contributionCalendar` counts what GitHub shows on your profile. Private contributions only appear if *Private contributions* is enabled in your GitHub profile settings.
- The watch has to start each sync (a Zepp OS rule). Changing settings on the phone takes effect the next time you open the app or tap Refresh.
- The avatar is drawn as a square. Zepp OS has no image clipping for round masks.

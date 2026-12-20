# GitHub Profile for Zepp OS

A Zepp OS mini-app (API_LEVEL 3.0, Zeus CLI) that shows your GitHub profile, contribution heatmap and repositories on your watch.

Interactive preview and install guide: https://tomandes.eu/GitHubProfile-ZEPP/

- **Profile screen:** avatar, name, @username, followers, total stars, contributions this calendar year, and what changed since the last check (e.g. *+3 ★ · 1 new issue · 1 failed build*).
- **Heatmap screen:** a GitHub-style green grid of the last 13–16 weeks. Scroll back through the whole year with the ‹ › buttons or the digital crown.
- **Repos screen:** your pinned repositories (or the 5 most recently pushed): name, stars, open issues and PRs, and a dot for the last GitHub Actions run (green passed, red failed, grey running / none / unknown). Tap one for its details: forks, last push (*2 h ago*), build status, and the titles of the 3 newest open issues.
- **Alerts:** the watch vibrates when a sync finds a new issue or a newly failed build. This only happens while the app is open, because the watch starts every sync.
- **Refresh:** syncs automatically when the app opens. Tap **Refresh** to sync again. The last data is cached on the watch, so it still shows when the phone is out of range.
- Works on **round and square** screens. All layout is computed from the real screen size and kept inside the round safe area.

## How it works

```
Settings App (phone)    ──settingsStorage──▶  Side Service (phone)  ──BLE──▶  Device App (watch)
 username + token                              GitHub GraphQL + REST        profile, heatmap,
 pinned repos                                  change tracking              repos, repo detail,
                                               avatar → image.convert       QR code
```

| Part | Path | What it does |
| --- | --- | --- |
| Settings App | `setting/index.js` | Username and token fields, stored in `settingsStorage`. The token is never shown again in full: only its last 4 characters, plus a *Remove token* button. A **Repositories** card to pin up to 10 repos. A **Status** card for sync, repos and avatar. |
| Side Service | `app-side/index.js` | One GraphQL request to `https://api.github.com/graphql` for the profile, contribution calendar, total stars, the repos and the rate limit. Then one REST request per repo for the latest Actions run. Compares the counts with the previous sync. Downloads the avatar at the exact size the watch draws, converts it, and sends it to the watch in chunks. |
| Device App | `page/profile.js`, `page/heatmap.js`, `page/repos.js`, `page/repo.js`, `page/qr.js` | Renders the screens and caches data with `LocalStorage`. |
| Shared logic | `shared/github.js`, `shared/repos.js`, `shared/avatar.js`, `shared/grid.js` | Pure functions: query building, rate-limit detection, data compaction, change tracking, avatar helpers, heatmap windowing. Unit tested. |

Messaging uses the official [`@zeppos/zml`](https://www.npmjs.com/package/@zeppos/zml) library (`BaseApp` / `BasePage` / `BaseSideService`).

### Compact payload

The side service sends a small JSON object, not the raw GraphQL response:

```json
{ "v": 1, "login": "octocat", "name": "The Octocat", "followers": 1234,
  "total": 812, "ytd": 790, "year": "2026", "start": "2025-12-21",
  "levels": "x0123401…", "avatarUrl": "https://avatars.githubusercontent.com/…" }
```

`levels` has one character per day, starting on the Sunday `start`. `0`–`4` is GitHub's contribution level and `x` is padding. A full year is about 370 bytes.

The same object also carries `stars` (total), `changes` (since the last sync) and `repos`, one short object per repo:

```json
{ "id": "octocat/hello", "n": "hello", "o": "octocat", "s": 42, "f": 3, "i": 4, "p": 1,
  "t": 1797760800000, "r": "fail", "rc": "failure", "li": [[17, "Crash on start"]] }
```

### Repositories, Actions and "new since last check"

- **Which repos:** the ones pinned in the phone settings (up to 10). The settings page can't call GitHub itself, so the side service writes your 50 most recently pushed repo names to `settingsStorage` (`repoChoices`). It does this on every sync (as part of the same GraphQL request) and when the settings page asks (**Load my repositories**, or a changed username or token). The page shows them with a **Pin** button each; other owners' repos are typed as `owner/name`. With none pinned, your 5 most recently pushed repos. A pinned repo GitHub can't resolve (typo, private, deleted) shows as *Not found or no access* and doesn't break the sync.
- **One GraphQL request** returns the profile, the calendar, every repo's stars, forks, open issues and PRs, the last push, and the 3 newest open issues. Pinned repos are fetched as aliases (`p0`…`p9`), with their names passed as GraphQL variables.
- **Total stars** is the sum over your own non-fork repos. It comes from the same request: one page of 100 sorted by stars, plus more pages only if needed.
- **Actions:** `GET /repos/{owner}/{repo}/actions/runs?per_page=1` for each repo, in parallel. The phone keeps each answer's `ETag` and sends `If-None-Match`, so an unchanged repo gets a `304`, which [doesn't count against the rate limit](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api#use-conditional-requests-if-appropriate). Disabled Actions (`404`) show as grey.
- **Changes:** after each sync the phone stores a snapshot: total stars, and per repo the issue and PR counts *including closed ones*, plus the last run id and state. The next sync compares against it. Closing an issue never hides a new one, and a failed run is reported once, not on every sync. The first sync, or a different account, starts over (*First check*).

### Rate limits

- The GraphQL response includes `rateLimit`. When fewer than 100 requests are left, the **Sync** status in the phone settings says so and when the limit resets.
- Any `429` response, `403` with `x-ratelimit-remaining: 0` or `retry-after`, or GraphQL `RATE_LIMITED` error is reported as *GitHub rate limit reached. Try again after 14:32* in the settings Status card. The watch shows *Rate limited until 14:32*.
- If only the Actions requests are rate-limited, the sync still succeeds. The last known build states are kept, so no false *failed build* alert fires, and the Repos screen and settings say the build status wasn't updated.
- A normal sync with 5 repos costs 1 GraphQL point and at most 5 REST requests (fewer with `304`s), against a budget of 5,000 per hour each.

### Avatar and Zepp OS image limits

The watch can't display PNG or JPEG files downloaded at runtime. Images must first go through the side service's `image.convert`, which turns them into the device's native format (the same TGA-style format Zeus uses for bundled assets). The pipeline:

1. The watch asks for an avatar exactly as large as it will draw it: 24% of the smaller screen side, between 32 and 200 px. The side service sets GitHub's `s=` size parameter on the avatar URL, so GitHub's CDN does the resizing and nothing is scaled on the phone or watch.
2. The side service downloads it from `avatars.githubusercontent.com`. No credentials are involved.
3. GitHub serves either PNG or JPEG, and `image.convert` chooses the decoder from the file extension. So the phone saves it as `.jpg` and converts it, and if that fails it tries again as `.png`.
4. The phone runs `image.convert`, then keeps the result in memory. The watch pulls it over the normal messaging channel in base64 chunks of 4 KB, writes it to its `/data` folder with `writeFileSync`, and displays it as `data://<file>`. Each new avatar gets a new file name so the image widget can't show a cached copy. The old file is deleted, and a new avatar is only fetched when the URL changes or you tap Refresh. BLE file transfer (`sendFile`) is not used: on an Amazfit Bip 6 the transferred file never reached the app's inbox.

## Token safety

- The token is attached in exactly one place, `githubRequest()` in `app-side/index.js`. It joins the constant `GITHUB_API_ORIGIN = 'https://api.github.com'` with a plain path that must match `^/[A-Za-z0-9/._?=&-]*$`, so no code path can send the token to another host. GraphQL uses `/graphql`. Actions paths are only built from validated owner and repo names (`actionsRunsPath`, unit tested).
- Avatar downloads carry no headers, and only URLs matching `https://avatars.githubusercontent.com/…` are accepted (`isAvatarUrl`, covered by unit tests).
- The token is never sent to the watch, logged, or echoed into the settings UI.
- Use a token with the least access possible (see below). It only needs to read public data. With a *Public repositories* fine-grained token, private repos can't be read: they show as *Not found or no access*.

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

`app.json` ships with `"appId": 1094823` (unregistered). To use your own, create a mini program in the [Zepp Open Platform console](https://console.zepp.com) and put its app ID in `app.json` → `app.appId`.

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
3. Optional: under **Repositories**, tap **Pin** next to the repos you want on the watch. The list shows your own repos (newest push first). It loads after the first sync, or straight away with **Load my repositories**. Repos of other people or organisations can be added as `owner/name`. With nothing pinned, the watch follows your 5 most recently pushed repos.

Then open **GitHub Profile** on the watch. It syncs on launch. The **Status** card in the phone settings shows the result or any error.

## Using it on the watch

- **Profile:** tap **Details** to open the full heatmap, or **Refresh** to sync again (this also re-sends the avatar). The status line shows when the data was last updated, *Phone not reachable*, or *Rate limited until …*. Under the stat cards, the changes line shows what is new since the previous sync (green), red when a build failed, or *No changes since 14:02*. A new issue or failed build also vibrates and shows a toast.
- **QR code:** swipe from right to left on the profile to show a QR code linking to `https://github.com/<username>`. Swipe right or press back to return.
- **Heatmap:** the newest week is on the right. **‹** goes 4 weeks back and **›** goes 4 weeks forward; the one that can't be used is dimmed. The digital crown moves one week at a time. The header shows the visible date range and your total for the last year. **Repos** opens the repository list. Swipe right or press back to return.
- **Repos:** scroll with the crown or by swiping, and tap a repo for its details. Swipe right or press back to return.
- **Repo QR code:** swipe from right to left on a repo's page for a QR code linking to `https://github.com/<owner>/<repo>`.

Navigation: **Profile → Details (heatmap) → Repos → repo**. Swiping left on the profile or on a repo opens its QR code.

## Troubleshooting

The phone settings page has a **Status** card:

- **Sync:** the last GitHub sync result, or the error (bad token, unknown user, rate limit with the reset time, …). Also warns when fewer than 100 API requests are left.
- **Repos:** how many repos were synced, what changed, pinned repos that weren't found, and whether the build status could be refreshed.
- **Avatar:** where the avatar pipeline stopped: `download: …`, `convert .jpg/.png: …`, `read: …` (phone couldn't read the converted file), or `Watch: …` (chunk transfer or file write failed on the watch). It shows *On watch · data://… · N B on watch* once the watch has written and displayed it. Until then, the watch shows your initial in the avatar box.

## Development

```sh
npm test        # Unit tests: compaction, query building, rate limits, change tracking, avatar, heatmap
npm run icon    # Regenerate assets/common.{r,s}/icon.png
```

**`@zeppos/zml` is pinned to `0.0.43` on purpose.** Version 0.0.50 bundles a class field named `set` (`set = new Set()`), which the older QuickJS compiler used for some watches (e.g. Amazfit Bip 6) rejects with `SyntaxError: invalid property name` during `zeus preview`. Plain `zeus build` uses a newer compiler, so it won't show the error. Don't upgrade without testing a preview on such a device.

Layout notes: positions come from `getDeviceInfo()` (real pixels) and `SCREEN_SHAPE_ROUND`. Round screens show 13–14 weeks with content kept inside the circle. Square screens show 14–16 weeks.

## Limitations

- `contributionCalendar` counts what GitHub shows on your profile. Private contributions only appear if *Private contributions* is enabled in your GitHub profile settings.
- The watch has to start each sync (a Zepp OS rule). Changing settings on the phone takes effect the next time you open the app or tap Refresh.
- The avatar's rounded corners are drawn by a background-coloured mask on top, since Zepp OS images can't be clipped.
- "New since last check" compares with the previous sync, so a second Refresh right after shows *No changes*.
- Total stars counts your own non-fork repos the token can see, not repos in organisations.

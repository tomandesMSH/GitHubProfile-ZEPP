// Settings App (runs inside the Zepp phone app).
// Stores the GitHub username and token in settingsStorage; the side service
// reads them from there. The token is never displayed back in full.
//
// Note: Text renders inline, so every line is wrapped in its own View.

const KEY_USERNAME = 'username'
const KEY_TOKEN = 'token'
const KEY_STATUS = 'status'
const KEY_AVATAR_STATUS = 'avatarStatus'
const KEY_REPOS = 'repos'
const KEY_REPO_STATUS = 'repoStatus'
const MAX_REPOS = 10

const C = {
  text: '#1f2328',
  muted: '#656d76',
  border: '#d0d7de',
  bg: '#f6f8fa',
  card: '#ffffff',
  green: '#1a7f37',
  red: '#cf222e',
}

const S = {
  page: { padding: '20px 16px 32px', backgroundColor: C.bg },
  title: { fontSize: '24px', fontWeight: '600', color: C.text },
  subtitle: { fontSize: '14px', color: C.muted, lineHeight: '20px' },
  section: { fontSize: '12px', fontWeight: '600', color: C.muted, letterSpacing: '0.5px' },
  card: {
    backgroundColor: C.card,
    border: '1px solid ' + C.border,
    borderRadius: '12px',
    padding: '4px 16px',
    marginTop: '8px',
  },
  field: { padding: '12px 0' },
  divider: { borderTop: '1px solid ' + C.border },
  inputLabel: { fontSize: '14px', fontWeight: '600', color: C.text },
  inputValue: { fontSize: '16px', color: C.text },
  hint: { fontSize: '13px', color: C.muted, lineHeight: '18px' },
  step: { fontSize: '14px', color: C.text, lineHeight: '22px' },
  statusRow: { padding: '12px 0', display: 'flex', flexDirection: 'row', alignItems: 'flex-start' },
  statusKey: { fontSize: '14px', fontWeight: '600', color: C.text, width: '72px' },
  linkBtn: { fontSize: '14px', color: C.red, background: 'transparent', padding: '0', marginTop: '8px' },
  repoRow: { padding: '10px 0', display: 'flex', flexDirection: 'row', alignItems: 'center' },
  repoName: { fontSize: '15px', color: C.text },
  smallLinkBtn: { fontSize: '14px', color: C.red, background: 'transparent', padding: '0' },
}

/** A block-level line of text. */
function line(text, style, blockStyle) {
  return View({ style: blockStyle || {} }, [Text({ style }, [text])])
}

function gap(px) {
  return View({ style: { height: px + 'px' } }, [])
}

function readStatus(storage, key) {
  try {
    return JSON.parse(storage.getItem(key) || 'null')
  } catch (e) {
    return null
  }
}

function statusRow(name, status, emptyText, first) {
  const text = status ? status.time + ' · ' + status.text : emptyText
  const color = !status ? C.muted : status.ok ? C.green : C.red
  return View({ style: { ...S.statusRow, ...(first ? {} : S.divider) } }, [
    View({ style: { width: '72px' } }, [Text({ style: S.statusKey }, [name])]),
    View({ style: { flex: 1 } }, [Text({ style: { fontSize: '14px', lineHeight: '20px', color } }, [text])]),
  ])
}

const MASK = '••••••••'

function readRepos(storage) {
  try {
    const list = JSON.parse(storage.getItem(KEY_REPOS) || '[]')
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []
  } catch (e) {
    return []
  }
}

/** "https://github.com/a/b", "@a/b", "a/b" or "b" → "a/b" or "b"; null when invalid. */
function cleanRepo(value) {
  const text = String(value || '')
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/^@/, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '')
  return /^([A-Za-z0-9-]{1,39}\/)?[A-Za-z0-9._-]{1,100}$/.test(text) ? text : null
}

AppSettingsPage({
  build({ settingsStorage }) {
    const username = settingsStorage.getItem(KEY_USERNAME) || ''
    const token = settingsStorage.getItem(KEY_TOKEN) || ''
    const masked = token ? MASK + token.slice(-4) : ''
    const sync = readStatus(settingsStorage, KEY_STATUS)
    const avatar = readStatus(settingsStorage, KEY_AVATAR_STATUS)
    const repoStatus = readStatus(settingsStorage, KEY_REPO_STATUS)
    const repos = readRepos(settingsStorage)
    const saveRepos = (list) => settingsStorage.setItem(KEY_REPOS, JSON.stringify(list))

    return View({ style: S.page }, [
      line('GitHub Profile', S.title),
      gap(4),
      line('Shows your GitHub profile, contribution heatmap and repositories on your watch.', S.subtitle),
      gap(24),

      line('ACCOUNT', S.section),
      View({ style: S.card }, [
        View({ style: S.field }, [
          TextInput({
            label: 'GitHub username',
            placeholder: 'e.g. octocat',
            value: username,
            maxLength: 39,
            labelStyle: S.inputLabel,
            subStyle: S.inputValue,
            onChange: (val) => {
              settingsStorage.setItem(KEY_USERNAME, String(val || '').trim().replace(/^@/, ''))
            },
          }),
        ]),
        View({ style: { ...S.field, ...S.divider } }, [
          TextInput({
            label: 'Personal access token',
            placeholder: 'Tap to paste',
            // Only the last 4 characters are ever shown.
            value: masked,
            maxLength: 255,
            labelStyle: S.inputLabel,
            subStyle: S.inputValue,
            onChange: (val) => {
              const clean = String(val || '').trim()
              // Ignore an unchanged mask; empty input keeps the saved token.
              if (clean && clean !== masked && clean.indexOf(MASK) !== 0) settingsStorage.setItem(KEY_TOKEN, clean)
            },
          }),
          line('Stored in the Zepp app. Only ever sent to api.github.com.', S.hint, { marginTop: '6px' }),
          token
            ? Button({
                label: 'Remove token',
                style: S.linkBtn,
                onClick: () => settingsStorage.removeItem(KEY_TOKEN),
              })
            : null,
        ]),
      ]),
      gap(24),

      line('REPOSITORIES', S.section),
      View({ style: S.card }, [
        View({ style: S.field }, [
          line(
            repos.length
              ? 'Pinned on the watch, in this order:'
              : 'Showing your ' + 5 + ' most recently pushed repositories. Add some to pin them instead.',
            S.hint,
          ),
        ]),
        ...repos.map((name, i) =>
          View({ style: { ...S.repoRow, ...S.divider } }, [
            View({ style: { flex: 1 } }, [Text({ style: S.repoName }, [name])]),
            Button({
              label: 'Remove',
              style: S.smallLinkBtn,
              onClick: () => saveRepos(repos.filter((_, j) => j !== i)),
            }),
          ]),
        ),
        repos.length < MAX_REPOS
          ? View({ style: { ...S.field, ...S.divider } }, [
              TextInput({
                label: 'Add a repository',
                placeholder: 'name or owner/name',
                value: '',
                maxLength: 140,
                labelStyle: S.inputLabel,
                subStyle: S.inputValue,
                onChange: (val) => {
                  const name = cleanRepo(val)
                  if (!name) return
                  if (repos.some((r) => r.toLowerCase() === name.toLowerCase())) return
                  saveRepos([...repos, name].slice(0, MAX_REPOS))
                },
              }),
              line('Up to ' + MAX_REPOS + '. A bare name means one of your own repositories.', S.hint, { marginTop: '6px' }),
            ])
          : line('Maximum of ' + MAX_REPOS + ' reached.', S.hint, { padding: '12px 0', ...S.divider }),
        repos.length
          ? View({ style: { paddingBottom: '12px' } }, [
              Button({
                label: 'Use most recently pushed instead',
                style: S.linkBtn,
                onClick: () => settingsStorage.removeItem(KEY_REPOS),
              }),
            ])
          : null,
      ]),
      gap(24),

      line('STATUS', S.section),
      View({ style: S.card }, [
        statusRow('Sync', sync, 'Open the app on your watch to sync.', true),
        statusRow('Repos', repoStatus, 'Not synced yet.', false),
        statusRow('Avatar', avatar, 'Not sent yet.', false),
      ]),
      gap(24),

      line('HOW TO GET A TOKEN', S.section),
      View({ style: S.card }, [
        View({ style: S.field }, [
          line('1. On github.com open Settings → Developer settings → Personal access tokens → Fine-grained tokens.', S.step),
          line('2. Generate new token. Repository access: Public repositories.', S.step),
          line('3. Leave all permissions empty and generate.', S.step),
          line('4. Copy the token (starts with github_pat_) and paste it above.', S.step),
        ]),
      ]),
    ])
  },
})

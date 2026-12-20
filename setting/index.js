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
const KEY_CHOICES = 'repoChoices' // written by the side service
const KEY_CHOICES_REQUEST = 'repoChoicesRequest' // ask the side service to load them
const KEY_CHOICES_STATUS = 'repoChoicesStatus'
const MAX_REPOS = 10

const C = {
  text: '#1f2328',
  muted: '#656d76',
  border: '#d0d7de',
  bg: '#f6f8fa',
  card: '#ffffff',
  green: '#1a7f37',
  red: '#cf222e',
  blue: '#0969da',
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
  repoTags: { fontSize: '12px', color: C.muted },
  pinBtn: { fontSize: '14px', color: C.blue, background: 'transparent', padding: '0' },
  pinDisabledBtn: { fontSize: '14px', color: C.border, background: 'transparent', padding: '0' },
  pinnedBtn: { fontSize: '14px', fontWeight: '600', color: C.green, background: 'transparent', padding: '0' },
  blueLinkBtn: { fontSize: '14px', color: C.blue, background: 'transparent', padding: '0', marginTop: '8px', marginRight: '20px' },
  linkBtnInline: { fontSize: '14px', color: C.red, background: 'transparent', padding: '0', marginTop: '8px' },
  linkRow: { padding: '4px 0 12px', display: 'flex', flexDirection: 'row' },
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

    // The list to pick from, only if it belongs to the current username.
    const choicesData = readStatus(settingsStorage, KEY_CHOICES)
    const choices =
      choicesData && Array.isArray(choicesData.repos) && choicesData.login === username.toLowerCase() ? choicesData.repos : []
    const choicesStatus = readStatus(settingsStorage, KEY_CHOICES_STATUS)
    const requestChoices = () => settingsStorage.setItem(KEY_CHOICES_REQUEST, String(Date.now()))

    // A pinned entry matches one of your repos as "name" or "you/name".
    const me = username.toLowerCase()
    const ownName = (entry) => {
      const parts = entry.toLowerCase().split('/')
      if (parts.length === 1) return parts[0]
      return parts[0] === me ? parts[1] : null
    }
    const pinnedIndex = (name) => repos.findIndex((r) => ownName(r) === name.toLowerCase())
    const togglePin = (name) => {
      const i = pinnedIndex(name)
      if (i >= 0) saveRepos(repos.filter((_, j) => j !== i))
      else if (repos.length < MAX_REPOS) saveRepos([...repos, name])
    }
    const choiceNames = choices.map((c) => c.n.toLowerCase())
    const others = repos.filter((r) => choiceNames.indexOf(ownName(r)) < 0)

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
              ? repos.length + ' pinned. The watch shows them in the order you pinned them.'
              : 'Nothing pinned: the watch shows your 5 most recently pushed repositories. Tap Pin to choose your own.',
            S.hint,
          ),
        ]),

        // Your repositories, loaded by the phone side service (newest push first).
        ...(choices.length
          ? choices.map((c) => {
              const pinned = pinnedIndex(c.n) >= 0
              const tags = [c.s ? '★ ' + c.s : '', c.fork ? 'fork' : '', c.arch ? 'archived' : ''].filter(Boolean).join(' · ')
              return View({ style: { ...S.repoRow, ...S.divider } }, [
                View({ style: { flex: 1 } }, [
                  View({}, [Text({ style: S.repoName }, [c.n])]),
                  tags ? View({}, [Text({ style: S.repoTags }, [tags])]) : null,
                ]),
                Button({
                  label: pinned ? '✓ Pinned' : 'Pin',
                  style: pinned ? S.pinnedBtn : repos.length >= MAX_REPOS ? S.pinDisabledBtn : S.pinBtn,
                  onClick: () => togglePin(c.n),
                }),
              ])
            })
          : [
              View({ style: { ...S.field, ...S.divider } }, [
                line(
                  choicesStatus && !choicesStatus.ok
                    ? 'Could not load your repositories: ' + choicesStatus.text
                    : choicesStatus && choicesStatus.text === 'Loading…'
                      ? 'Loading your repositories…'
                      : username && token
                        ? 'Your repositories show up here to pick from.'
                        : 'Enter your username and token above to pick from your repositories.',
                  { ...S.hint, color: choicesStatus && !choicesStatus.ok ? C.red : C.muted },
                ),
                username && token
                  ? Button({ label: 'Load my repositories', style: S.blueLinkBtn, onClick: requestChoices })
                  : null,
              ]),
            ]),

        // Pinned repos that are not in your list (other owners, or older than the list).
        ...others.map((name) =>
          View({ style: { ...S.repoRow, ...S.divider } }, [
            View({ style: { flex: 1 } }, [Text({ style: S.repoName }, [name])]),
            Button({
              label: 'Remove',
              style: S.smallLinkBtn,
              onClick: () => saveRepos(repos.filter((r) => r !== name)),
            }),
          ]),
        ),

        repos.length < MAX_REPOS
          ? View({ style: { ...S.field, ...S.divider } }, [
              TextInput({
                label: 'Add another repository',
                placeholder: 'owner/name',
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
              line('For repositories of other people or organisations. Up to ' + MAX_REPOS + ' pinned in total.', S.hint, { marginTop: '6px' }),
            ])
          : line('Maximum of ' + MAX_REPOS + ' pinned reached.', S.hint, { padding: '12px 0', ...S.divider }),

        View({ style: { ...S.linkRow, ...S.divider } }, [
          choices.length ? Button({ label: 'Reload list', style: S.blueLinkBtn, onClick: requestChoices }) : null,
          repos.length
            ? Button({ label: 'Unpin all', style: S.linkBtnInline, onClick: () => settingsStorage.removeItem(KEY_REPOS) })
            : null,
        ]),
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

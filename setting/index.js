// Settings App (runs inside the Zepp phone app).
// Stores the GitHub username and token in settingsStorage; the side service
// reads them from there. The token is never displayed back in full.
//
// Note: Text renders inline, so every line is wrapped in its own View.

const KEY_USERNAME = 'username'
const KEY_TOKEN = 'token'
const KEY_STATUS = 'status'
const KEY_AVATAR_STATUS = 'avatarStatus'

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

AppSettingsPage({
  build({ settingsStorage }) {
    const username = settingsStorage.getItem(KEY_USERNAME) || ''
    const token = settingsStorage.getItem(KEY_TOKEN) || ''
    const masked = token ? MASK + token.slice(-4) : ''
    const sync = readStatus(settingsStorage, KEY_STATUS)
    const avatar = readStatus(settingsStorage, KEY_AVATAR_STATUS)

    return View({ style: S.page }, [
      line('GitHub Profile', S.title),
      gap(4),
      line('Shows your GitHub profile and contribution heatmap on your watch.', S.subtitle),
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

      line('STATUS', S.section),
      View({ style: S.card }, [
        statusRow('Sync', sync, 'Open the app on your watch to sync.', true),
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

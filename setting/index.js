// Settings App (runs inside the Zepp phone app).
// Stores the GitHub username and token; the side service reads them.

const KEY_USERNAME = 'username'
const KEY_TOKEN = 'token'
const KEY_STATUS = 'status'

function readStatus(storage) {
  try {
    return JSON.parse(storage.getItem(KEY_STATUS) || 'null')
  } catch (e) {
    return null
  }
}

AppSettingsPage({
  build({ settingsStorage }) {
    const username = settingsStorage.getItem(KEY_USERNAME) || ''
    const token = settingsStorage.getItem(KEY_TOKEN) || ''
    const status = readStatus(settingsStorage)

    return View({ style: { padding: '16px 20px' } }, [
      Text({ style: { fontSize: '20px', fontWeight: 'bold' } }, ['GitHub Profile']),
      Text({ style: { fontSize: '13px', color: '#6a737d' } }, [
        'Your token is stored in the Zepp app and is only ever sent to api.github.com.',
      ]),
      TextInput({
        label: 'GitHub username',
        value: username,
        maxLength: 39,
        onChange: (val) => settingsStorage.setItem(KEY_USERNAME, String(val || '').trim().replace(/^@/, '')),
      }),
      TextInput({
        label: token ? 'Token saved (…' + token.slice(-4) + ')' : 'Personal access token',
        value: '',
        maxLength: 255,
        onChange: (val) => {
          const clean = String(val || '').trim()
          if (clean) settingsStorage.setItem(KEY_TOKEN, clean)
        },
      }),
      Text({ style: { fontSize: '13px', marginTop: '12px' } }, [
        'Last sync: ' + (status ? status.time + ' · ' + status.text : 'never'),
      ]),
    ])
  },
})

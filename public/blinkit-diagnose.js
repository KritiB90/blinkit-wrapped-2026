/* Paste on blinkit.com/account/orders console — quick login check */
(() => {
  const jar = Object.fromEntries(
    document.cookie.split(';').map((p) => {
      const i = p.trim().indexOf('=')
      const k = p.trim().slice(0, i)
      const v = decodeURIComponent(p.trim().slice(i + 1))
      return [k, v]
    }),
  )
  let auth = {}
  try {
    auth = JSON.parse(localStorage.auth || '{}')
  } catch {}
  const report = {
    url: location.href,
    accessToken: Boolean(auth.accessToken || jar.gr_1_accessToken),
    authKey: Boolean(localStorage.authKey || jar.gr_1_authKey),
    deviceId: Boolean(localStorage.deviceId || jar.gr_1_deviceId),
    sessionId: Boolean(sessionStorage.sessionId),
    storageKeys: Object.keys(localStorage).sort().join(', '),
  }
  console.table(report)
  alert(
    `Blinkit diagnose\n` +
      `token: ${report.accessToken ? 'OK' : 'MISSING'}\n` +
      `authKey: ${report.authKey ? 'OK' : 'MISSING'}\n` +
      `deviceId: ${report.deviceId ? 'OK' : 'MISSING'}\n` +
      (report.accessToken
        ? 'Login looks fine — run the export script next.'
        : 'Not logged in. Log in again, open Orders, retry.'),
  )
  return report
})()

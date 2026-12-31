/** Give safe, actionable recovery; include only a recognized Firebase code, not raw tokens or account details. */
export function googleSignInError(error: unknown): string {
  const value = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  const code = /^auth\/[a-z0-9-]{1,80}$/.test(value) ? value : '';
  const message = (() => {
    switch (code) {
      case 'auth/unauthorized-domain': return 'Google sign-in is not enabled for this AIM web address. Open the official AIM website directly, or use your existing email sign-in. Contact AIM support with this code.';
      case 'auth/popup-blocked':
      case 'auth/operation-not-supported-in-this-environment':
      case 'auth/web-storage-unsupported': return 'This browser could not open Google sign-in. Open the AIM website directly in Safari or Chrome (not inside another app), or sign in with your existing email.';
      case 'auth/popup-closed-by-user':
      case 'auth/cancelled-popup-request': return 'Google sign-in did not finish. Tap Continue with Google again and finish choosing your account, or use your existing email sign-in.';
      case 'auth/operation-not-allowed':
      case 'auth/invalid-api-key':
      case 'auth/app-not-authorized':
      case 'auth/configuration-not-found': return 'Google sign-in is not correctly configured for this AIM environment. Please contact AIM support with this code. Your existing email sign-in may still work.';
      case 'auth/account-exists-with-different-credential': return 'Use the sign-in method you originally used for this account. AIM will not create a duplicate account.';
      case 'auth/network-request-failed': return 'Google sign-in could not reach its service. Check your internet connection and try again.';
      default: return 'Google sign-in could not finish. Try again from the AIM website in Safari or Chrome, or use your existing email sign-in.';
    }
  })();
  return code ? message + ' (' + code + ')' : message;
}

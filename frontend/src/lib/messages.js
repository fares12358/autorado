// Error codes from the API -> text. (Arabic comes in phase 5 with the full dictionary.)
const TEXT = {
  invalid_credentials: 'Wrong email or password.',
  email_not_verified: 'Please verify your email first (register again to get a new code).',
  banned: 'This account is blocked. Contact support.',
  disabled: 'This account is disabled.',
  invalid_email: 'Enter a valid email address.',
  invalid_password: 'Password must be 8 to 200 characters.',
  invalid_code: 'Enter the 6-digit code.',
  code_invalid_or_expired: 'The code is wrong or expired.',
  too_many_requests: 'Too many tries. Wait a few minutes and try again.',
  eldorado_rejected: 'Eldorado did not accept these keys.',
  eldorado_disabled: 'The Eldorado connection is not enabled yet.',
  missing_permission: 'Your admin account cannot do this.',
  network_error: 'Cannot reach the server. Check your connection.',
  server_error: 'Something went wrong on the server.',
  role_exists: 'A role with this name already exists.',
  admin_exists: 'An admin with this email already exists.',
  claim_not_pending: 'This request was already decided.',
  claim_changed: 'The store changed owner meanwhile. Reload and check again.',
};
export const messageFor = (code) => TEXT[code] || 'Something went wrong (' + code + ').';

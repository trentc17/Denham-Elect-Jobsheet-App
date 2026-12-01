export function friendlyError(error) {
  if (!error) return '';
  const msg = error.message || String(error);
  if (error.hint === 'job_locked' || /can no longer be edited/i.test(msg))
    return 'This job has been submitted and is now locked. Ask the office to return it if changes are needed.';
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(msg))
    return 'No internet connection. Your work is saved on this device and will sync when you are back online.';
  if (/JWT|session|not authenticated|refresh token/i.test(msg))
    return 'Your sign-in has expired. Please sign in again.';
  if (/row-level security|permission denied|42501/i.test(msg))
    return "You don't have permission to do that.";
  if (/Invalid login credentials/i.test(msg)) return 'Incorrect email or password.';
  return msg;
}

export const isNetworkError = error =>
  !!error && /Failed to fetch|NetworkError|Load failed|network|timeout|fetch failed/i.test(error.message || String(error));

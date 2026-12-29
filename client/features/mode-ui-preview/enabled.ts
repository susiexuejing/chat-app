import { Platform } from 'react-native';

/** This unlinked DEV browser preview runs on fictional in-memory data only. */
export function isModeUiPreview(pathname?: string) {
  if (Platform.OS !== 'web' || process.env.EXPO_PUBLIC_APP_ENV !== 'DEV' || typeof window === 'undefined') return false;
  if ((pathname ?? window.location.pathname) !== '/demo') return false;
  const entries = new URLSearchParams(window.location.search).getAll('preview');
  return entries.length === 1 && entries[0] === 'ef404';
}

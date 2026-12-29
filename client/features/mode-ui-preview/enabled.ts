import { Platform } from 'react-native';

/** This unlinked DEV browser preview runs on fictional in-memory data only. */
export function isModeUiPreview(pathname: string, preview?: string | string[]) {
  return Platform.OS === 'web' && process.env.EXPO_PUBLIC_APP_ENV === 'DEV'
    && pathname === '/demo' && preview === 'ef404';
}

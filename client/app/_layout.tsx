import { Stack, useGlobalSearchParams, usePathname } from 'expo-router';
import { LogBox } from 'react-native';
import Toast from 'react-native-toast-message';
import { Provider } from '@/components/Provider';
import { isModeUiPreview } from '@/features/mode-ui-preview/enabled';

import '../global.css';

LogBox.ignoreLogs([
  "TurboModuleRegistry.getEnforcing(...): 'RNMapsAirModule' could not be found",
  // 添加其它想暂时忽略的错误或警告信息
]);

export default function RootLayout() {
  const pathname = usePathname();
  const { preview } = useGlobalSearchParams<{ preview?: string }>();
  return (
    <Provider>
        <Stack
          screenOptions={{
            animation: 'slide_from_right',
            gestureEnabled: true,
            gestureDirection: 'horizontal',
            headerShown: false
          }}
        >
          <Stack.Screen name="(live)" options={{ title: "" }} />
          <Stack.Screen name="demo" options={{ title: "" }} />
        </Stack>
      {/* The isolated preview uses inline feedback; the global 340px toast would overflow a 320px viewport. */}
      {!isModeUiPreview(pathname, preview) && <Toast />}
    </Provider>
  );
}


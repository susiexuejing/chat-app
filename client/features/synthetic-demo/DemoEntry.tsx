import React from 'react';
import { Text } from 'react-native';
import { Screen } from '@/components/Screen';
import { isModeUiPreview } from '@/features/mode-ui-preview/enabled';
import SyntheticDemoScreen from '@/screens/synthetic-demo';

const ModeUiPreview = React.lazy(() => import('@/features/mode-ui-preview/ModeUiPreview'));

// A direct /demo load never mounts or imports the live ChatProvider. The
// original / and /chat entries keep their existing behavior in every build.
export default function DemoEntry() {
  // An explicit DEV hand-test link leaves the ordinary /demo experience unchanged.
  if (isModeUiPreview()) return <React.Suspense fallback={null}><ModeUiPreview /></React.Suspense>;
  if (process.env.EXPO_PUBLIC_APP_ENV === 'DEV') return <SyntheticDemoScreen visualOnly />;
  return <Screen><Text>体验流程仅在 DEV 环境开放。原有聊天入口保持不变。</Text></Screen>;
}

import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Text } from 'react-native';
import { Screen } from '@/components/Screen';
import { isModeUiPreview } from '@/features/mode-ui-preview/enabled';
import ModeUiPreview from '@/features/mode-ui-preview/ModeUiPreview';
import SyntheticDemoScreen from '@/screens/synthetic-demo';

// A direct /demo load never mounts or imports the live ChatProvider. The
// original / and /chat entries keep their existing behavior in every build.
export default function DemoEntry() {
  const { preview } = useLocalSearchParams<{ preview?: string }>();
  // An explicit DEV hand-test link leaves the ordinary /demo experience unchanged.
  if (isModeUiPreview('/demo', preview)) return <ModeUiPreview />;
  if (process.env.EXPO_PUBLIC_APP_ENV === 'DEV') return <SyntheticDemoScreen visualOnly />;
  return <Screen><Text>体验流程仅在 DEV 环境开放。原有聊天入口保持不变。</Text></Screen>;
}

import React from 'react';
import { Stack } from 'expo-router';
import { Platform } from 'react-native';
import SyntheticDemoScreen from '@/screens/synthetic-demo';
import { ChatProvider } from '@/screens/chat/contexts/ChatContext';

// DEV web presents the fox chat at both / and /chat. It must not mount
// the legacy ChatProvider, which also restores old local chat history.
export default function LiveChatLayout() {
  if (Platform.OS === 'web' && process.env.EXPO_PUBLIC_APP_ENV === 'DEV') {
    return <SyntheticDemoScreen visualOnly productChat />;
  }
  return <ChatProvider><Stack screenOptions={{ headerShown: false }}>
    <Stack.Screen name="index" options={{ title: '' }} />
    <Stack.Screen name="chat" options={{ title: '' }} />
  </Stack></ChatProvider>;
}

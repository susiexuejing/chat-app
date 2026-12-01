import { useLocalSearchParams } from 'expo-router';
import QuizAccountScreen from '@/screens/tests-account-offline';

export default function QuizHome() {
  const { fromLogin } = useLocalSearchParams<{ fromLogin?: string }>();
  return <QuizAccountScreen restoreAfterStandalone={fromLogin === '1'} />;
}

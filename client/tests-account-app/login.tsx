import { useRouter } from 'expo-router';
import QuizAccountScreen from '@/screens/tests-account-offline';

export default function StandaloneQuizLogin() {
  const router = useRouter();
  return <QuizAccountScreen standalone
    onStandaloneComplete={() => router.replace({ pathname: '/', params: { fromLogin: '1' } })}
    onStandaloneCancel={() => router.replace('/')}
  />;
}

import { useRouter } from 'expo-router';
import QuizAccountScreen from '@/screens/tests-account-offline';

export default function StandaloneQuizLogin() {
  const router = useRouter();
  const chatEntry = typeof window !== 'undefined' && window.location.search === '?entry=chat';
  const goHome = (verified: boolean) => {
    // Use the canonical web path: moving through the router can strip the
    // Expo base or carry the login screen's params into the home screen.
    if (typeof window !== 'undefined') {
      window.location.replace(chatEntry ? '/demo?preview=chat' : verified ? '/ceshi/?fromLogin=1' : '/ceshi/');
      return;
    }
    router.replace('/');
  };
  return <QuizAccountScreen standalone chatEntry={chatEntry}
    onStandaloneComplete={() => goHome(true)}
    onStandaloneCancel={() => goHome(false)}
  />;
}

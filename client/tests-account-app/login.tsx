import { useRouter } from 'expo-router';
import QuizAccountScreen from '@/screens/tests-account-offline';

export default function StandaloneQuizLogin() {
  const router = useRouter();
  const goHome = (verified: boolean) => {
    // Use the canonical web path: moving through the router can strip the
    // Expo base or carry the login screen's params into the home screen.
    if (typeof window !== 'undefined') {
      window.location.replace(verified ? '/ceshi/?fromLogin=1' : '/ceshi/');
      return;
    }
    router.replace('/');
  };
  return <QuizAccountScreen standalone
    onStandaloneComplete={() => goHome(true)}
    onStandaloneCancel={() => goHome(false)}
  />;
}

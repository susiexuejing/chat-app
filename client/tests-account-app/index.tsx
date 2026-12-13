import QuizAccountScreen from '@/screens/tests-account-offline';

export default function QuizHome() {
  // The exact URL marker requests a session read. It is never a login proof.
  const returningFromLogin = typeof window !== 'undefined'
    && window.location.pathname === '/ceshi/'
    && window.location.search === '?fromLogin=1';
  return <QuizAccountScreen restoreAfterStandalone={returningFromLogin} />;
}

import { features } from '@/lib/server/env';
import { hostRole } from '@/lib/server/session';
import HostLogin from './HostLogin';
import Dashboard from './Dashboard';
import '../game.css';

export const metadata = { title: 'Teacher view · Strichwort' };

export default async function HostPage() {
  const role = await hostRole();
  // The demo code is published on purpose (judges); empty env = no demo option.
  const demoCode = (process.env.HOST_DEMO_CODE ?? '').trim();
  return (
    <div className="g-app">
      <header className="g-top">
        <a className="g-logo" href="/" style={{ textDecoration: 'none' }}>
          <i /> Strichwort
        </a>
        <span className="g-kicker">Teacher view{role === 'demo' ? ' · demo access' : ''}</span>
      </header>
      {role ? <Dashboard clickhouse={features.clickhouse} demo={role === 'demo'} /> : <HostLogin twofa={features.vonage} demoCode={demoCode} />}
    </div>
  );
}

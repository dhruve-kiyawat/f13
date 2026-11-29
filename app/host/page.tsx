import { features } from '@/lib/server/env';
import { isHost } from '@/lib/server/session';
import HostLogin from './HostLogin';
import Dashboard from './Dashboard';
import '../game.css';

export const metadata = { title: 'Teacher view · Strichwort' };

export default async function HostPage() {
  const authed = await isHost();
  return (
    <div className="g-app">
      <header className="g-top">
        <a className="g-logo" href="/" style={{ textDecoration: 'none' }}>
          <i /> Strichwort
        </a>
        <span className="g-kicker">Teacher view</span>
      </header>
      {authed ? <Dashboard clickhouse={features.clickhouse} /> : <HostLogin twofa={features.vonage} />}
    </div>
  );
}

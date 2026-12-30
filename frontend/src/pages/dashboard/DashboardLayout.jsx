import { FiActivity, FiBell, FiHome, FiKey, FiMessageSquare, FiPackage, FiShield, FiUser } from 'react-icons/fi';
import { AppShell } from '../../components/layout/AppShell.jsx';
import { Badge } from '../../components/ui/index.js';
import { userAuth } from '../../auth/makeAuth.jsx';
import { daysLeft } from '../../lib/hooks.js';

const NAV = [
  { to: '/dashboard', label: 'Home', icon: FiHome, end: true },
  { to: '/dashboard/setup', label: 'Setup', icon: FiKey },
  { to: '/dashboard/boost', label: 'Boosting', icon: FiShield },
  { to: '/dashboard/messages', label: 'Messages', icon: FiMessageSquare },
  { to: '/dashboard/items', label: 'Items', icon: FiPackage },
  { to: '/dashboard/alerts', label: 'Alerts', icon: FiBell },
  { to: '/dashboard/limits', label: 'Limits', icon: FiActivity },
  { to: '/dashboard/account', label: 'Account', icon: FiUser },
];

export default function DashboardLayout() {
  const { account, logout } = userAuth.useAuth();
  const a = account.access;
  const badge = a.state === 'trial' ? <Badge tone="warn">Trial: {daysLeft(a.trialEndsAt)} days left</Badge>
    : a.state === 'subscribed' ? <Badge tone="ok">Active</Badge> : <Badge tone="err">Expired</Badge>;
  return <AppShell nav={NAV} email={account.email} badge={badge} onLogout={logout} />;
}

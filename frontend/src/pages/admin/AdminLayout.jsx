import { FiActivity, FiCheckSquare, FiCpu, FiHome, FiList, FiClock, FiRefreshCw, FiSettings, FiShield, FiUsers } from 'react-icons/fi';
import { AppShell } from '../../components/layout/AppShell.jsx';
import { adminAuth } from '../../auth/makeAuth.jsx';

// Each admin only sees the sections their role and section limits allow.
const NAV = [
  { to: '/admin', label: 'Overview', icon: FiHome, end: true },
  { to: '/admin/users', label: 'Users', icon: FiUsers, perm: 'users.read' },
  { to: '/admin/bots', label: 'Bots', icon: FiCpu, perm: 'users.read' },
  { to: '/admin/approvals', label: 'Store approvals', icon: FiCheckSquare, perm: 'stores.read' },
  { to: '/admin/defaults', label: 'New account defaults', icon: FiSettings, perm: 'settings.read' },
  { to: '/admin/activity', label: 'Activity log', icon: FiList, perm: 'users.read' },
  { to: '/admin/trace', label: 'Boost timing', icon: FiClock, perm: 'settings.read' },
  { to: '/admin/updates', label: 'Updates', icon: FiRefreshCw },
  { to: '/admin/limits', label: 'Limits', icon: FiActivity, perm: 'limits.read' },
  { to: '/admin/team', label: 'Admins and roles', icon: FiShield, perm: 'admins.manage' },
];

export const can = (account, perm) => !perm || account.permissions.includes(perm);

export default function AdminLayout() {
  const { account, logout } = adminAuth.useAuth();
  return <AppShell nav={NAV.filter((n) => can(account, n.perm))} email={`${account.email} (${account.role || 'no role'})`} onLogout={logout} />;
}

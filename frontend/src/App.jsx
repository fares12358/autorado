import { Navigate, Route, Routes } from 'react-router-dom';
import { adminAuth, userAuth } from './auth/makeAuth.jsx';
import { AuthFlow } from './components/auth/AuthFlow.jsx';
import { ComingSoon } from './components/layout/PageTitle.jsx';
import Landing from './pages/Landing.jsx';
import DashboardLayout from './pages/dashboard/DashboardLayout.jsx';
import Home from './pages/dashboard/Home.jsx';
import Setup from './pages/dashboard/Setup.jsx';
import UserLimits from './pages/dashboard/Limits.jsx';
import BoostBot from './pages/dashboard/BoostBot.jsx';
import BoostGames from './pages/dashboard/BoostGames.jsx';
import AddGame from './pages/dashboard/AddGame.jsx';
import Messages from './pages/dashboard/Messages.jsx';
import ServicePage from './pages/dashboard/ServicePage.jsx';
import Account from './pages/dashboard/Account.jsx';
import AdminLayout from './pages/admin/AdminLayout.jsx';
import Overview from './pages/admin/Overview.jsx';
import Users from './pages/admin/Users.jsx';
import Approvals from './pages/admin/Approvals.jsx';
import Defaults from './pages/admin/Defaults.jsx';
import AdminLimits from './pages/admin/Limits.jsx';
import Team from './pages/admin/Team.jsx';

function DashboardArea() {
  return (
    <userAuth.Provider>
      <Routes>
        <Route path="login" element={<LoginRoute />} />
        <Route element={<userAuth.Require><DashboardLayout /></userAuth.Require>}>
          <Route index element={<Home />} />
          <Route path="setup" element={<Setup />} />
          <Route path="boost" element={<BoostBot />} />
          <Route path="games" element={<BoostGames />} />
          <Route path="games/add" element={<AddGame />} />
          <Route path="games/:g/:c" element={<ServicePage />} />
          <Route path="messages" element={<Messages />} />
          <Route path="alerts" element={<ComingSoon title="Alerts" text="Telegram and Discord alerts arrive with the worker in phase 4." />} />
          <Route path="limits" element={<UserLimits />} />
          <Route path="account" element={<Account />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Route>
      </Routes>
    </userAuth.Provider>
  );
}
const LoginRoute = () => <AuthFlow realm="user" auth={userAuth} home="/dashboard" />;

function AdminArea() {
  return (
    <adminAuth.Provider>
      <Routes>
        <Route path="login" element={<AuthFlow realm="admin" auth={adminAuth} home="/admin" />} />
        <Route element={<adminAuth.Require><AdminLayout /></adminAuth.Require>}>
          <Route index element={<Overview />} />
          <Route path="users" element={<Users />} />
          <Route path="approvals" element={<Approvals />} />
          <Route path="defaults" element={<Defaults />} />
          <Route path="limits" element={<AdminLimits />} />
          <Route path="team" element={<Team />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Route>
      </Routes>
    </adminAuth.Provider>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/dashboard/*" element={<DashboardArea />} />
      <Route path="/admin/*" element={<AdminArea />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

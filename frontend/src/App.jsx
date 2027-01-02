import Importer from './pages/dashboard/pricing/Importer.jsx';
import PricingPage from './pages/dashboard/pricing/PricingPage.jsx';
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
import Chat from './pages/dashboard/chat/ChatPage.jsx';
import Messages from './pages/dashboard/Messages.jsx';
import ServicePage from './pages/dashboard/ServicePage.jsx';
import Activity from './pages/dashboard/Activity.jsx';
import Alerts from './pages/dashboard/Alerts.jsx';
import Account from './pages/dashboard/Account.jsx';
import Plan from './pages/dashboard/Plan.jsx';
import AdminLayout from './pages/admin/AdminLayout.jsx';
import Overview from './pages/admin/Overview.jsx';
import Users, { UserPage } from './pages/admin/Users.jsx';
import Approvals from './pages/admin/Approvals.jsx';
import Defaults from './pages/admin/Defaults.jsx';
import AdminLimits from './pages/admin/Limits.jsx';
import Bots from './pages/admin/Bots.jsx';
import Team from './pages/admin/Team.jsx';
import AdminActivity from './pages/admin/History.jsx';
import Trace from './pages/admin/Trace.jsx';
import Updates from './pages/Updates.jsx';
import { UpdateGate } from './components/UpdateGate.jsx';

function DashboardArea() {
  return (
    <userAuth.Provider>
      <Routes>
        <Route path="login" element={<LoginRoute />} />
        <Route element={<userAuth.Require><DashboardLayout /></userAuth.Require>}>
          <Route index element={<Home />} />
          <Route path="setup" element={<Setup />} />
          <Route path="updates" element={<Updates />} />
          <Route path="boost" element={<BoostBot />} />
          <Route path="games" element={<BoostGames />} />
          <Route path="games/add" element={<AddGame />} />
          <Route path="games/:g/:c" element={<ServicePage />} />
          <Route path="items" element={<PricingPage kind="items" view="list" />} />
          <Route path="items/pricing" element={<PricingPage kind="items" view="auto" />} />
          <Route path="importer" element={<Importer />} />
          <Route path="topups" element={<PricingPage kind="topups" view="list" />} />
          <Route path="topups/pricing" element={<PricingPage kind="topups" view="auto" />} />
          <Route path="chat" element={<Chat />} />
          <Route path="messages" element={<Messages />} />
          <Route path="alerts" element={<Alerts />} />
          <Route path="activity" element={<Activity />} />
          <Route path="limits" element={<Navigate to="/dashboard/activity?tab=limits" replace />} />
          <Route path="account" element={<Account />} />
          <Route path="plan" element={<Plan />} />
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
          <Route path="users/new" element={<UserPage />} />
          <Route path="users/:id" element={<UserPage />} />
          <Route path="bots" element={<Bots />} />
          <Route path="approvals" element={<Approvals />} />
          <Route path="defaults" element={<Defaults />} />
          <Route path="limits" element={<AdminLimits />} />
          <Route path="activity" element={<AdminActivity />} />
          <Route path="trace" element={<Trace />} />
          <Route path="updates" element={<Updates />} />
          <Route path="team/*" element={<Team />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Route>
      </Routes>
    </adminAuth.Provider>
  );
}

export default function App() {
  return (
    <>
    <UpdateGate />
    <Routes>
      <Route path="/" element={<userAuth.Provider><Landing /></userAuth.Provider>} />
      <Route path="/dashboard/*" element={<DashboardArea />} />
      <Route path="/admin/*" element={<AdminArea />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  );
}

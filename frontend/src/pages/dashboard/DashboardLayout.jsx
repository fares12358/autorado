import { BotShell } from '../../components/layout/BotShell.jsx';
import { SettingsProvider } from '../../settings/SettingsContext.jsx';

export default function DashboardLayout() {
  return <SettingsProvider><BotShell /></SettingsProvider>;
}

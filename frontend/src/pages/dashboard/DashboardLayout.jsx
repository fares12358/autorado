import { BotShell } from '../../components/layout/BotShell.jsx';
import { ChatProvider } from '../../chat/ChatContext.jsx';
import { SettingsProvider } from '../../settings/SettingsContext.jsx';

export default function DashboardLayout() {
  return <SettingsProvider><ChatProvider><BotShell /></ChatProvider></SettingsProvider>;
}

import { Link, useParams } from 'react-router-dom';
import { ComingSoon } from '../../components/layout/PageTitle.jsx';
import { useBot } from '../../settings/SettingsContext.jsx';

export default function ServicePage() {
  const { g, c } = useParams();
  const bot = useBot();
  const d = bot.services.find((x) => x.g === g && x.c === c);
  if (!d) return <p>This request type does not exist. <Link className="underline" to="/dashboard/games">Back to Boost games</Link></p>;
  return <ComingSoon title={`${d.game}: ${d.name}`} text="The price page for this request type arrives in the next slice of phase 5." />;
}

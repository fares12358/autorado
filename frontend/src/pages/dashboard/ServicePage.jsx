import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Switch } from '../../components/ui/index.js';
import { useBot } from '../../settings/SettingsContext.jsx';
import { money, plural, priceState } from '../../settings/paths.js';
import { PriceTab } from './service/PriceTab.jsx';
import { MoreTab, MsgTab, TimeTab, WhoTab } from './service/OtherTabs.jsx';
import { TestPanel } from './service/TestPanel.jsx';

const TABS = [['price', 'Price'], ['time', 'Delivery'], ['who', 'Who you accept'], ['msg', 'Messages'], ['more', 'More']];

// The short line under each tab name.
function sums(d, S, st, bot) {
  const c = S.games[d.g].categories[d.c];
  const some = d.accept.some((a) => (bot.get(d.P + a.list) || []).length);
  const hrs = (c.delivery || {});
  return {
    price: st.empty ? [d.flat ? 'Not set' : plural(st.empty, 'price') + ' missing', true] : [d.flat ? 'Fixed, ' + money(c.fixedPrice) : `All ${d.boxes.length} set`],
    time: [d.flat ? (bot.meta.deliveryOptions.find((o) => o.hours >= c.fixedHours) || {}).label : `${hrs.baseHours || 0} h + ${hrs[d.per] || 0} h per ${d.unit}`],
    who: [some ? 'Some only' : 'Everyone'],
    msg: [`${c.message ? 'Own text' : 'Main text'}, chat ${c.chat && c.chat.enabled ? 'on' : 'off'}`],
    more: ['Rounding, extras'],
  };
}

export default function ServicePage() {
  const { g, c } = useParams();
  const [qs, setQs] = useSearchParams();
  const bot = useBot();
  const d = bot.services.find((x) => x.g === g && x.c === c);
  if (!d || !bot.S.games[g]?.categories[c]) return <p>This request type does not exist. <Link className="underline" to="/dashboard/games">Back to Boost games</Link></p>;
  const tab = TABS.some(([k]) => k === qs.get('tab')) ? qs.get('tab') : 'price';
  const st = priceState(d, bot.S);
  const sm = sums(d, bot.S, st, bot);
  const sibs = bot.services.filter((x) => x.g === g);
  const body = { price: <PriceTab d={d} state={st} />, time: <TimeTab d={d} />, who: <WhoTab d={d} />, msg: <MsgTab d={d} />, more: <MoreTab d={d} /> }[tab];

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="min-w-0">
        <p className="mb-2 text-sm"><Link to="/dashboard/games" className="text-mut hover:underline">Boost games</Link> / {d.game}</p>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h1 className="text-2xl">{d.name}</h1>
          <span className="flex items-center gap-2 text-sm"><span>{st.enabled ? 'On' : 'Off'}</span><Switch label={d.name} on={st.enabled} onChange={(v) => bot.set(d.P + 'enabled', v)} /></span>
        </div>
        {sibs.length > 1 && (
          <div className="mb-3 flex flex-wrap gap-2">
            {sibs.map((x) => (
              <Link key={x.c} to={`/dashboard/games/${g}/${x.c}`} aria-current={x.c === c ? 'page' : undefined}
                className={`rounded-full border px-3 py-1 text-sm ${x.c === c ? 'border-acc bg-acc font-semibold text-ink' : 'border-line hover:border-acc-t'}`}>
                {x.name} <i className={`ms-1 inline-block size-2 rounded-full ${priceState(x, bot.S).tone === 'ready' ? 'bg-ok' : priceState(x, bot.S).tone === 'need' ? 'bg-warn' : 'bg-mut'}`} />
              </Link>
            ))}
          </div>
        )}
        <div role="tablist" className="mb-4 flex gap-2 overflow-auto">
          {TABS.map(([k, t]) => (
            <button key={k} role="tab" aria-selected={k === tab} onClick={() => setQs(k === 'price' ? {} : { tab: k })}
              className={`min-w-28 cursor-pointer rounded-xl border p-2.5 text-start ${k === tab ? 'border-acc bg-soft' : 'border-line hover:border-acc-t'}`}>
              <b className="block text-sm">{t}</b><small className={sm[k][1] ? 'text-warn' : 'text-mut'}>{sm[k][0]}</small>
            </button>
          ))}
        </div>
        <div role="tabpanel">{body}</div>
      </div>
      <TestPanel key={g + c} d={d} />
    </div>
  );
}

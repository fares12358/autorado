import { useState } from 'react';
import { ChatImage } from '../../../components/ChatImage.jsx';
import { Switch, SetRow } from '../../../components/ui/index.js';
import { useBot } from '../../../settings/SettingsContext.jsx';
import { get } from '../../../settings/paths.js';
import { Block, PNum, PSelect, PSwitch, PText, cls } from './fields.jsx';

export function TimeTab({ d }) {
  const bot = useBot();
  const P = d.P;
  if (d.flat) {
    return (
      <Block title="Delivery time" help="This service has one fixed time.">
        <SetRow title="Delivery time"><PSelect p={P + 'fixedHours'} label="Delivery time" options={bot.meta.deliveryOptions.map((o) => [o.hours, o.label])} /></SetRow>
      </Block>
    );
  }
  const duoP = P + (d.old ? 'delivery.completionMult.duo' : 'delivery.duoPct');
  const duo = bot.get(duoP);
  return (
    <Block title="Delivery time" help={`Start time plus time for each ${d.unit}. Eldorado has fixed times, so the bot rounds up: 17 hours becomes 1 day.`}>
      <SetRow title="Start with"><PNum p={P + 'delivery.baseHours'} post="hours" label="Start hours" placeholder="0" /></SetRow>
      <SetRow title={`Add for each ${d.unit}`}><PNum p={P + 'delivery.' + d.per} post="hours" label="Hours each" placeholder="0" /></SetRow>
      {!d.noDuo && (
        <SetRow title="Duo takes longer">
          <PNumDuo old={d.old} value={duo} onChange={(v) => bot.set(duoP, d.old ? 1 + (v || 0) / 100 : v)} />
        </SetRow>
      )}
      <SetRow title="Shortest time"><PNum p={P + 'delivery.minHours'} post="hours" label="Shortest" /></SetRow>
      <SetRow title="Longest time"><PNum p={P + 'delivery.maxHours'} post="hours" label="Longest" /></SetRow>
    </Block>
  );
}
function PNumDuo({ old, value, onChange }) {
  const shown = old ? (value == null ? 0 : Math.round((value - 1) * 100)) : value;
  return <PctBox value={shown} onChange={onChange} />;
}
import { Num } from './fields.jsx';
const PctBox = ({ value, onChange }) => <Num pre="+" post="%" label="Duo percent" value={value} onChange={onChange} />;

// Who you accept: switch off what you do not take (an empty list means everyone).
function AcceptList({ d, a }) {
  const bot = useBot();
  const path = d.P + a.list;
  const list = bot.get(path) || [];
  const lc = (x) => String(x).toLowerCase();
  const isOn = (v, t) => !list.length || list.some((x) => lc(x) === lc(v) || lc(x) === lc(t));
  const toggle = (v, t, on) => {
    const all = a.opts.map(([x]) => x);
    const cur = list.length ? all.filter((x, i) => isOn(x, a.opts[i][1])) : all;
    const next = on ? [...new Set([...cur, v])] : cur.filter((x) => x !== v);
    if (!next.length) return;
    bot.set(path, next.length === all.length ? [] : next);
  };
  return (
    <Block title={a.label} help={`Switch off what you do not take.${a.add ? ' Add dollars where the job is worth more.' : ''}`}>
      {a.opts.map(([v, t]) => {
        const on = isOn(v, t);
        return (
          <div key={v} className={`flex items-center gap-3 border-b border-line py-2 last:border-0 ${on ? '' : 'opacity-60'}`}>
            <Switch label={t} on={on} onChange={(x) => toggle(v, t, x)} />
            <span className="flex-1">{t}</span>
            {a.add ? <PNum p={`${d.P}${a.add}.${v}`} pre="+ $" label={`Extra for ${t}`} placeholder="0" /> : null}
          </div>
        );
      })}
    </Block>
  );
}

export function WhoTab({ d }) {
  const bot = useBot();
  const P = d.P;
  const blocked = (bot.get(P + 'filters.blockedBuyers') || []).join(', ');
  const [text, setText] = useState(blocked);
  return (
    <>
      {!(d.flat && d.kind !== 'fixed') && d.accept.map((a) => <AcceptList key={a.label} d={d} a={a} />)}
      {!d.flat && (
        <Block title="Job size" help="Jobs outside these sizes are skipped.">
          <SetRow title="Smallest job"><PNum p={P + 'filters.' + d.min} post={d.unit + 's'} label="Smallest" placeholder="any" /></SetRow>
          <SetRow title="Biggest job"><PNum p={P + 'filters.' + d.max} post={d.unit + 's'} label="Biggest" placeholder="any" /></SetRow>
          {d.type === 'rankLadder' && <SetRow title="Highest rank you boost to"><PSelect p={P + 'filters.maxDesiredTier'} label="Highest rank" options={[['', 'Any rank'], ...bot.meta.ranks.map((r) => [r, r])]} /></SetRow>}
        </Block>
      )}
      <Block title="Blocked buyers" help="The bot never answers these names. Separate them with commas.">
        <input aria-label="Blocked buyers" value={text} className={`${cls} w-full`}
          onChange={(e) => { setText(e.target.value); bot.set(P + 'filters.blockedBuyers', e.target.value.split(',').map((x) => x.trim()).filter(Boolean)); }} />
      </Block>
    </>
  );
}

export function MsgTab({ d }) {
  const bot = useBot();
  const P = d.P;
  const chatOn = !!bot.get(P + 'chat.enabled');
  return (
    <>
      <Block title="Offer message" help="Leave empty to use your main message.">
        <PText p={P + 'message'} label="Offer message" placeholder={bot.S.message} />
      </Block>
      <Block title="Chat after the offer">
        <SetRow title="Send a chat message" help="Live only."><PSwitch p={P + 'chat.enabled'} label="Chat" /></SetRow>
        {chatOn && (
          <>
            <SetRow title="Text"><PSelect p={P + 'chat.messageMode'} label="Chat text" options={[['global', 'Main chat message'], ['own', 'Its own text']]} /></SetRow>
            {bot.get(P + 'chat.messageMode') === 'own' && <PText p={P + 'chat.message'} label="Chat text" />}
            <SetRow title="Image"><PSelect p={P + 'chat.imageMode'} label="Chat image" options={[['none', 'No image'], ['global', 'Main image'], ['own', 'Its own image']]} /></SetRow>
            {bot.get(P + 'chat.imageMode') === 'own' && <ChatImage slot={`${d.g}:${d.c}`} title="Its own image" />}
          </>
        )}
      </Block>
    </>
  );
}

const mapText = (m) => Object.entries(m || {}).map(([k, v]) => `${k} = ${v}`).join('\n');
const parseMap = (t) => Object.fromEntries(t.split('\n').map((l) => l.split('=')).filter((x) => x.length === 2 && x[0].trim() && Number.isFinite(parseFloat(x[1]))).map(([k, v]) => [k.trim(), parseFloat(v)]));

function MapBox({ p, title }) {
  const bot = useBot();
  const [t, setT] = useState(mapText(bot.get(p)));
  return (
    <label className="mb-3 grid gap-1 text-sm text-mut">{title}
      <textarea rows={4} aria-label={`${title} multipliers`} value={t} className={`${cls} w-full text-tx`} onChange={(e) => { setT(e.target.value); bot.set(p, parseMap(e.target.value)); }} />
    </label>
  );
}

function Overrides({ p }) {
  const bot = useBot();
  const [t, setT] = useState(JSON.stringify(bot.get(p) || [], null, 2));
  const [bad, setBad] = useState('');
  return (
    <>
      <textarea rows={8} aria-label="Special cases" value={t} className={`${cls} w-full font-mono text-sm`}
        onChange={(e) => { setT(e.target.value); try { const v = JSON.parse(e.target.value); if (!Array.isArray(v)) throw new Error(); setBad(''); bot.set(p, v); } catch { setBad('This is not a valid list yet. It is saved when it is.'); } }} />
      {bad && <small className="text-err">{bad}</small>}
    </>
  );
}

export function MoreTab({ d }) {
  const bot = useBot();
  const P = d.P;
  const hasMult = d.old && (get(bot.S, P + 'pricing.queueMult') || get(bot.S, P + 'pricing.regionMult'));
  return (
    <>
      {!d.flat && (
        <Block title="Rounding and markup">
          <SetRow title="Round the price to" help="0.5 turns $7.30 into $7.50."><PNum p={P + 'pricing.roundTo'} pre="$" label="Round to" /></SetRow>
          <SetRow title="Extra on every price"><PNum p={P + 'pricing.markupPct'} pre="+" post="%" label="Markup" placeholder="0" /></SetRow>
        </Block>
      )}
      {hasMult && (
        <Block title="Price by queue and region" help="One per line, like flex = 0.85. The word is looked for inside the queue or region name. 1 keeps the price, 1.1 adds 10%.">
          <MapBox p={P + 'pricing.queueMult'} title="Queue" /><MapBox p={P + 'pricing.regionMult'} title="Region" />
        </Block>
      )}
      {!d.old && !d.flat && d.accept.some((a) => a.add) && (
        <Block title="Extra percent" help="Add a percent instead of dollars for some choices. Empty means nothing extra.">
          {d.accept.map((a) => (
            <div key={a.label}><h3 className="mt-3 mb-1">{a.label}</h3>
              {a.opts.map(([v, t]) => <SetRow key={v} title={t}><PNum p={`${P}extraPct.${a.label}.${v}`} pre="+" post="%" label={`Extra percent for ${t}`} placeholder="0" /></SetRow>)}
            </div>
          ))}
        </Block>
      )}
      {!d.old && (
        <Block title="When Eldorado sends an unknown value">
          <SetRow title="What to do" help="Sometimes a value arrives in the wrong field. A wrong rank or item is always skipped."><PSelect p={P + 'onUnknown'} label="Unknown value" options={[['offer', 'Offer the highest price'], ['skip', 'Skip the request']]} /></SetRow>
        </Block>
      )}
      {d.kind !== 'fixed' && (
        <Block title="Special cases" help="For experts. A JSON list that changes the price or time for some requests."><Overrides p={P + 'overrides'} /></Block>
      )}
    </>
  );
}

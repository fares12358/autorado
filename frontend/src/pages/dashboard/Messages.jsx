import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { Card, SetRow } from '../../components/ui/index.js';
import { useBot } from '../../settings/SettingsContext.jsx';
import { ChatImage } from '../../components/ChatImage.jsx';
import { NumberBox } from './BoostBot.jsx';

const WORDS = ['buyer', 'currentRank', 'desiredRank', 'region', 'queue', 'completion', 'price', 'delivery'];
const SAMPLE = { buyer: 'nova_77', currentRank: 'Gold I', desiredRank: 'Platinum II', region: 'Europe West', queue: 'Ranked Solo/Duo', completion: 'Solo', price: '20', delivery: '1 day' };
const preview = (t) => String(t || '').replace(/\{(\w+)\}/g, (m, k) => SAMPLE[k] || m);
const words = (w) => w.replace(/([A-Z])/g, ' $1').toLowerCase();

function MessageBox({ title, note, path, list }) {
  const bot = useBot();
  const value = bot.get(path) || '';
  const insert = (w) => bot.set(path, (value + `{${w}}`).slice(0, 500));
  return (
    <Card title={title} className="mb-4">
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <p className="mb-2 text-sm text-mut">{note}</p>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {list.map((w) => <button key={w} type="button" onClick={() => insert(w)} className="cursor-pointer rounded-full border border-line px-2.5 py-0.5 text-xs hover:border-acc-t">{words(w)}</button>)}
          </div>
          <textarea aria-label={title} rows={6} maxLength={500} value={value} onChange={(e) => bot.set(path, e.target.value)}
            className="w-full rounded-lg border border-line bg-surface px-3 py-2 focus:border-acc-t" />
          <small className="text-mut">{value.length} of 500 characters</small>
        </div>
        <div className="rounded-xl bg-card2 p-3"><small className="text-mut">What the buyer reads</small><p className="mt-1 whitespace-pre-wrap">{preview(value)}</p></div>
      </div>
    </Card>
  );
}

export default function Messages() {
  const bot = useBot();
  return (
    <>
      <PageTitle title="Messages" />
      <p className="-mt-3 mb-4 text-mut">Every service uses these two messages. A service can have its own text on its Messages tab.</p>
      <MessageBox title="Offer message" note="Sent inside every offer. Click a word to insert it." path="message" list={WORDS} />
      <MessageBox title="Chat message" note="Sent in the Eldorado chat after an offer, for services with chat on. Live only." path="chatMessage" list={WORDS.filter((w) => !['queue', 'completion'].includes(w))} />
      <Card title="Chat image" className="mb-4">
        <p className="mb-3 text-sm text-mut">One picture sent after the chat message, for services whose Image setting is “Main image”.</p>
        <ChatImage slot="global" title="Main image" />
      </Card>
      <Card title="Chat timing">
        <SetRow title="Wait before opening the chat"><NumberBox label="Seconds" unit="seconds" value={bot.S.chatDelaySeconds} onChange={(v) => bot.set('chatDelaySeconds', v)} /></SetRow>
      </Card>
    </>
  );
}

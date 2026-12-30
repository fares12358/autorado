import { api } from '../../api/client.js';
import { Card, Field } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { userAuth } from '../../auth/makeAuth.jsx';
import { useAction } from '../../lib/hooks.js';

export default function Account() {
  const { account, reload } = userAuth.useAuth();
  const setLang = useAction(async (language) => { await api.patch('/api/me', { language }); await reload(); });
  return (
    <>
      <PageTitle title="Account" />
      <Card className="max-w-lg">
        <div className="grid gap-4">
          <Field label="Email"><div>{account.email}</div></Field>
          <Field label="Language" hint="The full Arabic version (right to left) arrives in phase 5.">
            <select className="min-h-10 rounded-lg border border-line bg-surface px-3" value={account.language} onChange={(e) => setLang.run(e.target.value)}>
              <option value="en">English</option><option value="ar">العربية</option>
            </select>
          </Field>
        </div>
      </Card>
    </>
  );
}

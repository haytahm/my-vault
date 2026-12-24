import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Field, SecretInput } from './bits';
import { t } from './env';

/** On GitHub Pages the account name is the first part of the address. */
const guess = () => (location.hostname.endsWith('.github.io') ? `${location.hostname.split('.')[0]}/my-vault-data` : '');

export function useTarget() {
  const [repo, setRepo] = useState(guess);
  const [token, setToken] = useState('');
  const match = repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$|\/$/, '').match(/^([\w-]+)\/([\w.-]+)$/);
  return {
    repo, setRepo, token, setToken, ok: !!match && token.trim().length > 20,
    value: { owner: match?.[1] ?? '', repo: match?.[2] ?? '', token: token.trim() },
  };
}

export function TargetFields({ repo, setRepo, token, setToken }: ReturnType<typeof useTarget>) {
  const owner = repo.split('/')[0];
  const url = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({ name: 'my-vault', description: 'My Vault sync', contents: 'write', expires_in: '366', ...(owner ? { target_name: owner } : {}) })}`;
  return (
    <>
      <Field label={t('مستودع البيانات الخاص', 'Private data repository')}>
        {(id) => <input id={id} dir="ltr" placeholder="name/my-vault-data" value={repo} onChange={(e) => setRepo(e.target.value)} />}
      </Field>
      <details className="guide" open={!token}>
        <summary>{t('كيف أنشئ رمز GitHub؟', 'How do I create the GitHub token?')}</summary>
        <ol>
          <li><a href={url} target="_blank" rel="noopener noreferrer">{t('افتح صفحة إنشاء الرمز', 'Open the token page')} <ExternalLink /></a></li>
          <li>{t('في Repository access اختر Only select repositories، ثم مستودع البيانات وحده.', 'Under Repository access choose Only select repositories, then the data repository alone.')}</li>
          <li>{t('في Permissions تأكد أن Contents هي Read and write.', 'Under Permissions check that Contents is Read and write.')}</li>
          <li>{t('اضغط Generate token وانسخ الرمز والصقه هنا.', 'Press Generate token, copy it and paste it here.')}</li>
        </ol>
      </details>
      <Field label={t('رمز GitHub', 'GitHub token')} hint={t('يُحفظ مشفّراً داخل خزنتك.', 'Stored encrypted inside your vault.')}>
        {(id) => <SecretInput id={id} value={token} onValue={setToken} autoComplete="off" placeholder="github_pat_…" />}
      </Field>
    </>
  );
}

import { useState } from 'react';
import { Copy, RefreshCw } from 'lucide-react';
import { generatePhrase, generateRandom, PHRASE_DEFAULT, phraseBits, RANDOM_DEFAULT, randomBits } from '../core/generator';
import { level } from '../core/strength';
import { Choice, Dial, Glyphs, LEVELS, Switch } from './bits';
import { copy, t } from './env';

export function Generator({ onUse, useText }: { onUse?: (password: string) => void; useText?: string }) {
  const [mode, setMode] = useState<'random' | 'phrase'>('random');
  const [random, setRandom] = useState(RANDOM_DEFAULT);
  const [phrase, setPhrase] = useState(PHRASE_DEFAULT);
  const make = (m = mode, r = random, p = phrase) => (m === 'random' ? generateRandom(r) : generatePhrase(p));
  const [text, setText] = useState(() => make());
  const bits = mode === 'random' ? randomBits(random) : phraseBits(phrase);
  const l = level(bits);
  const kinds = (['upper', 'lower', 'digits', 'symbols'] as const);
  const updateRandom = (patch: Partial<typeof random>) => {
    const next = { ...random, ...patch };
    if (!kinds.some((k) => next[k])) return;
    setRandom(next); setText(make('random', next));
  };
  const updatePhrase = (patch: Partial<typeof phrase>) => { const next = { ...phrase, ...patch }; setPhrase(next); setText(make('phrase', random, next)); };

  return (
    <div className="generator">
      <div className="gen-result">
        <Dial value={Math.min(1, bits / 128)} tone={l}><strong>{Math.round(bits)}</strong><small>{t('بت', 'bits')}</small></Dial>
        <div className="gen-text">
          <p className={`tone-${l} gen-level`}>{LEVELS()[l]}</p>
          <output aria-live="polite" data-testid="generated"><Glyphs text={text} /></output>
          <div className="row">
            {onUse
              ? <button className="primary" type="button" onClick={() => onUse(text)}>{useText ?? t('استخدمها', 'Use it')}</button>
              : <button className="primary" type="button" onClick={() => void copy(text, t('كلمة المرور', 'Password'), true)}><Copy />{t('نسخ', 'Copy')}</button>}
            <button type="button" onClick={() => setText(make())}><RefreshCw />{t('غيرها', 'Another')}</button>
          </div>
        </div>
      </div>
      <Choice label={t('النوع', 'Kind')} value={mode} onChange={(m) => { setMode(m); setText(make(m)); }}
        options={[['random', t('أحرف عشوائية', 'Random characters')], ['phrase', t('عبارة سهلة الحفظ', 'Easy to remember')]]} />
      {mode === 'random' ? (
        <div className="options">
          <label className="range"><span>{t('الطول', 'Length')} <b>{random.length}</b></span>
            <input type="range" min={8} max={64} value={random.length} onChange={(e) => updateRandom({ length: +e.target.value })} /></label>
          <Switch label={t('أحرف كبيرة A–Z', 'Capital letters A–Z')} checked={random.upper} onChange={(upper) => updateRandom({ upper })} />
          <Switch label={t('أحرف صغيرة a–z', 'Small letters a–z')} checked={random.lower} onChange={(lower) => updateRandom({ lower })} />
          <Switch label={t('أرقام 0–9', 'Digits 0–9')} checked={random.digits} onChange={(digits) => updateRandom({ digits })} />
          <Switch label={t('رموز !@#', 'Symbols !@#')} checked={random.symbols} onChange={(symbols) => updateRandom({ symbols })} />
          <Switch label={t('بدون أحرف متشابهة', 'No look-alikes')} hint="I l 1 O 0 o" checked={random.clear} onChange={(clear) => updateRandom({ clear })} />
        </div>
      ) : (
        <div className="options">
          <label className="range"><span>{t('عدد الكلمات', 'Words')} <b>{phrase.words}</b></span>
            <input type="range" min={4} max={10} value={phrase.words} onChange={(e) => updatePhrase({ words: +e.target.value })} /></label>
          <Choice label={t('الفاصل', 'Separator')} value={phrase.separator} onChange={(separator) => updatePhrase({ separator })}
            options={[['-', '-'], ['.', '.'], ['_', '_'], [' ', t('مسافة', 'space')]]} />
          <Switch label={t('حرف كبير في بداية الكلمة', 'Capitalise words')} checked={phrase.capitalize} onChange={(capitalize) => updatePhrase({ capitalize })} />
          <Switch label={t('أضف رقماً', 'Add a digit')} checked={phrase.number} onChange={(number) => updatePhrase({ number })} />
        </div>
      )}
    </div>
  );
}

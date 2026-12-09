import { BookOpen, ShieldCheck, AlertTriangle } from 'lucide-react';
import { t, type LangCode } from '../i18n/translations';

interface GuideCardProps {
  lang: LangCode;
  highlighted?: boolean;
}

export function GuideCard({ lang, highlighted = false }: GuideCardProps) {
  return (
    <aside
      id="pixel-guide-card"
      className={`card ${highlighted ? 'guide-focus' : ''}`}
    >
      <div className="banner banner--info" style={{ marginBottom: 14 }}>
        <div className="banner__body">
          <span>{t(lang, 'guide_always_visible')}</span>
        </div>
      </div>

      <div className="chead">
        <div>
          <h2>
            <BookOpen size={18} />
            {t(lang, 'guide_title')}
          </h2>
          <p>{t(lang, 'guide_sub')}</p>
        </div>
      </div>

      <div className="banner banner--warn" style={{ marginBottom: 14 }}>
        <ShieldCheck size={18} style={{ flexShrink: 0, marginTop: 2 }} />
        <div className="banner__body">
          <strong>{t(lang, 'guide_2fa_title')}</strong>
          <span>{t(lang, 'guide_2fa_note')}</span>
        </div>
      </div>

      <ol className="guide-list">
        <li>{t(lang, 'guide1')}</li>
        <li>{t(lang, 'guide2')}</li>
        <li>{t(lang, 'guide3')}</li>
        <li>{t(lang, 'guide4')}</li>
        <li>{t(lang, 'guide5')}</li>
        <li>{t(lang, 'guide6')}</li>
        <li>{t(lang, 'guide7')}</li>
      </ol>

      <div className="banner banner--bad" style={{ marginTop: 14 }}>
        <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
        <div className="banner__body">
          <span>{t(lang, 'guide_warning')}</span>
        </div>
      </div>
    </aside>
  );
}

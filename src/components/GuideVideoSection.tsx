import { ExternalLink, PlayCircle } from 'lucide-react';
import { t, type LangCode } from '../i18n/translations';

export function GuideVideoSection({ lang }: { lang: LangCode }) {
  const resources = [
    {
      title: t(lang, 'video_link_1'),
      host: 'myaccount.google.com/security',
      href: 'https://myaccount.google.com/security',
    },
    {
      title: t(lang, 'video_link_2'),
      host: 'myaccount.google.com/two-step-verification/authenticator',
      href: 'https://myaccount.google.com/two-step-verification/authenticator',
    },
    {
      title: t(lang, 'video_link_3'),
      host: 'pay.google.com/payments/home#settings',
      href: 'https://pay.google.com/payments/home#settings',
    },
    {
      title: t(lang, 'video_link_4'),
      host: 'myaccount.google.com/family/details',
      href: 'https://myaccount.google.com/family/details',
    },
  ];

  return (
    <section id="gmail-guide-video" className="card">
      <div className="chead">
        <div>
          <h2>
            <PlayCircle size={19} />
            {t(lang, 'video_title')}
          </h2>
        </div>
      </div>

      <nav className="resource-grid" aria-label={t(lang, 'video_title')}>
        {resources.map((item) => (
          <a
            key={item.href}
            className="resource-link"
            href={item.href}
            target="_blank"
            rel="noopener noreferrer"
          >
            <strong style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <span>{item.title}</span>
              <ExternalLink size={13} />
            </strong>
            <span>{item.host}</span>
          </a>
        ))}
      </nav>

      <video className="video-player" controls playsInline preload="metadata">
        <source
          src="https://subcription.online/static/g3m-redeem-guide-en.mp4?v=20261123-1"
          type="video/mp4"
        />
        <span>{t(lang, 'video_unsupported')}</span>
      </video>
    </section>
  );
}

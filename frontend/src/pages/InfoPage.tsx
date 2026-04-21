import { Link } from 'react-router-dom';
import { PageShell } from '../components/layout/PageShell';
import { useSiteSettings } from '../context/SiteSettingsContext';

type InfoVariant = 'privacy' | 'terms' | 'contact';

function getContent(websiteName: string): Record<InfoVariant, { title: string; description: string; body: string[] }> {
  return {
    privacy: {
      title: 'Privacy Policy',
      description: `How ${websiteName} collects and uses data for tournament operations.`,
      body: [
        `${websiteName} only collects the data needed to run esports tournaments, support player accounts, and process payouts.`,
        'We do not sell personal data. Tournament and leaderboard data may be visible publicly when you participate in events.',
        'For account or data removal requests, contact support using the contact page.',
      ],
    },
    terms: {
      title: 'Terms of Service',
      description: `Rules for fair participation on ${websiteName}.`,
      body: [
        'Players and organizers must follow all tournament rules, anti-cheat policies, and payout verification requirements.',
        'Any manipulation, fraud, or harassment can result in account suspension and tournament disqualification.',
        `${websiteName} may update these terms when platform rules or regulations change.`,
      ],
    },
    contact: {
      title: 'Contact',
      description: 'Get support for tournament, payment, or account issues.',
      body: [
        'For general support, email support@arenadinner.com.',
        'For organizer verification and payout operations, email ops@arenadinner.com.',
        'For legal and compliance questions, email legal@arenadinner.com.',
      ],
    },
  };
}

function InfoPageContent({ variant }: { variant: InfoVariant }) {
  const { settings } = useSiteSettings();
  const websiteName = settings.website_name || 'ArenaDinner';
  const content = getContent(websiteName)[variant];

  return (
    <PageShell variant="public">
      <div className="max-w-3xl mx-auto px-6 py-12">
        <div className="arena-card p-8">
          <h1 className="font-display text-3xl font-bold text-white mb-2">{content.title}</h1>
          <p className="text-slate-400 mb-8">{content.description}</p>
          <div className="space-y-4">
            {content.body.map((paragraph) => (
              <p key={paragraph} className="text-slate-300 leading-relaxed">
                {paragraph}
              </p>
            ))}
          </div>
          <div className="mt-8 pt-6 border-t border-arena-border">
            <Link to="/" className="text-gold-400 hover:text-gold-300 font-semibold transition-colors">
              Back to Home
            </Link>
          </div>
        </div>
      </div>
    </PageShell>
  );
}

export function PrivacyPage() {
  return <InfoPageContent variant="privacy" />;
}

export function TermsPage() {
  return <InfoPageContent variant="terms" />;
}

export function ContactPage() {
  return <InfoPageContent variant="contact" />;
}

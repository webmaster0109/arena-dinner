import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BadgeCheck,
  Ban,
  CheckCircle2,
  ClipboardCheck,
  Cookie,
  CreditCard,
  Database,
  Eye,
  FileText,
  Gamepad2,
  Gavel,
  Handshake,
  Lock,
  Mail,
  Medal,
  Scale,
  Shield,
  ShieldCheck,
  Sparkles,
  Trophy,
  UserCheck,
  Wallet,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import { useSiteSettings } from '../context/SiteSettingsContext';

type InfoVariant = 'terms' | 'privacy' | 'fair-play';

interface PolicySection {
  title: string;
  icon: LucideIcon;
  body: string[];
}

interface PolicyContent {
  eyebrow: string;
  title: string;
  accent: string;
  description: string;
  updated: string;
  heroIcon: LucideIcon;
  stats: Array<{ label: string; value: string; icon: LucideIcon }>;
  commitments: Array<{ title: string; copy: string; icon: LucideIcon }>;
  sections: PolicySection[];
  notice: {
    title: string;
    copy: string;
    icon: LucideIcon;
  };
}

function getPolicyContent(websiteName: string, supportEmail: string): Record<InfoVariant, PolicyContent> {
  return {
    terms: {
      eyebrow: 'Platform Rules · Players',
      title: 'Terms & Conditions',
      accent: 'Compete with clear rules.',
      description: `${websiteName} runs skill-based esports tournaments, wallets, organizer tools, prize distribution, and support workflows. These terms explain how players, captains, organizers, and admins should use the platform.`,
      updated: 'April 27, 2026',
      heroIcon: FileText,
      stats: [
        { label: 'Applies To', value: 'All accounts', icon: UserCheck },
        { label: 'Coverage', value: 'Tournaments + wallets', icon: Wallet },
        { label: 'Rule Type', value: 'Skill competition', icon: Trophy },
      ],
      commitments: [
        {
          title: 'Transparent Entries',
          copy: 'Entry fees, prize pools, team slots, match timing, and payout rules should be visible before a player registers.',
          icon: ClipboardCheck,
        },
        {
          title: 'Verified Operations',
          copy: 'Organizers are responsible for accurate brackets, room details, leaderboard updates, and dispute handling.',
          icon: BadgeCheck,
        },
        {
          title: 'Wallet Integrity',
          copy: 'Deposits, refunds, winnings, and withdrawals must pass platform checks and payment-provider verification.',
          icon: CreditCard,
        },
      ],
      sections: [
        {
          title: 'Account Eligibility',
          icon: UserCheck,
          body: [
            `You must provide accurate account information when joining ${websiteName}. One person should not operate multiple accounts to gain unfair tournament access, bonus eligibility, or leaderboard advantage.`,
            'Players must be at least 18 years old to participate in paid tournaments, wallet deposits, withdrawals, or prize-linked events. If local law requires a higher minimum age, that higher age applies.',
            'You are responsible for keeping your login details, OTPs, device access, game IDs, and payment credentials secure.',
          ],
        },
        {
          title: 'Tournament Participation',
          icon: Gamepad2,
          body: [
            'Players and teams must follow tournament-specific rules, lobby timing, game mode, device requirements, scoring format, map order, room credentials, and admin instructions.',
            'Late joins, incorrect rosters, fake game IDs, account sharing, unauthorized substitutions, and abusive communication may lead to slot cancellation or disqualification.',
            'Tournament formats, slots, prize pools, and schedules may change when required for operational, technical, legal, or game-publisher reasons.',
          ],
        },
        {
          title: 'Payments, Refunds, and Prizes',
          icon: Wallet,
          body: [
            'Entry fees and wallet transactions may be processed through integrated payment partners such as Cashfree or other providers configured by the platform.',
            'Refund eligibility depends on tournament status, cancellation reason, payment capture status, and organizer/admin approval. Completed or disqualified entries may not qualify for refund.',
            'Prize payouts are distributed according to published tournament rules, final verified standings, MVP rules where applicable, and anti-fraud checks.',
          ],
        },
        {
          title: 'Organizer Responsibilities',
          icon: Handshake,
          body: [
            'Organizers must publish accurate event details, maintain fair room access, validate results, resolve disputes in good faith, and avoid misleading prize or schedule claims.',
            'Organizers must not manipulate brackets, alter prize distribution unfairly, share room credentials improperly, or favor specific teams.',
            `${websiteName} may pause organizer features, hold payouts, review events, or remove tournament listings if risk, fraud, or rule abuse is detected.`,
          ],
        },
        {
          title: 'Suspension and Enforcement',
          icon: Gavel,
          body: [
            'Accounts may be warned, restricted, suspended, or permanently banned for fraud, cheating, harassment, payment abuse, fake identity, chargeback misuse, or repeated rule violations.',
            'The platform may reverse suspicious rewards, freeze wallet movement, request additional verification, or escalate cases to payment partners when required.',
            'Final decisions may rely on match evidence, logs, screenshots, payment records, organizer reports, player reports, and admin review.',
          ],
        },
      ],
      notice: {
        title: 'Important Notice',
        copy: 'These terms are a product policy template for this platform experience and should be reviewed by a qualified legal professional before production launch.',
        icon: AlertTriangle,
      },
    },
    privacy: {
      eyebrow: 'Data Use · Security · Player Trust',
      title: 'Privacy Policy',
      accent: 'Your data powers safe tournaments.',
      description: `${websiteName} collects only the information needed to operate accounts, teams, tournaments, leaderboards, payments, support tickets, and fraud prevention.`,
      updated: 'April 27, 2026',
      heroIcon: Shield,
      stats: [
        { label: 'Primary Data', value: 'Account + gameplay', icon: Database },
        { label: 'Payment Use', value: 'Verification only', icon: CreditCard },
        { label: 'Public Data', value: 'Ranks + teams', icon: Eye },
      ],
      commitments: [
        {
          title: 'No Data Selling',
          copy: 'Personal information is not sold. Data is used to run the esports platform, prevent abuse, and support users.',
          icon: ShieldCheck,
        },
        {
          title: 'Payment-Safe Design',
          copy: 'Payment flows use provider-side verification. Sensitive payment data should stay with payment processors wherever possible.',
          icon: Lock,
        },
        {
          title: 'Visible Competition Data',
          copy: 'Team names, rankings, match results, and public leaderboard data may be shown to keep tournaments transparent.',
          icon: Trophy,
        },
      ],
      sections: [
        {
          title: 'Information We Collect',
          icon: Database,
          body: [
            'We may collect account details such as username, email, role, profile information, game IDs, team/clan details, captaincy requests, support messages, and uploaded images.',
            'Tournament activity may include registrations, team rosters, match scores, kill feed events, leaderboard entries, disputes, refunds, and prize payout records.',
            'Payment and wallet activity may include transaction references, status, amount, method, timestamps, payout destination metadata, and verification outcomes.',
          ],
        },
        {
          title: 'How We Use Information',
          icon: ClipboardCheck,
          body: [
            'Information is used to authenticate users, register teams, manage tournaments, prevent duplicate or fraudulent entries, calculate standings, process payouts, and respond to support requests.',
            'Operational data helps admins reconcile payments, investigate disputes, detect suspicious behavior, and improve platform reliability.',
            'Public-facing tournament data may be used in leaderboards, event pages, winner cards, news pages, and promotional summaries.',
          ],
        },
        {
          title: 'Cookies and Local Storage',
          icon: Cookie,
          body: [
            'The app may use browser storage for session tokens, device identifiers, user preferences, sidebar state, and performance-related UI behavior.',
            'Authentication tokens should be treated as sensitive. Avoid using shared or public devices for wallet and tournament accounts.',
            'You can clear browser storage, but doing so may sign you out or reset interface preferences.',
          ],
        },
        {
          title: 'Service Providers',
          icon: CreditCard,
          body: [
            'Payment providers, email/OTP services, storage providers, hosting providers, analytics tools, and security systems may process data needed to deliver the platform.',
            'These providers should only receive data relevant to their function, such as verifying a payment, sending an OTP, storing an image, or hosting the application.',
            'Payment-provider policies may also apply when using deposits, withdrawals, and prize payouts.',
          ],
        },
        {
          title: 'Data Rights and Requests',
          icon: Mail,
          body: [
            `For account support, correction, export, or deletion requests, contact ${supportEmail}. We may need to retain some records for legal, fraud-prevention, tax, payment, or dispute-resolution reasons.`,
            'Deletion of tournament data may be limited where the data is required for public standings, payout history, organizer records, or audit trails.',
            'We aim to respond to reasonable data requests after verifying account ownership.',
          ],
        },
      ],
      notice: {
        title: 'Privacy Review',
        copy: 'Before launch, align this policy with your actual hosting, analytics, payment, KYC, email, and storage vendors.',
        icon: ShieldCheck,
      },
    },
    'fair-play': {
      eyebrow: 'Anti-Cheat · Integrity · Disputes',
      title: 'Fair Play Policy',
      accent: 'Win clean or not at all.',
      description: `${websiteName} is built for competitive mobile esports. This policy defines unacceptable behavior, evidence standards, reporting flows, and penalties for unfair play.`,
      updated: 'April 27, 2026',
      heroIcon: Medal,
      stats: [
        { label: 'Cheating', value: 'Zero tolerance', icon: Ban },
        { label: 'Evidence', value: 'Logs + media', icon: ClipboardCheck },
        { label: 'Goal', value: 'Clean lobbies', icon: Sparkles },
      ],
      commitments: [
        {
          title: 'Equal Lobby Access',
          copy: 'Room IDs, passwords, timing, and tournament instructions must be shared consistently with eligible teams.',
          icon: ShieldCheck,
        },
        {
          title: 'Evidence-Based Decisions',
          copy: 'Disputes should be resolved using match screenshots, recordings, score logs, admin notes, and payment history.',
          icon: FileText,
        },
        {
          title: 'Respectful Competition',
          copy: 'Harassment, threats, hate speech, targeted abuse, and intimidation are not part of competitive play.',
          icon: Handshake,
        },
      ],
      sections: [
        {
          title: 'Cheating and Exploits',
          icon: Ban,
          body: [
            'Using hacks, scripts, modified APKs, emulators where prohibited, recoil tools, wallhacks, unauthorized overlays, bug exploits, or third-party competitive advantages is not allowed.',
            'Players must not collude with opponents, intentionally feed points, share private room credentials, stream-snipe where rules prohibit it, or manipulate match outcomes.',
            'Any attempt to bypass bans, hide identity, or re-enter events through another account may increase penalties.',
          ],
        },
        {
          title: 'Roster and Identity Integrity',
          icon: UserCheck,
          body: [
            'Teams must use registered rosters and correct in-game names/IDs. Substitutions are allowed only when the tournament rules or organizer approval permit them.',
            'Account sharing, smurfing to avoid restrictions, fake captain approvals, or playing under another person’s identity may result in disqualification.',
            'Captains are responsible for their roster’s conduct, lobby readiness, and communication with tournament officials.',
          ],
        },
        {
          title: 'Result Verification',
          icon: ClipboardCheck,
          body: [
            'Standings may be verified through organizer controls, screenshots, recordings, kill feed data, placement data, and admin review.',
            'Players should preserve match evidence until results are finalized and payout windows are complete.',
            'If automated or manual scores conflict, admins may delay payouts while evidence is reviewed.',
          ],
        },
        {
          title: 'Reports and Disputes',
          icon: AlertTriangle,
          body: [
            'Reports should include tournament name, match time, team/player details, screenshots, recordings, and a concise explanation of the issue.',
            'False reports, edited evidence, harassment through reports, or repeated bad-faith disputes can result in account penalties.',
            'Disputes should be raised within the tournament’s stated window. Late reports may be rejected if results and payouts are already finalized.',
          ],
        },
        {
          title: 'Penalties',
          icon: Scale,
          body: [
            'Possible penalties include warnings, score adjustment, match replay, prize hold, prize reversal, disqualification, wallet restriction, temporary suspension, or permanent ban.',
            'Severity depends on intent, evidence quality, competitive impact, payment impact, prior history, and organizer/admin findings.',
            `${websiteName} may publish limited enforcement outcomes where needed to protect tournament integrity and community trust.`,
          ],
        },
      ],
      notice: {
        title: 'Clean Competition Standard',
        copy: 'A fair lobby is more valuable than a fast result. Admins may delay standings or payouts when integrity checks are active.',
        icon: ShieldCheck,
      },
    },
  };
}

export function PolicyPage({ variant }: { variant: InfoVariant }) {
  const { settings } = useSiteSettings();
  const websiteName = settings.website_name || 'ArenaDinner';
  const supportEmail = 'support@uprisingesports.in';
  const content = getPolicyContent(websiteName, supportEmail)[variant];
  const HeroIcon = content.heroIcon;
  const pageLinks: Array<{ label: string; path: string; active: boolean }> = [
    { label: 'Terms', path: '/terms', active: variant === 'terms' },
    { label: 'Privacy', path: '/privacy', active: variant === 'privacy' },
    { label: 'Fair Play', path: '/fair-play', active: variant === 'fair-play' },
  ];
  const NoticeIcon = content.notice.icon;

  return (
    <PageShell variant="public">
      <main className="relative overflow-hidden bg-[#050608]">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_16%_10%,rgba(212,255,58,0.13),transparent_34%),radial-gradient(circle_at_88%_6%,rgba(14,165,233,0.14),transparent_30%),linear-gradient(180deg,rgba(255,255,255,0.025),transparent_32%)]" />
        <div className="absolute inset-0 opacity-[0.07] bg-[linear-gradient(rgba(255,255,255,0.12)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.12)_1px,transparent_1px)] bg-[size:46px_46px]" />

        <section className="relative max-w-7xl mx-auto px-6 pt-16 pb-10 md:pt-24 md:pb-16">
          <div className="grid gap-8 lg:grid-cols-[1fr_24rem] lg:items-end">
            <div>
              <p className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.22em] text-lime-300">
                <span className="h-1.5 w-1.5 rounded-full bg-lime-300 shadow-[0_0_18px_rgba(212,255,58,0.9)]" />
                {content.eyebrow}
              </p>
              <h1 className="mt-5 font-display text-5xl md:text-7xl leading-[0.92] text-white">
                {content.title}
                <span className="block text-lime-300">{content.accent}</span>
              </h1>
              <p className="mt-6 max-w-3xl text-base md:text-lg leading-8 text-slate-300">
                {content.description}
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                {pageLinks.map((link) => (
                  <Link
                    key={link.path}
                    to={link.path}
                    className={`arena-chamfer border px-4 py-2 font-mono text-[11px] uppercase tracking-[0.16em] transition-colors ${
                      link.active
                        ? 'border-lime-300 bg-lime-300 text-black'
                        : 'border-arena-border bg-white/[0.03] text-slate-300 hover:border-lime-300/60 hover:text-white'
                    }`}
                  >
                    {link.label}
                  </Link>
                ))}
              </div>
            </div>

            <aside className="arena-card relative overflow-hidden p-6">
              <div className="absolute -right-10 -top-10 h-36 w-36 rounded-full bg-lime-300/10 blur-2xl" />
              <div className="relative">
                <div className="inline-grid h-14 w-14 place-items-center border border-lime-300/50 bg-lime-300/10 text-lime-300 arena-chamfer">
                  <HeroIcon size={28} />
                </div>
                <p className="mt-5 font-mono text-[10px] uppercase tracking-[0.2em] text-slate-500">Last updated</p>
                <p className="mt-1 font-display text-3xl text-white">{content.updated}</p>
                <p className="mt-4 text-sm leading-6 text-slate-400">
                  Built for Indian esports tournaments, verified lobbies, wallet operations, organizer controls, and player trust.
                </p>
              </div>
            </aside>
          </div>
        </section>

        <section className="relative max-w-7xl mx-auto px-6 pb-8">
          <div className="grid gap-3 md:grid-cols-3">
            {content.stats.map((stat) => {
              const Icon = stat.icon;
              return (
                <div key={stat.label} className="arena-card p-5">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-slate-500">{stat.label}</p>
                      <p className="mt-2 font-display text-2xl text-white">{stat.value}</p>
                    </div>
                    <div className="grid h-11 w-11 place-items-center border border-cyan-400/30 bg-cyan-400/10 text-cyan-300 arena-chamfer">
                      <Icon size={21} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="relative max-w-7xl mx-auto px-6 py-10">
          <div className="grid gap-4 lg:grid-cols-3">
            {content.commitments.map((item) => {
              const Icon = item.icon;
              return (
                <article key={item.title} className="group arena-card p-6 transition-colors hover:border-lime-300/45">
                  <div className="flex items-start gap-4">
                    <div className="grid h-12 w-12 shrink-0 place-items-center border border-arena-border bg-white/[0.03] text-lime-300 arena-chamfer transition-colors group-hover:border-lime-300/60">
                      <Icon size={22} />
                    </div>
                    <div>
                      <h2 className="font-display text-2xl leading-none text-white">{item.title}</h2>
                      <p className="mt-3 text-sm leading-6 text-slate-400">{item.copy}</p>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section className="relative max-w-7xl mx-auto px-6 pb-20">
          <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
            <aside className="hidden lg:block">
              <div className="sticky top-24 arena-card p-5">
                <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-slate-500">On this page</p>
                <nav className="mt-4 space-y-2">
                  {content.sections.map((section) => (
                    <a
                      key={section.title}
                      href={`#${section.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                      className="block border-l border-arena-border px-3 py-2 text-sm text-slate-400 transition-colors hover:border-lime-300 hover:text-white"
                    >
                      {section.title}
                    </a>
                  ))}
                </nav>
              </div>
            </aside>

            <div className="space-y-5">
              {content.sections.map((section, index) => {
                const Icon = section.icon;
                return (
                  <article
                    key={section.title}
                    id={section.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}
                    className="arena-card scroll-mt-28 overflow-hidden"
                  >
                    <div className="flex items-center gap-4 border-b border-arena-border bg-white/[0.02] p-5 md:p-6">
                      <div className="grid h-12 w-12 shrink-0 place-items-center border border-lime-300/35 bg-lime-300/10 text-lime-300 arena-chamfer">
                        <Icon size={22} />
                      </div>
                      <div>
                        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-slate-500">
                          Clause {String(index + 1).padStart(2, '0')}
                        </p>
                        <h2 className="mt-1 font-display text-2xl md:text-3xl text-white">{section.title}</h2>
                      </div>
                    </div>
                    <div className="space-y-4 p-5 md:p-7">
                      {section.body.map((paragraph) => (
                        <p key={paragraph} className="text-sm md:text-base leading-7 text-slate-300">
                          {paragraph}
                        </p>
                      ))}
                    </div>
                  </article>
                );
              })}

              <div className="arena-card border-warning-400/30 bg-warning-400/[0.04] p-6">
                <div className="flex items-start gap-4">
                  <div className="grid h-12 w-12 shrink-0 place-items-center border border-warning-300/40 bg-warning-300/10 text-warning-300 arena-chamfer">
                    <NoticeIcon size={22} />
                  </div>
                  <div>
                    <h2 className="font-display text-2xl text-white">{content.notice.title}</h2>
                    <p className="mt-3 text-sm leading-6 text-slate-300">{content.notice.copy}</p>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-3 border-t border-arena-border pt-8 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-slate-500">
                  Questions about this page? Contact{' '}
                  <a href={`mailto:${supportEmail}`} className="text-lime-300 hover:text-lime-200">
                    {supportEmail}
                  </a>
                  .
                </p>
                <Link
                  to="/"
                  className="arena-chamfer inline-flex w-fit items-center gap-2 bg-lime-300 px-5 py-3 text-sm font-black uppercase tracking-[0.08em] text-black transition-colors hover:bg-lime-200"
                >
                  Back to Home
                  <CheckCircle2 size={16} />
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>
    </PageShell>
  );
}

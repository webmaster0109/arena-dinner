import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Lightbulb, Rocket, ShieldCheck, Users, Zap, Target } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import { Skeleton, SkeletonText } from '../components/ui/Skeleton';

const ABOUT_HERO_BG = 'https://i.ibb.co/Ng9GcL9J/bgmi-4k.webp';

const MISSION =
  'Our mission is to make esports more accessible, engaging, and empowering for players of all skill levels — creating an ecosystem where competition is fair, communities are strong, and every gamer has the opportunity to rise.';

const VISION =
  'To become India\'s most trusted esports platform — connecting players, teams, organizers, and fans through innovation and community-driven experiences.';

const STORY_TEXT =
  'UprisingX Esports began with a simple idea: competitive gaming should be more organized, more inclusive, and more rewarding for everyone. Too often, talented players struggle to find the right opportunities, small teams lack visibility, and communities miss out on platforms that truly support their growth. We saw that gap and decided to build something better.';

const STORY_TEXT_CONTINUED =
  'As a startup, we are driven by energy, ambition, and a deep understanding of what modern gamers want. We are building a platform where rising players can showcase their skills, teams can compete and grow, and organizers can create engaging tournaments with confidence. UprisingX Esports is not just about hosting matches — it is about helping build the future of the esports community.';

const WHY_UPRISING =
  'Whether you are entering your first competition, building a serious roster, or looking for a community that matches your passion — UprisingX Esports is designed to support your journey. We are here to help players rise, teams unite, and esports move forward.';

const VALUES = [
  {
    title: 'Innovation',
    text: 'Forward-thinking technology and fresh ideas that continuously improve the competitive experience.',
    icon: Lightbulb,
    accent: 'from-gold-500/20 to-gold-500/5',
    iconColor: 'text-gold-400',
    border: 'hover:border-gold-500/40',
    glow: 'rgba(212,255,58,0.12)',
  },
  {
    title: 'Community',
    text: 'Esports grows stronger when people grow together — connection, teamwork, and long-term community value.',
    icon: Users,
    accent: 'from-cyan-500/20 to-cyan-500/5',
    iconColor: 'text-cyan-400',
    border: 'hover:border-cyan-500/40',
    glow: 'rgba(34,211,238,0.12)',
  },
  {
    title: 'Opportunity',
    text: 'Every player deserves a chance to compete, improve, and be seen — casual or competitive.',
    icon: Rocket,
    accent: 'from-violet-500/20 to-violet-500/5',
    iconColor: 'text-violet-400',
    border: 'hover:border-violet-500/40',
    glow: 'rgba(139,92,246,0.12)',
  },
  {
    title: 'Integrity',
    text: 'Verified lobbies, transparent payouts, and fair play rules that every player can trust.',
    icon: ShieldCheck,
    accent: 'from-emerald-500/20 to-emerald-500/5',
    iconColor: 'text-emerald-400',
    border: 'hover:border-emerald-500/40',
    glow: 'rgba(52,211,153,0.12)',
  },
];

// const STATS = [
//   { value: '10K+', label: 'Registered Players', icon: Users },
//   { value: '500+', label: 'Tournaments Hosted', icon: Trophy },
//   { value: '₹50L+', label: 'Prize Money Paid', icon: IndianRupee },
//   { value: '15+', label: 'Cities Reached', icon: Globe },
// ];

function AboutSkeleton() {
  return (
    <div className="about-page max-w-7xl mx-auto px-6 py-16 space-y-16" aria-hidden="true">
      <div className="space-y-4">
        <Skeleton height={11} width={160} />
        <Skeleton height={56} width="70%" />
        <Skeleton height={56} width="50%" />
        <SkeletonText lines={2} />
      </div>
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="about-stat-card p-6 space-y-3">
            <Skeleton height={36} width={90} />
            <Skeleton height={12} width="70%" />
          </div>
        ))}
      </div>
      <div className="grid xl:grid-cols-2 gap-6">
        <div className="about-section-card p-8 space-y-4">
          <Skeleton height={11} width={100} />
          <SkeletonText lines={4} />
        </div>
        <div className="about-section-card p-8 space-y-4">
          <Skeleton height={11} width={90} />
          <SkeletonText lines={4} />
        </div>
      </div>
    </div>
  );
}

export function AboutPage() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setReady(true), 500);
    return () => clearTimeout(id);
  }, []);

  return (
    <PageShell variant="public">
      <div>
        {!ready ? (
          <AboutSkeleton />
        ) : (
          <div className="about-page" style={{ animation: 'fadeInUp 0.4s ease both' }}>

            {/* ── HERO ─────────────────────────────────────────────────── */}
            <section className="about-hero">
              <img src={ABOUT_HERO_BG} alt="" aria-hidden="true" className="about-hero-bg-img" />
              <div className="about-hero-overlay" aria-hidden="true" />
              <div className="about-hero-glow" aria-hidden="true" />
              <div className="about-hero-grid" aria-hidden="true" />
              <div className="max-w-7xl mx-auto px-6 pt-20 pb-24 relative z-10">
                <div className="about-hero-eyebrow">
                  <span className="about-hero-dot" />
                  Uprising Esports · India
                </div>
                <h1 className="about-hero-title">
                  Building The Future<br />
                  Of <span className="about-hero-title-accent">Competitive Gaming</span>
                </h1>
                <p className="about-hero-sub">
                  India's premier tournament platform — where skilled players rise, communities thrive,
                  and every match means something.
                </p>
                <div className="about-hero-ctas">
                  <Link to="/tournaments" className="about-btn-primary">
                    Explore Tournaments <ArrowRight size={16} />
                  </Link>
                </div>
              </div>
            </section>

            {/*
            ── STATS STRIP ────────────────────────────────────────────
            <section className="about-stats-strip">
              <div className="max-w-7xl mx-auto px-6">
                <div className="about-stats-grid">
                  {STATS.map(({ value, label, icon: Icon }) => (
                    <div key={label} className="about-stat-card">
                      <div className="about-stat-icon">
                        <Icon size={18} />
                      </div>
                      <div className="about-stat-value">{value}</div>
                      <div className="about-stat-label">{label}</div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
            */}

            <div className="max-w-7xl mx-auto px-6 py-16 space-y-16">

              {/* ── MISSION + VISION ───────────────────────────────────── */}
              <section className="grid xl:grid-cols-2 gap-6">
                <div className="about-mv-card about-mv-mission">
                  <div className="about-mv-icon-wrap about-mv-icon-cyan">
                    <Target size={20} />
                  </div>
                  <p className="about-mv-label about-mv-label-cyan">Our Mission</p>
                  <p className="about-mv-text">{MISSION}</p>
                </div>
                <div className="about-mv-card about-mv-vision">
                  <div className="about-mv-icon-wrap about-mv-icon-gold">
                    <Zap size={20} />
                  </div>
                  <p className="about-mv-label about-mv-label-gold">Our Vision</p>
                  <p className="about-mv-text">{VISION}</p>
                </div>
              </section>

              {/* ── OUR STORY ──────────────────────────────────────────── */}
              <section className="about-story-section">
                <div className="about-story-header">
                  <p className="about-section-eyebrow about-eyebrow-cyan">Our Story</p>
                  <h2 className="about-section-title">From a Gap to a<br /><span className="about-title-lime">Movement</span></h2>
                </div>
                <div className="about-story-body">
                  <p className="about-story-text">{STORY_TEXT}</p>
                  <p className="about-story-text">{STORY_TEXT_CONTINUED}</p>
                </div>
              </section>

              {/* ── CORE VALUES ────────────────────────────────────────── */}
              <section>
                <div className="about-section-header-row">
                  <div>
                    <p className="about-section-eyebrow about-eyebrow-cyan">What We Stand For</p>
                    <h2 className="about-section-title">Core <span className="about-title-lime">Principles</span></h2>
                  </div>
                </div>
                <div className="about-values-grid">
                  {VALUES.map((value) => {
                    const Icon = value.icon;
                    return (
                      <article key={value.title} className={`about-value-card ${value.border}`}
                        style={{ '--value-glow': value.glow } as React.CSSProperties}>
                        <div className={`about-value-icon-wrap bg-gradient-to-br ${value.accent}`}>
                          <Icon size={20} className={value.iconColor} />
                        </div>
                        <h3 className="about-value-title">{value.title}</h3>
                        <p className="about-value-text">{value.text}</p>
                      </article>
                    );
                  })}
                </div>
              </section>

              {/* ── WHY UPRISINGX ──────────────────────────────────────── */}
              <section className="about-why-section">
                <div className="about-why-inner">
                  <div className="about-why-left">
                    <p className="about-section-eyebrow about-eyebrow-gold">Why UprisingX Esports</p>
                    <h2 className="about-section-title">Your Journey<br /><span className="about-title-lime">Starts Here</span></h2>
                    <div className="about-why-ctas">
                      <Link to="/tournaments" className="about-btn-primary">
                        Explore Tournaments <ArrowRight size={16} />
                      </Link>
                      <Link to="/auth/player/register" className="about-btn-ghost">
                        Join UprisingX
                      </Link>
                    </div>
                  </div>
                  <div className="about-why-right">
                    <p className="about-why-text">{WHY_UPRISING}</p>
                    <ul className="about-why-list">
                      {[
                        'Verified anti-cheat lobbies',
                        'Instant UPI prize payouts',
                        'BGMI, Free Fire & more',
                        'Community-first platform',
                      ].map((item) => (
                        <li key={item} className="about-why-list-item">
                          <span className="about-why-check" aria-hidden="true">✓</span>
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </section>

            </div>
          </div>
        )}
      </div>
    </PageShell>
  );
}

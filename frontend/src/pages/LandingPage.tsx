import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Star } from 'lucide-react';
import { BrandLockup } from '../components/layout/BrandLockup';
import { PageShell } from '../components/layout/PageShell';
import { useSiteSettings } from '../context/SiteSettingsContext';
import { useAuth } from '../context/AuthContext';
import { dashboardsApi, newsApi, tournamentsApi } from '../lib/api';
import { cardReveal, cardStagger, slideUp } from '../lib/motion';
import type { NewsPost } from '../lib/api';
import type { TeamSize, Tournament } from '../types/database';
import './landing-reference.css';

interface FeaturedTournamentCard {
  id: string;
  title: string;
  imageUrl: string;
  gameLabel: string;
  gameArt: string;
  format: string;
  region: string;
  kind: string;
  prizePool: string;
  slotsLabel: string;
  slotsPercent: number;
  slotsWarn: boolean;
  entryLabel: string;
  isRegistered: boolean;
  badgeLeft: string;
  badgeLeftTone: 'live' | 'lime' | 'neutral';
  badgeRight: string;
}

// const HERO_BG_IMAGE = 'https://images.pexels.com/photos/7915509/pexels-photo-7915509.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=1400&w=2200';
// const HERO_BG_IMAGE = 'https://i.ibb.co/c4F58Wz/pubg-mobile-playerunknowns-battlegrounds-5k-6843x3849-8280.jpg';
const HERO_BG_IMAGE = 'https://i.ibb.co/Ng9GcL9J/bgmi-4k.webp';
const HERO_BG_VIDEO = '/videos/hero-bg.mp4';
// const HERO_BG_IMAGE = 'https://i.ibb.co/Pv8B4dnC/bgmi-5k.jpg';
const TOURNAMENT_BG_IMAGE = 'https://images.pexels.com/photos/34179707/pexels-photo-34179707.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=1200&w=1800';
// const GAME_BG_BGMI = 'https://i.ibb.co/8gkWhtsv/playerunknowns-battlegrounds-pubg-bgmi-2022-games-5k-3840x2160-7843.jpg';
const GAME_BG_BGMI = 'https://i.ibb.co/GfXFcVT2/pubg-squad-4-K.jpg';
const GAME_BG_FF = 'https://i.ibb.co/Fqhpz91v/free-fire-mobile.jpg';
// const GAME_BG_COD = 'https://images.pexels.com/photos/7915509/pexels-photo-7915509.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=1000&w=1600';
const GAME_BG_COD = 'https://i.ibb.co/mrQC5P0h/codm-mobile-4k.jpg';
const FINAL_BG_IMAGE = '/images/index-hero.jpg';

const PLAYER_REVIEWS = [
  {
    name: 'Aarav "Bolt" Sharma',
    city: 'Delhi',
    game: 'BGMI',
    rating: '5.0',
    stat: '₹18.4K won',
    quote: 'Lobby codes arrived on time, scoring was transparent, and my payout landed before our squad finished reviewing the replay.',
  },
  {
    name: 'Riya "Nova" Menon',
    city: 'Bengaluru',
    game: 'Free Fire',
    rating: '4.9',
    stat: '27 finals',
    quote: 'The bracket flow is clean. I can find paid scrims, register quickly, and track every match without chasing admins on chat.',
  },
  {
    name: 'Kabir "Vortex" Khan',
    city: 'Mumbai',
    game: 'COD Mobile',
    rating: '4.8',
    stat: '14 podiums',
    quote: 'COD Mobile rooms usually become messy elsewhere. Here the rules, room timing, and result updates are actually consistent.',
  },
  {
    name: 'Mehul "Iceman" Patel',
    city: 'Ahmedabad',
    game: 'BGMI',
    rating: '5.0',
    stat: '63 matches',
    quote: 'What I like most is trust. Entry fees, prize pool, standings, everything is visible before we commit the squad.',
  },
  {
    name: 'Ananya "Raven" Das',
    city: 'Kolkata',
    game: 'Free Fire',
    rating: '4.9',
    stat: '₹9.2K won',
    quote: 'The mobile layout is fast. I registered from my phone, joined the room, and claimed winnings without opening a laptop.',
  },
  {
    name: 'Dev "Clutch" Singh',
    city: 'Chandigarh',
    game: 'BGMI',
    rating: '4.8',
    stat: '31 wins',
    quote: 'Dispute handling is better than most platforms. Screenshots, leaderboard updates, and admin calls are handled in one place.',
  },
  {
    name: 'Sneha "Echo" Nair',
    city: 'Kochi',
    game: 'COD Mobile',
    rating: '4.9',
    stat: 'Top 5 weekly',
    quote: 'The COD Mobile tournaments feel serious, not random custom rooms. Match timing and team verification are handled properly.',
  },
  {
    name: 'Yash "Phantom" Verma',
    city: 'Lucknow',
    game: 'BGMI',
    rating: '5.0',
    stat: '₹22K won',
    quote: 'Instant wallet updates after results are the biggest reason our team keeps coming back for daily BGMI events.',
  },
  {
    name: 'Tara "Blaze" Roy',
    city: 'Pune',
    game: 'Free Fire',
    rating: '4.8',
    stat: '41 entries',
    quote: 'Small entry tournaments helped our squad practice under pressure without risking too much money every night.',
  },
  {
    name: 'Nikhil "Scope" Rao',
    city: 'Hyderabad',
    game: 'BGMI',
    rating: '4.9',
    stat: '18 MVPs',
    quote: 'The leaderboard makes the grind addictive. You know exactly who you need to overtake and how much every match matters.',
  },
];

const CATEGORY_LABELS: Record<NewsPost['category'], string> = {
  bgmi: 'BGMI',
  free_fire: 'Free Fire',
  cod_mobile: 'COD Mobile',
  general: 'Esports',
};

function formatRupees(paise: number) {
  const value = Math.max(0, Math.round((Number.isFinite(paise) ? paise : 0) / 100));
  return value.toLocaleString('en-IN');
}

function getFormatLabel(teamSize: TeamSize) {
  if (teamSize === 'solo') return 'Solo';
  if (teamSize === 'duo') return 'Duo';
  return 'Squad';
}

function getEntryLabel(teamSize: TeamSize, entryFeePaise: number) {
  if (entryFeePaise <= 0) return 'Free';
  const value = `₹ ${formatRupees(entryFeePaise)}`;
  if (teamSize === 'solo') return value;
  if (teamSize === 'duo') return `${value} / duo`;
  return `${value} / team`;
}

function formatNewsDate(value: string | null) {
  if (!value) return 'Recently';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Recently';
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function mapTournamentToCard(
  tournament: Tournament,
  index: number,
  paidRegisteredTournamentIds: Set<string>
): FeaturedTournamentCard {
  const totalSlots = Math.max(1, tournament.total_slots || 1);
  const filledSlots = Math.max(0, tournament.filled_slots || 0);
  const slotsPercent = Math.min(100, Math.round((filledSlots / totalSlots) * 100));
  const format = getFormatLabel(tournament.team_size);
  const gameArt = tournament.game === 'bgmi' ? 'BGMI' : 'FF';
  const gameLabel = tournament.game === 'bgmi' ? `BGMI - ${format}` : `Free Fire - ${format}`;

  let badgeLeft = 'Open';
  let badgeLeftTone: FeaturedTournamentCard['badgeLeftTone'] = 'lime';
  if (tournament.status === 'ongoing') {
    badgeLeft = 'Live';
    badgeLeftTone = 'live';
  } else if (tournament.start_date) {
    const date = new Date(tournament.start_date);
    if (!Number.isNaN(date.getTime())) {
      badgeLeft = date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }).replace(' ', ' - ');
      badgeLeftTone = 'neutral';
    }
  }

  const badgeRight = index % 2 === 0 ? 'Bo5' : 'Bo3';
  return {
    id: tournament.id,
    title: tournament.title,
    imageUrl: tournament.banner_url || TOURNAMENT_BG_IMAGE,
    gameLabel,
    gameArt,
    format,
    region: 'IN',
    kind: tournament.is_private ? 'Invite' : 'Cash',
    prizePool: formatRupees(tournament.prize_pool || 0),
    slotsLabel: `${filledSlots} / ${totalSlots}`,
    slotsPercent,
    slotsWarn: slotsPercent >= 85,
    entryLabel: getEntryLabel(tournament.team_size, tournament.entry_fee || 0),
    isRegistered: paidRegisteredTournamentIds.has(tournament.id),
    badgeLeft,
    badgeLeftTone,
    badgeRight,
  };
}

export function LandingPage() {
  const { user, profile } = useAuth();
  const { settings } = useSiteSettings();
  const [openTournaments, setOpenTournaments] = useState<Tournament[]>([]);
  const [paidRegisteredTournamentIds, setPaidRegisteredTournamentIds] = useState<Set<string>>(new Set());
  const [tournamentsLoading, setTournamentsLoading] = useState(true);
  const [newsPosts, setNewsPosts] = useState<NewsPost[]>([]);
  const [newsLoading, setNewsLoading] = useState(true);
  const reviewsSliderRef = useRef<HTMLDivElement>(null);
  const newsSliderRef = useRef<HTMLDivElement>(null);
  const websiteName = settings.website_name || 'ArenaDinner';
  const websiteLogo = settings.website_logo;

  useEffect(() => {
    let mounted = true;

    const load = async () => {
      try {
        const canCheckPlayerRegistrations = Boolean(user && (profile?.role === 'player' || profile?.role === 'captain'));
        const [tournamentsResult, registrationsResult] = await Promise.allSettled([
          tournamentsApi.list({ status: 'open' }),
          canCheckPlayerRegistrations ? dashboardsApi.playerTournaments() : Promise.resolve(null),
        ]);

        if (!mounted) return;

        setOpenTournaments(tournamentsResult.status === 'fulfilled' ? tournamentsResult.value : []);
        if (registrationsResult.status === 'fulfilled' && registrationsResult.value) {
          setPaidRegisteredTournamentIds(
            new Set(
              registrationsResult.value.registered
                .filter((entry) => entry.payment_status === 'paid' && entry.approval_status !== 'rejected')
                .map((entry) => entry.tournament.id),
            ),
          );
        } else {
          setPaidRegisteredTournamentIds(new Set());
        }
      } catch {
        if (mounted) {
          setOpenTournaments([]);
          setPaidRegisteredTournamentIds(new Set());
        }
      } finally {
        if (mounted) setTournamentsLoading(false);
      }
    };

    void load();
    return () => {
      mounted = false;
    };
  }, [user, profile?.role]);

  useEffect(() => {
    let mounted = true;

    const loadNews = async () => {
      try {
        const items = await newsApi.list({ limit: 8 });
        if (mounted) setNewsPosts(items.slice(0, 8));
      } catch {
        if (mounted) setNewsPosts([]);
      } finally {
        if (mounted) setNewsLoading(false);
      }
    };

    void loadNews();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('.ad-landing .reveal'));
    if (nodes.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('in');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -60px 0px' }
    );

    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [openTournaments.length, newsPosts.length]);

  const featuredCards = useMemo(
    () => openTournaments.slice(0, 6).map((tournament, index) => mapTournamentToCard(tournament, index, paidRegisteredTournamentIds)),
    [openTournaments, paidRegisteredTournamentIds]
  );
  const latestNewsPosts = useMemo(() => newsPosts.slice(0, 8), [newsPosts]);

  const scrollReviewsSlider = (direction: 'prev' | 'next') => {
    const slider = reviewsSliderRef.current;
    if (!slider) return;
    const firstCard = slider.querySelector<HTMLElement>('.review-card');
    const cardWidth = firstCard ? firstCard.offsetWidth + 14 : Math.round(slider.clientWidth * 0.88);
    slider.scrollBy({
      left: direction === 'next' ? cardWidth : -cardWidth,
      behavior: 'smooth',
    });
  };

  const scrollNewsSlider = (direction: 'prev' | 'next') => {
    const slider = newsSliderRef.current;
    if (!slider) return;
    const firstCard = slider.querySelector<HTMLElement>('.landing-news-card');
    const cardWidth = firstCard ? firstCard.offsetWidth + 18 : Math.round(slider.clientWidth * 0.85);
    slider.scrollBy({
      left: direction === 'next' ? cardWidth : -cardWidth,
      behavior: 'smooth',
    });
  };

  return (
    <PageShell variant="public" showFooter={false}>
      <div className="ad-landing">
        <header className="hero">
          <div className="hero-media" aria-hidden="true">
            <video
              autoPlay
              loop
              muted
              playsInline
              preload="auto"
              poster={HERO_BG_IMAGE}
            >
              <source src={HERO_BG_VIDEO} type="video/mp4" />
            </video>
          </div>
          <div className="wrap hero-grid">
            <motion.div
              className="hero-left"
              variants={cardStagger}
              initial="initial"
              animate="animate"
            >
              <motion.div className="eyebrow" variants={slideUp}>
                <span className="dot" />
                India's #1 Tournament
              </motion.div>
              <motion.h1 className="display hero-title" variants={slideUp}>
                <div className="line"><span>Battle.</span></div>
                <div className="line"><span className="outline">Conquer.</span></div>
                <div className="line"><span>Get <span className="slash">Paid.</span></span></div>
              </motion.h1>
              <motion.p className="hero-sub" variants={slideUp}>
                Compete in <strong>BGMI, Free Fire and COD Mobile</strong> tournaments every day. Verified lobbies,
                anti-cheat monitoring, and <strong>instant UPI payouts</strong> the moment the final kill drops.
              </motion.p>
              <motion.div className="hero-ctas" variants={slideUp}>
                <Link to="/tournaments" className="btn btn-primary">
                  Browse Tournaments
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                </Link>
              </motion.div>
            </motion.div>
          </div>
        </header>

        {/* OLD TICKER — commented out, do not delete
        <div className="ticker">
          <div className="ticker-track">
            {[...TICKER_ITEMS, ...TICKER_ITEMS].map((item, index) => (
              <span className="ticker-item" key={`${item.text}-${index}`}>
                {item.marker && <span className="marker">●</span>}
                {item.text}
                {item.prize && <span className="prize">{item.prize}</span>}
                <span className="sep">//</span>
              </span>
            ))}
          </div>
        </div>
        */}

        {/* Brand marquee — webapp name in 10 Indian languages */}
        <div className="brand-marquee">
          <div className="brand-marquee-track">
            {[
              { text: 'Uprising Esports', lang: 'English', sanskrit: false },
              { text: 'अपराइजिंग ईस्पोर्ट्स', lang: 'Hindi', sanskrit: false },
              { text: 'उत्थानम् क्रीडासु', lang: 'Sanskrit', sanskrit: true },
              { text: 'আপরাইজিং ই-স্পোর্টস', lang: 'Bengali', sanskrit: false },
              { text: 'اپ رائزنگ ای اسپورٹس', lang: 'Urdu', sanskrit: false },
              { text: 'அப்ரைசிங் இ-ஸ்போர்ட்ஸ்', lang: 'Tamil', sanskrit: false },
              { text: 'അപ്‌റൈസിംഗ് ഇ-സ്‌പോർട്‌സ്', lang: 'Malayalam', sanskrit: false },
              { text: 'అప్‌రైజింగ్ ఈ-స్పోర్ట్స్', lang: 'Telugu', sanskrit: false },
              { text: 'ಅಪ್‌ರೈಸಿಂಗ್ ಇ-ಸ್ಪೋರ್ಟ್ಸ್', lang: 'Kannada', sanskrit: false },
            ].concat([
              { text: 'Uprising Esports', lang: 'English', sanskrit: false },
              { text: 'अपराइजिंग ईस्पोर्ट्स', lang: 'Hindi', sanskrit: false },
              { text: 'उत्थानम् क्रीडासु', lang: 'Sanskrit', sanskrit: true },
              { text: 'আপরাইজিং ই-স্পোর্টস', lang: 'Bengali', sanskrit: false },
              { text: 'اپ رائزنگ ای اسپورٹس', lang: 'Urdu', sanskrit: false },
              { text: 'அப்ரைசிங் இ-ஸ்போர்ட்ஸ்', lang: 'Tamil', sanskrit: false },
              { text: 'അപ്‌റൈസിംഗ് ഇ-സ്‌പോർട്‌സ്', lang: 'Malayalam', sanskrit: false },
              { text: 'అప్‌రైజింగ్ ఈ-స్పోర్ట్స్', lang: 'Telugu', sanskrit: false },
              { text: 'ಅಪ್‌ರೈಸಿಂಗ್ ಇ-ಸ್ಪೋರ್ಟ್ಸ್', lang: 'Kannada', sanskrit: false },
            ]).map((item, index) => (
              <span className="brand-marquee-item" key={index}>
                <span className={item.sanskrit ? 'brand-marquee-name brand-marquee-sanskrit' : 'brand-marquee-name'}>{item.text}</span>
                <span className="brand-marquee-lang">{item.lang}</span>
                <span className="brand-marquee-sep">◆</span>
              </span>
            ))}
          </div>
        </div>

        <section className="section" id="tournaments">
          <div className="wrap">
            <div className="sec-head reveal">
              <div className="sec-head-left">
                <div className="eyebrow"><span className="dot" />Featured This Week</div>
                <h2 className="display sec-title">Tournaments
                  {/* <br />Open for Entry */}
                </h2>
                <p className="sec-sub">Hand-picked from active brackets. Register before slots close - most tournaments fill within the hour.</p>
              </div>
              <div className="sec-actions">
                <span className="btn btn-ghost btn-sm">Filter · All Games</span>
                <Link to="/tournaments" className="btn btn-ghost btn-sm">View All →</Link>
              </div>
            </div>

            {tournamentsLoading ? (
              <div className="tour-grid reveal">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="tour-card tour-card-skeleton">
                    <div className="tour-banner" style={{ background: 'var(--ink-2)', height: 180 }} />
                    <div className="tour-body" style={{ gap: 12 }}>
                      <div style={{ height: 20, width: '70%', background: 'var(--ink-2)', borderRadius: 4 }} />
                      <div style={{ height: 14, width: '50%', background: 'var(--ink-2)', borderRadius: 4 }} />
                      <div style={{ height: 14, width: '40%', background: 'var(--ink-2)', borderRadius: 4, marginTop: 8 }} />
                    </div>
                  </div>
                ))}
              </div>
            ) : featuredCards.length === 0 ? (
              <div className="tour-empty reveal" style={{ textAlign: 'center', padding: '4rem 0', color: 'var(--ink-4)' }}>
                <div style={{ fontSize: '2.5rem', marginBottom: '1rem' }}>🏆</div>
                <h3 style={{ color: 'var(--ink-1)', marginBottom: '0.5rem' }}>No Open Tournaments Right Now</h3>
                <p style={{ marginBottom: '1.5rem' }}>New tournaments are added regularly. Check back soon or browse all upcoming brackets.</p>
                <Link to="/tournaments" className="btn btn-primary">Browse All Tournaments</Link>
              </div>
            ) : (
              <motion.div
                className="tour-grid reveal"
                variants={cardStagger}
                initial="initial"
                whileInView="animate"
                viewport={{ once: true, margin: '-60px' }}
              >
                {featuredCards.map((card) => (
                  <motion.article className="tour-card" key={card.id} variants={cardReveal}>
                    <div className="tour-banner">
                      <img className="tour-banner-media" src={card.imageUrl} alt="" loading="lazy" decoding="async" />
                      <div className="tour-banner-art">{card.gameArt}</div>
                      <div className="tour-banner-strip">
                        <span className="tour-banner-badge">
                          {card.badgeLeftTone === 'live' ? <span style={{ color: 'var(--red)' }}>● </span> : null}
                          {card.badgeLeft}
                        </span>
                        <span
                          className="tour-banner-badge"
                          style={card.badgeLeftTone === 'lime' ? { color: 'var(--lime)' } : card.badgeRight === 'Premium' ? { color: 'var(--amber)' } : undefined}
                        >
                          {card.badgeRight}
                        </span>
                      </div>
                      <span className="tour-game">{card.gameLabel}</span>
                    </div>
                    <div className="tour-body">
                      <h3 className="tour-title">{card.title}</h3>
                      <div className="tour-meta">
                        <div className="tour-meta-item"><span className="tour-meta-label">Format</span><span className="tour-meta-val">{card.format}</span></div>
                        <div className="tour-meta-item"><span className="tour-meta-label">Region</span><span className="tour-meta-val">{card.region}</span></div>
                        <div className="tour-meta-item"><span className="tour-meta-label">Type</span><span className="tour-meta-val">{card.kind}</span></div>
                      </div>
                      <div className="tour-prize">
                        <span className="tour-prize-label">Prize Pool</span>
                        <span className="tour-prize-val"><span className="inr">₹</span>{card.prizePool}</span>
                      </div>
                      <div className="tour-slots">
                        <div className="tour-slots-head">
                          <span className="tour-slots-label">Slots</span>
                          <span className="tour-slots-val">{card.slotsLabel}</span>
                        </div>
                        <div className="tour-slots-bar">
                          <div className={`tour-slots-fill${card.slotsWarn ? ' warn' : ''}`} style={{ width: `${card.slotsPercent}%` }} />
                        </div>
                      </div>
                      <div className="tour-foot">
                        <span className="tour-entry">Entry · <b>{card.entryLabel}</b></span>
                        <Link to={`/tournaments/${card.id}`} className="tour-arrow">
                          {card.isRegistered ? 'Registered' : 'Register'}
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                        </Link>
                      </div>
                    </div>
                  </motion.article>
                ))}
              </motion.div>
            )}
          </div>
        </section>

        <section className="section games-section" id="games">
          <div className="wrap">
            <div className="sec-head reveal">
              <div className="sec-head-left">
                <div className="eyebrow"><span className="dot" />Supported Titles</div>
                <h2 className="display sec-title">Pick Your <span style={{ color: 'var(--lime)' }}>Arena.</span></h2>
                <p className="sec-sub">From battle royale to tactical shooters - every game gets its own competitive format, dedicated anti-cheat, and region-locked lobbies.</p>
              </div>
            </div>

            <motion.div
              className="games-grid reveal"
              variants={cardStagger}
              initial="initial"
              whileInView="animate"
              viewport={{ once: true, margin: '-60px' }}
            >
              {/* ── BGMI ── hero card */}
              <motion.article className="game-card bgmi" variants={cardReveal}>
                <img className="game-media" src={GAME_BG_BGMI} alt="" loading="lazy" decoding="async" />
                <div className="game-glyph">BGMI</div>
                <div className="game-top" />
                <div>
                  <div className="game-name">Battlegrounds<br />Mobile India</div>
                  <div style={{ marginTop: 24 }}>
                    <Link to="/tournaments" className="game-cta">Enter Arena <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M5 12h14M13 6l6 6-6 6" /></svg></Link>
                  </div>
                </div>
              </motion.article>

              {/* ── Free Fire */}
              <motion.article className="game-card ff" variants={cardReveal}>
                <img className="game-media" src={GAME_BG_FF} alt="" loading="lazy" decoding="async" />
                <div className="game-glyph">FF</div>
                <div className="game-top" />
                <div>
                  <div className="game-name">Garena<br />Free Fire</div>
                  <div style={{ marginTop: 18 }}>
                    <Link to="/tournaments" className="game-cta">Enter Arena <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M5 12h14M13 6l6 6-6 6" /></svg></Link>
                  </div>
                </div>
              </motion.article>

              {/* ── COD Mobile */}
              <motion.article className="game-card cod cod-coming-soon" variants={cardReveal}>
                <img className="game-media" src={GAME_BG_COD} alt="" loading="lazy" decoding="async" />
                <div className="game-glyph">COD</div>
                <div className="game-coming-soon-banner">Coming Soon</div>
                <div className="game-top">
                  <span className="tag" style={{ background: 'rgba(148,163,184,.12)', color: '#94a3b8', border: '1px solid rgba(148,163,184,.2)' }}>Coming Soon</span>
                </div>
                <div>
                  <div className="game-name">Call of Duty<br />Mobile</div>
                  <div style={{ marginTop: 18 }}>
                    <span className="game-cta game-cta-disabled">Launching Soon</span>
                  </div>
                </div>
              </motion.article>
            </motion.div>
          </div>
        </section>

        <section className="section how-section">
          <div className="wrap">
            <div className="sec-head reveal">
              <div className="sec-head-left">
                <div className="eyebrow"><span className="dot" />The Process</div>
                <h2 className="display sec-title">From Signup<br />to <span style={{ color: 'var(--lime)' }}>Payout</span>.</h2>
                <p className="sec-sub">Four steps. No gatekeeping. Average time from match-end to money-in-bank within 24 hours.</p>
              </div>
            </div>

            <motion.div
              className="how-grid reveal"
              variants={cardStagger}
              initial="initial"
              whileInView="animate"
              viewport={{ once: true, margin: '-60px' }}
            >
              <motion.div className="how-step" variants={cardReveal}>
                <div className="how-num">01</div>
                <h3 className="how-title">Create Your Team</h3>
                <p className="how-desc">Sign up with UPI, verify your gaming ID, and invite squad-mates with a share code.</p>
              </motion.div>
              <motion.div className="how-step" variants={cardReveal}>
                <div className="how-num">02</div>
                <h3 className="how-title">Enter a Bracket</h3>
                <p className="how-desc">Browse active tournaments. Filter by game, entry fee, prize pool, and start time.</p>
              </motion.div>
              <motion.div className="how-step" variants={cardReveal}>
                <div className="how-num">03</div>
                <h3 className="how-title">Drop & Dominate</h3>
                <p className="how-desc">Custom lobby codes sent before match start. Live stats, anti-cheat, and scoring.</p>
              </motion.div>
              <motion.div className="how-step" variants={cardReveal}>
                <div className="how-num">04</div>
                <h3 className="how-title">Cash Out</h3>
                <p className="how-desc">Winnings land in your bank via Cashfree. Average settlement: 8 minutes.</p>
              </motion.div>
            </motion.div>
          </div>
        </section>

        {/* LEADERBOARD SECTION — hidden, do not delete
        <section className="section leaderboard-section" id="leaderboard">
          <div className="wrap">
            <div className="sec-head reveal">
              <div className="sec-head-left">
                <div className="eyebrow"><span className="dot" />Hall of Fame · April 2026</div>
                <h2 className="display sec-title">Top Earners.</h2>
                <p className="sec-sub">The squads grinding the hardest - updated live as matches close.</p>
              </div>
              <div className="sec-actions">
                <Link to="/leaderboard" className="btn btn-ghost btn-sm">Full Rankings →</Link>
              </div>
            </div>

            <div className="lb-wrap reveal">
              <div className="lb-table">
                <div className="lb-row head">
                  <div className="lb-head-cell">Rank</div>
                  <div className="lb-head-cell">Team</div>
                  <div className="lb-head-cell">Wins</div>
                  <div className="lb-head-cell lb-right">Earnings</div>
                </div>

                {[
                  ['01', 'GodsXReborn', 'BGMI · Mumbai', '42 W', '12,40,500', 'gold', 'GXR'],
                  ['02', 'Nexus Wolves', 'Free Fire · Delhi', '38 W', '9,82,000', 'silver', 'NX'],
                  ['03', 'StormVipers', 'BGMI · Bangalore', '34 W', '7,60,250', 'bronze', 'SV'],
                  ['04', 'Phoenix Arise', 'Valorant · Chennai', '29 W', '5,45,000', 'plain', 'PX'],
                  ['05', 'Kraken Zero', 'BGMI · Kolkata', '26 W', '4,20,800', 'plain', 'KZ'],
                  ['06', 'Eclipse Clan', 'Free Fire · Pune', '24 W', '3,88,500', 'plain', 'EC'],
                  ['07', 'IronReign', 'BGMI · Hyderabad', '22 W', '3,15,000', 'plain', 'IR'],
                ].map(([rank, teamName, teamTag, wins, earn, rankTone, teamCode]) => (
                  <div className={`lb-row ${rank === '01' ? 'top1' : rank === '02' ? 'top2' : rank === '03' ? 'top3' : ''}`} key={rank}>
                    <div className="lb-rank">{rank}</div>
                    <div className="lb-team">
                      <div className={`lb-team-logo ${rankTone}`}>{teamCode}</div>
                      <div className="lb-team-info">
                        <div className="lb-team-name">{teamName}</div>
                        <div className="lb-team-tag">{teamTag}</div>
                      </div>
                    </div>
                    <div className="lb-wins">{wins}</div>
                    <div className="lb-earn"><span className="inr">₹</span>{earn}</div>
                  </div>
                ))}
              </div>

              <aside className="lb-side">
                <div className="lb-side-label">This Month</div>
                <h3 className="display lb-side-title">4.2 Cr+<br />Paid Out.</h3>
                <p className="lb-side-desc">Every prize is settled through a verified Cashfree split the moment the final leaderboard is locked. Zero manual delays.</p>
                <div className="lb-side-stats">
                  <div>
                    <div className="lb-side-stat-label">Avg Payout Time</div>
                    <div className="lb-side-stat-val"><span className="lime">8</span> min</div>
                  </div>
                  <div>
                    <div className="lb-side-stat-label">Settlement Rate</div>
                    <div className="lb-side-stat-val"><span className="lime">99.8</span>%</div>
                  </div>
                  <div>
                    <div className="lb-side-stat-label">Disputes Raised</div>
                    <div className="lb-side-stat-val">0.04%</div>
                  </div>
                  <div>
                    <div className="lb-side-stat-label">Teams Ranked</div>
                    <div className="lb-side-stat-val">12.8K</div>
                  </div>
                </div>
                <Link to="/admin/finance" className="btn btn-ghost btn-sm">View Payment Report →</Link>
              </aside>
            </div>
          </div>
        </section>
        */}

        <section className="section reviews-section" id="reviews">
          <div className="wrap">
            <div className="sec-head reveal">
              <div className="sec-head-left">
                <div className="eyebrow"><span className="dot" />Player Reviews · Verified Grinders</div>
                <h2 className="display sec-title">What Players<br />Say After <span style={{ color: 'var(--lime)' }}>Cashout.</span></h2>
                <p className="sec-sub">Realistic match flow, cleaner lobbies, fast result updates, and payouts players can actually trust.</p>
              </div>
              <div className="reviews-scorecard">
                <div className="reviews-score-row">
                  <Star size={28} fill="currentColor" className="reviews-score-icon" />
                  <span className="reviews-score">4.9</span>
                </div>
                <span className="reviews-score-label">Average rating from active competitors</span>
              </div>
              <div className="reviews-mobile-controls" aria-label="Reviews slider controls">
                <button type="button" onClick={() => scrollReviewsSlider('prev')} aria-label="Previous player review">
                  ←
                </button>
                <button type="button" onClick={() => scrollReviewsSlider('next')} aria-label="Next player review">
                  →
                </button>
              </div>
            </div>

            <motion.div
              ref={reviewsSliderRef}
              className="reviews-grid reveal"
              variants={cardStagger}
              initial="initial"
              whileInView="animate"
              viewport={{ once: true, margin: '-60px' }}
            >
              {PLAYER_REVIEWS.map((review, index) => (
                <motion.article className="review-card" key={review.name} variants={cardReveal}>
                  <div className="review-card-top">
                    <div className="review-avatar">{review.name.charAt(0)}{review.game.charAt(0)}</div>
                    <div>
                      <h3 className="review-name">{review.name}</h3>
                      <p className="review-meta">{review.city} · {review.game}</p>
                    </div>
                    <div className="review-rating">★ {review.rating}</div>
                  </div>
                  <p className="review-quote">“{review.quote}”</p>
                  <div className="review-foot">
                    <span>{review.stat}</span>
                    <span>#{String(index + 1).padStart(2, '0')}</span>
                  </div>
                </motion.article>
              ))}
            </motion.div>
          </div>
        </section>

        <section className="section landing-news-section" id="news">
          <div className="wrap">
            <div className="sec-head reveal">
              <div className="sec-head-left">
                <div className="eyebrow"><span className="dot" />Uprising Esports News</div>
                <h2 className="display sec-title">Latest News</h2>
                <p className="sec-sub">BGMI, Free Fire, and COD Mobile news updates</p>
              </div>
              <div className="sec-actions">
                <div className="landing-news-controls" aria-label="News slider controls">
                  <button type="button" onClick={() => scrollNewsSlider('prev')} aria-label="Previous news articles">
                    ←
                  </button>
                  <button type="button" onClick={() => scrollNewsSlider('next')} aria-label="Next news articles">
                    →
                  </button>
                </div>
                <Link to="/news" className="btn btn-ghost btn-sm">Read All News →</Link>
              </div>
            </div>

            {newsLoading ? (
              <div className="landing-news-slider reveal">
                {Array.from({ length: 4 }).map((_, index) => (
                  <div className="landing-news-card landing-news-skeleton" key={index}>
                    <div className="landing-news-image" />
                    <div className="landing-news-body">
                      <div className="landing-news-line wide" />
                      <div className="landing-news-line" />
                      <div className="landing-news-line short" />
                    </div>
                  </div>
                ))}
              </div>
            ) : latestNewsPosts.length === 0 ? (
              <div className="landing-news-empty reveal">
                <h3>No news articles published yet.</h3>
                <p>Publish articles from the backend admin panel and they will appear here automatically.</p>
              </div>
            ) : (
              <motion.div
                ref={newsSliderRef}
                className="landing-news-slider reveal"
                variants={cardStagger}
                initial="initial"
                whileInView="animate"
                viewport={{ once: true, margin: '-60px' }}
              >
                {latestNewsPosts.map((post) => (
                  <motion.article className="landing-news-card" key={post.id} variants={cardReveal}>
                    <Link to={`/news/${post.slug}`} className="landing-news-link" aria-label={post.title}>
                      <div className="landing-news-image">
                        {post.cover_image_url ? (
                          <img src={post.cover_image_url} alt="" loading="lazy" decoding="async" />
                        ) : (
                          <span>{CATEGORY_LABELS[post.category]}</span>
                        )}
                        <span className="landing-news-category">{CATEGORY_LABELS[post.category]}</span>
                      </div>
                      <div className="landing-news-body">
                        <div className="landing-news-meta">
                          <span>{formatNewsDate(post.published_at)}</span>
                          <span>{post.read_time_minutes} min read</span>
                        </div>
                        <h3 className="landing-news-title">{post.title}</h3>
                        <p className="landing-news-excerpt">{post.excerpt}</p>
                        <div className="landing-news-foot">
                          <span></span>
                          <span>Open story →</span>
                        </div>
                      </div>
                    </Link>
                  </motion.article>
                ))}
              </motion.div>
            )}
          </div>
        </section>

        <section className="final">
          <div className="final-media" aria-hidden="true">
            <img src={FINAL_BG_IMAGE} alt="" loading="lazy" decoding="async" />
          </div>
          <div className="final-inner-border" aria-hidden="true" />
          <div className="wrap">
            <div className="eyebrow final-eyebrow"><span className="dot" />The Arena is Open</div>
            <h2 className="final-kicker">
              <span className="outline">Stop Scrolling.</span><br />
              Start <span style={{ color: 'var(--lime)' }}>Winning.</span>
            </h2>
            <p className="final-desc">Your first tournament awaits. Sign up in 30 seconds and jump straight into a live lobby today.</p>
            <div className="final-ctas">
              <Link to="/auth/player/register" className="btn btn-primary">
                Join Uprising-X Now
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
              </Link>
              <Link to="/tournaments" className="btn btn-ghost">Browse All Tournaments</Link>
            </div>
          </div>
        </section>

        <footer>
          <div className="wrap">
            <div className="foot-grid">
              <div>
                <BrandLockup
                  websiteName={websiteName}
                  websiteLogo={websiteLogo}
                  className="foot-brand-lockup"
                  logoContainerClassName="foot-brand-logo"
                  textClassName="foot-brand"
                />
                <p className="foot-desc">India's premier esports tournament platform. Verified lobbies, instant UPI payouts, zero gatekeeping.</p>
              </div>

              <div className="foot-col">
                <h4>Compete</h4>
                <ul>
                  <li><Link to="/tournaments">Browse Tournaments</Link></li>
                  <li><Link to="/tournaments?game=bgmi">BGMI</Link></li>
                  <li><Link to="/tournaments?game=freefire">Free Fire</Link></li>
                  <li><Link to="/leaderboard">Leaderboard</Link></li>
                  <li><Link to="/news">News</Link></li>
                </ul>
              </div>

              <div className="foot-col">
                <h4>Organize</h4>
                <ul>
                  <li><Link to="/auth/organizer/register">Host Console</Link></li>
                  <li><Link to="/org/tournaments/create">Bracket Builder</Link></li>
                  <li><Link to="/org/payouts">Prize Splits</Link></li>
                  <li><Link to="/org/settings">Cashfree Integration</Link></li>
                  <li><Link to="/admin/settings">Platform Settings</Link></li>
                </ul>
              </div>

              <div className="foot-col">
                <h4>Company</h4>
                <ul>
                  <li><Link to="/about">About</Link></li>
                  <li><Link to="/news">Press</Link></li>
                  <li><Link to="/dashboard/help-center">Help Center</Link></li>
                  <li><Link to="/auth/login">Contact</Link></li>
                </ul>
              </div>
            </div>

            <div className="foot-bottom">
              <span className="foot-legal">© 2026 {websiteName.toUpperCase()} · BENGALURU · INDIA</span>
              <div className="foot-legal-links">
                <Link to="/terms">Terms</Link>
                <Link to="/privacy">Privacy</Link>
                <Link to="/fair-play">Fair Play</Link>
                <Link to="/login">Admin</Link>
              </div>
            </div>
          </div>
        </footer>
      </div>
    </PageShell>
  );
}

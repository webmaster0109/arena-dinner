import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageShell } from '../components/layout/PageShell';
import { useSiteSettings } from '../context/SiteSettingsContext';
import { tournamentsApi } from '../lib/api';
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
  badgeLeft: string;
  badgeLeftTone: 'live' | 'lime' | 'neutral';
  badgeRight: string;
}

const TICKER_ITEMS = [
  { text: 'BGMI MASTERS - LIVE NOW', prize: '₹ 5,00,000', marker: true },
  { text: 'FREE FIRE INDIA CUP - OPENS 09:00 IST', prize: '₹ 2,50,000', marker: false },
  { text: 'VALORANT CLUTCH NIGHTS - 128 / 128 TEAMS', prize: '', marker: false },
  { text: 'LAST WINNER - GODSXREBORN', prize: '₹ 1,20,000', marker: true },
  { text: 'BGMI DAILY GRIND - ENTRY ₹ 50 - EVERY 2 HOURS', prize: '', marker: false },
  { text: 'NEW: CALL OF DUTY MOBILE BRAWL SERIES - REGISTER NOW', prize: '', marker: false },
];

const HERO_BG_IMAGE = 'https://images.pexels.com/photos/7915509/pexels-photo-7915509.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=1400&w=2200';
const TOURNAMENT_BG_IMAGE = 'https://images.pexels.com/photos/34179707/pexels-photo-34179707.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=1200&w=1800';
const GAME_BG_BGMI = 'https://images.pexels.com/photos/10895248/pexels-photo-10895248.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=1000&w=1600';
const GAME_BG_FF = 'https://images.pexels.com/photos/7862518/pexels-photo-7862518.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=1000&w=1600';
const GAME_BG_VAL = 'https://images.pexels.com/photos/7915509/pexels-photo-7915509.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=1000&w=1600';
const GAME_BG_CS2 = 'https://images.pexels.com/photos/34179707/pexels-photo-34179707.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=1000&w=1600';
const GAME_BG_COD = 'https://images.pexels.com/photos/7915509/pexels-photo-7915509.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=1000&w=1600';
const HOST_BG_IMAGE = 'https://images.pexels.com/photos/34179707/pexels-photo-34179707.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=1400&w=2200';
const FINAL_BG_IMAGE = 'https://images.pexels.com/photos/7915509/pexels-photo-7915509.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=1400&w=2200';

const FALLBACK_TOURNAMENTS: FeaturedTournamentCard[] = [
  {
    id: 'fallback-1',
    title: 'Summer Showdown - India Finals',
    imageUrl: TOURNAMENT_BG_IMAGE,
    gameLabel: 'BGMI - Squad',
    gameArt: 'BGMI',
    format: 'Squad',
    region: 'IN',
    kind: 'Cash',
    prizePool: '5,00,000',
    slotsLabel: '124 / 128',
    slotsPercent: 97,
    slotsWarn: true,
    entryLabel: '₹ 250 / team',
    badgeLeft: 'Live',
    badgeLeftTone: 'live',
    badgeRight: 'Bo5',
  },
  {
    id: 'fallback-2',
    title: 'FF India Cup - Qualifier 04',
    imageUrl: TOURNAMENT_BG_IMAGE,
    gameLabel: 'Free Fire - Squad',
    gameArt: 'FF',
    format: 'Squad',
    region: 'IN',
    kind: 'Cash',
    prizePool: '2,50,000',
    slotsLabel: '82 / 128',
    slotsPercent: 64,
    slotsWarn: false,
    entryLabel: '₹ 100 / team',
    badgeLeft: 'Today - 21:00',
    badgeLeftTone: 'lime',
    badgeRight: 'Bo3',
  },
  {
    id: 'fallback-3',
    title: 'Clutch Nights - Masters Invite',
    imageUrl: TOURNAMENT_BG_IMAGE,
    gameLabel: 'Valorant - 5v5',
    gameArt: 'VAL',
    format: '5v5',
    region: 'SEA',
    kind: 'Invite',
    prizePool: '7,50,000',
    slotsLabel: '34 / 64',
    slotsPercent: 53,
    slotsWarn: false,
    entryLabel: 'Free',
    badgeLeft: 'Sat - 20:00',
    badgeLeftTone: 'neutral',
    badgeRight: 'Premium',
  },
  {
    id: 'fallback-4',
    title: 'Daily Grind - Every 2 Hours',
    imageUrl: TOURNAMENT_BG_IMAGE,
    gameLabel: 'BGMI - Solo',
    gameArt: 'BGMI',
    format: 'Solo',
    region: 'IN',
    kind: 'Cash',
    prizePool: '15,000',
    slotsLabel: '58 / 100',
    slotsPercent: 58,
    slotsWarn: false,
    entryLabel: '₹ 50',
    badgeLeft: 'Daily - 2H',
    badgeLeftTone: 'lime',
    badgeRight: 'Solo',
  },
  {
    id: 'fallback-5',
    title: 'Call of Duty Brawl Series',
    imageUrl: TOURNAMENT_BG_IMAGE,
    gameLabel: 'CODM - MP / BR',
    gameArt: 'CODM',
    format: '5v5',
    region: 'IN',
    kind: 'Cash',
    prizePool: '1,00,000',
    slotsLabel: '12 / 64',
    slotsPercent: 19,
    slotsWarn: false,
    entryLabel: '₹ 150 / team',
    badgeLeft: 'Sun - 18:00',
    badgeLeftTone: 'neutral',
    badgeRight: 'New',
  },
  {
    id: 'fallback-6',
    title: 'Duo Domination - North Region',
    imageUrl: TOURNAMENT_BG_IMAGE,
    gameLabel: 'Free Fire - Duo',
    gameArt: 'FF',
    format: 'Duo',
    region: 'N-IN',
    kind: 'Cash',
    prizePool: '75,000',
    slotsLabel: '58 / 64',
    slotsPercent: 91,
    slotsWarn: true,
    entryLabel: '₹ 75 / duo',
    badgeLeft: 'Filling Fast',
    badgeLeftTone: 'live',
    badgeRight: 'Bo3',
  },
];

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

function mapTournamentToCard(tournament: Tournament, index: number): FeaturedTournamentCard {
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
    badgeLeft,
    badgeLeftTone,
    badgeRight,
  };
}

export function LandingPage() {
  const { settings } = useSiteSettings();
  const [openTournaments, setOpenTournaments] = useState<Tournament[]>([]);
  const websiteName = settings.website_name || 'ArenaDinner';

  useEffect(() => {
    let mounted = true;

    const load = async () => {
      try {
        const items = await tournamentsApi.list({ status: 'open' });
        if (mounted) setOpenTournaments(items);
      } catch {
        if (mounted) setOpenTournaments([]);
      }
    };

    void load();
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
  }, [openTournaments.length]);

  const featuredCards = useMemo(() => {
    const mapped = openTournaments.slice(0, 6).map(mapTournamentToCard);
    if (mapped.length >= 6) return mapped;
    return [...mapped, ...FALLBACK_TOURNAMENTS.slice(0, 6 - mapped.length)];
  }, [openTournaments]);

  const footerParts = useMemo(() => {
    const parts = websiteName.trim().split(/\s+/);
    if (parts.length <= 1) return { first: websiteName, accent: '' };
    return {
      first: parts.slice(0, -1).join(' '),
      accent: parts[parts.length - 1],
    };
  }, [websiteName]);

  return (
    <PageShell variant="public" showFooter={false}>
      <div className="ad-landing">
        <header className="hero">
          <div className="hero-media" aria-hidden="true">
            <img src={HERO_BG_IMAGE} alt="" />
          </div>
          <div className="wrap hero-grid">
            <div className="hero-left">
              <div className="eyebrow">
                <span className="dot" />
                India's #1 Tournament Arena · Season 04
              </div>
              <h1 className="display hero-title">
                <div className="line"><span>Battle.</span></div>
                <div className="line"><span className="outline">Conquer.</span></div>
                <div className="line"><span>Get <span className="slash">Paid.</span></span></div>
              </h1>
              <p className="hero-sub">
                Compete in <strong>BGMI, Free Fire and Valorant</strong> tournaments every day. Verified lobbies,
                anti-cheat monitoring, and <strong>instant UPI payouts</strong> the moment the final kill drops.
              </p>
              <div className="hero-ctas">
                <Link to="/tournaments" className="btn btn-primary">
                  Browse Tournaments
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                </Link>
                <Link to="/auth/organizer/register" className="btn btn-ghost">Host a Tournament</Link>
              </div>
              <div className="hero-trust">
                <div className="hero-trust-item">
                  <div className="hero-trust-num">2.4<span className="unit">M</span></div>
                  <div className="hero-trust-label">Players Registered</div>
                </div>
                <div className="hero-trust-item">
                  <div className="hero-trust-num">₹ 4.2<span className="unit">Cr</span></div>
                  <div className="hero-trust-label">Paid Out in 2026</div>
                </div>
                <div className="hero-trust-item">
                  <div className="hero-trust-num">18<span className="unit">K</span></div>
                  <div className="hero-trust-label">Matches / Month</div>
                </div>
              </div>
            </div>

            <div className="hero-visual">
              <div className="hero-deco-1" />
              <div className="hero-deco-2">// ARENA · PROTOCOL · v4.2.1</div>
              <article className="match-card">
                <div className="match-head">
                  <span className="tag live"><span className="pulse" />Live · Finals</span>
                  <span className="match-meta">Match ID · 8A29F</span>
                </div>
                <h3 className="match-title">BGMI Summer Showdown</h3>
                <p className="match-sub">Erangel · Squad · Best of 5 · Group A</p>

                <div className="match-teams">
                  <div className="team">
                    <div className="team-logo a">GXR</div>
                    <div>
                      <div className="team-name">GodsXReborn</div>
                      <div className="team-rank">Rank #03 · IN</div>
                    </div>
                  </div>
                  <div className="score"><span className="win">3</span><span style={{ color: 'var(--ink-4)' }}>:</span>1</div>
                  <div className="team right">
                    <div className="team-logo b">SV</div>
                    <div>
                      <div className="team-name">StormVipers</div>
                      <div className="team-rank">Rank #07 · IN</div>
                    </div>
                  </div>
                </div>

                <div className="match-stats">
                  <div className="match-stat">
                    <div className="match-stat-label">Prize Pool</div>
                    <div className="match-stat-val lime">₹ 5.00L</div>
                  </div>
                  <div className="match-stat">
                    <div className="match-stat-label">Kill Leader</div>
                    <div className="match-stat-val">ZED · 17</div>
                  </div>
                  <div className="match-stat">
                    <div className="match-stat-label">Viewers</div>
                    <div className="match-stat-val">48.2K</div>
                  </div>
                </div>

                <div className="match-bar"><div className="match-bar-fill" /></div>
                <div className="match-foot">
                  <span className="match-time">⏱ 02:14 remaining</span>
                  <Link to="/leaderboard" className="match-watch">
                    Watch Stream
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                  </Link>
                </div>
              </article>
            </div>
          </div>
        </header>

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

        <section className="section" id="tournaments">
          <div className="wrap">
            <div className="sec-head reveal">
              <div className="sec-head-left">
                <div className="eyebrow"><span className="dot" />Featured This Week</div>
                <h2 className="display sec-title">Tournaments<br />Open for Entry</h2>
                <p className="sec-sub">Hand-picked from active brackets. Register before slots close - most tournaments fill within the hour.</p>
              </div>
              <div className="sec-actions">
                <span className="btn btn-ghost btn-sm">Filter · All Games</span>
                <Link to="/tournaments" className="btn btn-ghost btn-sm">View All →</Link>
              </div>
            </div>

            <div className="tour-grid reveal">
              {featuredCards.map((card) => (
                <article className="tour-card" key={card.id}>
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
                        Register
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                      </Link>
                    </div>
                  </div>
                </article>
              ))}
            </div>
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

            <div className="games-grid reveal">
              <article className="game-card bgmi large">
                <img className="game-media" src={GAME_BG_BGMI} alt="" loading="lazy" decoding="async" />
                <div className="game-glyph">BGMI</div>
                <div className="game-top">
                  <span className="game-label">Most Popular · Rank 01</span>
                  <span className="tag live"><span className="pulse" />Live · 3</span>
                </div>
                <div>
                  <div className="game-name">Battlegrounds<br />Mobile India</div>
                  <div className="game-meta">
                    <div><b>1,200+</b>Active Tournaments</div>
                    <div><b><span className="lime">₹ 82L</span></b>Monthly Prizes</div>
                    <div><b>840K</b>Active Players</div>
                  </div>
                  <div style={{ marginTop: 24 }}>
                    <Link to="/tournaments" className="game-cta">Enter Arena <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M5 12h14M13 6l6 6-6 6" /></svg></Link>
                  </div>
                </div>
              </article>

              <article className="game-card ff">
                <img className="game-media" src={GAME_BG_FF} alt="" loading="lazy" decoding="async" />
                <div className="game-glyph">FF</div>
                <div className="game-top"><span className="game-label">Rank 02</span></div>
                <div>
                  <div className="game-name">Free Fire</div>
                  <div className="game-meta">
                    <div><b>680</b>Active</div>
                    <div><b><span className="lime">₹ 38L</span></b>Monthly</div>
                  </div>
                  <div style={{ marginTop: 18 }}>
                    <Link to="/tournaments" className="game-cta">Enter Arena <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M5 12h14M13 6l6 6-6 6" /></svg></Link>
                  </div>
                </div>
              </article>

              <article className="game-card val">
                <img className="game-media" src={GAME_BG_VAL} alt="" loading="lazy" decoding="async" />
                <div className="game-glyph">VAL</div>
                <div className="game-top"><span className="game-label">Rank 03</span></div>
                <div>
                  <div className="game-name">Valorant</div>
                  <div className="game-meta">
                    <div><b>240</b>Active</div>
                    <div><b><span className="lime">₹ 24L</span></b>Monthly</div>
                  </div>
                  <div style={{ marginTop: 18 }}>
                    <Link to="/tournaments" className="game-cta">Enter Arena <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M5 12h14M13 6l6 6-6 6" /></svg></Link>
                  </div>
                </div>
              </article>

              <article className="game-card csgo">
                <img className="game-media" src={GAME_BG_CS2} alt="" loading="lazy" decoding="async" />
                <div className="game-glyph">CS2</div>
                <div className="game-top"><span className="game-label">Rank 04</span></div>
                <div>
                  <div className="game-name">Counter-<br />Strike 2</div>
                  <div className="game-meta">
                    <div><b>180</b>Active</div>
                    <div><b><span className="lime">₹ 18L</span></b>Monthly</div>
                  </div>
                  <div style={{ marginTop: 18 }}>
                    <Link to="/tournaments" className="game-cta">Enter Arena <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M5 12h14M13 6l6 6-6 6" /></svg></Link>
                  </div>
                </div>
              </article>

              <article className="game-card cod">
                <img className="game-media" src={GAME_BG_COD} alt="" loading="lazy" decoding="async" />
                <div className="game-glyph">COD</div>
                <div className="game-top">
                  <span className="game-label">New · Rank 05</span>
                  <span className="tag lime">Beta</span>
                </div>
                <div>
                  <div className="game-name">Call of Duty<br />Mobile</div>
                  <div className="game-meta">
                    <div><b>120</b>Active</div>
                    <div><b><span className="lime">₹ 12L</span></b>Monthly</div>
                  </div>
                  <div style={{ marginTop: 18 }}>
                    <Link to="/tournaments" className="game-cta">Enter Arena <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M5 12h14M13 6l6 6-6 6" /></svg></Link>
                  </div>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section className="section how-section">
          <div className="wrap">
            <div className="sec-head reveal">
              <div className="sec-head-left">
                <div className="eyebrow"><span className="dot" />The Process</div>
                <h2 className="display sec-title">From Signup<br />to <span style={{ color: 'var(--lime)' }}>Payout</span>.</h2>
                <p className="sec-sub">Four steps. No gatekeeping. Average time from match-end to money-in-bank is 8 minutes.</p>
              </div>
            </div>

            <div className="how-grid reveal">
              <div className="how-step">
                <div className="how-num">01</div>
                <h3 className="how-title">Create Your Team</h3>
                <p className="how-desc">Sign up with UPI, verify your gaming ID, and invite squad-mates with a share code.</p>
              </div>
              <div className="how-step">
                <div className="how-num">02</div>
                <h3 className="how-title">Enter a Bracket</h3>
                <p className="how-desc">Browse active tournaments. Filter by game, entry fee, prize pool, and start time.</p>
              </div>
              <div className="how-step">
                <div className="how-num">03</div>
                <h3 className="how-title">Drop & Dominate</h3>
                <p className="how-desc">Custom lobby codes sent before match start. Live stats, anti-cheat, and scoring.</p>
              </div>
              <div className="how-step">
                <div className="how-num">04</div>
                <h3 className="how-title">Cash Out</h3>
                <p className="how-desc">Winnings land in your bank via Cashfree. Average settlement: 8 minutes.</p>
              </div>
            </div>
          </div>
        </section>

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

        <section className="section host-section" id="host">
          <div className="wrap reveal">
            <div className="host-banner">
              <div className="host-media" aria-hidden="true">
                <img src={HOST_BG_IMAGE} alt="" loading="lazy" decoding="async" />
              </div>
              <div>
                <div className="eyebrow"><span className="dot" />For Organizers · Clans · Creators</div>
                <h2 className="display host-title">Run Your Own<br />Tournament.</h2>
                <p className="host-desc">Build custom brackets in under 90 seconds. Collect entry fees via Cashfree, split prize pools automatically, and broadcast matches from one dashboard.</p>
                <ul className="host-features">
                  <li>Single & Double Elimination, Round Robin, Battle Royale formats</li>
                  <li>Automatic Cashfree prize splits across top finishers</li>
                  <li>Embeddable widgets, check-in codes, custom lobby automation</li>
                  <li>Zero platform fee on free tournaments · 4% on paid entries</li>
                </ul>
                <div className="host-ctas">
                  <Link to="/auth/organizer/register" className="btn btn-primary">
                    Open Host Console
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                  </Link>
                  <Link to="/org/dashboard" className="btn btn-ghost">See Live Demo</Link>
                </div>
              </div>

              <div className="host-visual">
                <div className="bracket">
                  <div className="bracket-round">
                    <div className="bracket-label">Quarter-final</div>
                    <div className="bracket-match won"><span className="team-name">GodsXReborn</span><span className="team-score">15</span></div>
                    <div className="bracket-match"><span className="team-name">IronReign</span><span className="team-score">09</span></div>
                  </div>
                  <div className="bracket-round">
                    <div className="bracket-label">Semi-final</div>
                    <div className="bracket-match won"><span className="team-name">GodsXReborn</span><span className="team-score">13</span></div>
                    <div className="bracket-match"><span className="team-name">Phoenix Arise</span><span className="team-score">11</span></div>
                  </div>
                  <div className="bracket-round">
                    <div className="bracket-label">Grand Final</div>
                    <div className="bracket-champ">
                      <div>
                        <div className="champ-label">Champion · Bo5 · 3-1</div>
                        <div className="champ-name">GodsXReborn</div>
                      </div>
                      <div className="champ-rank">01</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="final">
          <div className="final-media" aria-hidden="true">
            <img src={FINAL_BG_IMAGE} alt="" loading="lazy" decoding="async" />
          </div>
          <div className="wrap">
            <div className="eyebrow final-eyebrow"><span className="dot" />The Arena is Open</div>
            <h2 className="final-kicker">
              <span className="outline">Stop Scrolling.</span><br />
              Start <span style={{ color: 'var(--lime)' }}>Winning.</span>
            </h2>
            <p className="final-desc">Your first tournament entry is on us. Register in 30 seconds and drop into a live lobby tonight.</p>
            <div className="final-ctas">
              <Link to="/auth/player/register" className="btn btn-primary">
                Claim Free Entry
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
                <div className="foot-brand">
                  {footerParts.first}
                  {footerParts.accent ? <span style={{ color: 'var(--lime)' }}> {footerParts.accent}</span> : null}
                </div>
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
                <a href="#">Terms</a>
                <a href="#">Privacy</a>
                <a href="#">Fair Play</a>
                <a href="#">18+</a>
              </div>
            </div>
          </div>
        </footer>
      </div>
    </PageShell>
  );
}

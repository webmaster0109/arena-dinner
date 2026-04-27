import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Lightbulb, Rocket, ShieldCheck, Users } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import { Skeleton, SkeletonText } from '../components/ui/Skeleton';

const INTRO_PRIMARY =
  'At UprisingX Esports, we are not just creating a platform — we are building the future of competitive gaming. As a rising startup, our vision is to empower gamers with innovative experiences, stronger communities, and new opportunities to compete and shine. From casual players to aspiring champions, we are here to make esports more engaging, inclusive, and exciting for everyone. Step into the arena, connect with fellow players, and grow with us as we take gaming to the next level.';

const INTRO_SECONDARY =
  'UprisingX Esports is a growing esports startup built for players, teams, and gaming communities who want more than just another tournament platform. We are focused on creating a space where competition feels exciting, opportunities feel real, and every player has a chance to grow. Our platform is designed to bring together innovation, accessibility, and community so that gamers at every level can compete with confidence and connect with purpose.';

const INTRO_VALUES =
  'We believe esports is more than entertainment. It is a fast-moving digital ecosystem powered by skill, teamwork, ambition, and passion. That is why we are building UprisingX Esports with a clear vision: to support the next generation of gamers through better experiences, stronger communities, and meaningful competitive opportunities.';

const STORY_TEXT =
  'UprisingX Esports began with a simple idea: competitive gaming should be more organized, more inclusive, and more rewarding for everyone. Too often, talented players struggle to find the right opportunities, small teams lack visibility, and communities miss out on platforms that truly support their growth. We saw that gap and decided to build something better.';

const STORY_TEXT_CONTINUED =
  'As a startup, we are driven by energy, ambition, and a deep understanding of what modern gamers want. We are building a platform where rising players can showcase their skills, teams can compete and grow, and organizers can create engaging tournaments with confidence. UprisingX Esports is not just about hosting matches — it is about helping build the future of the esports community.';

const MISSION =
  'Our mission is to make esports more accessible, engaging, and empowering for players of all skill levels. We want to create an ecosystem where competition is fair, communities are strong, and every gamer has the opportunity to rise.';

const VISION =
  'Our vision is to become a trusted esports platform that connects players, teams, organizers, and fans through innovation and community-driven experiences. We aim to shape a future where esports is not only bigger, but better — more inclusive, more exciting, and more rewarding for everyone involved.';

const VALUES = [
  {
    title: 'Innovation',
    text: 'We are building with a forward-thinking mindset, using modern technology and fresh ideas to improve the esports experience.',
    icon: <Lightbulb size={18} />,
  },
  {
    title: 'Community',
    text: 'Esports grows stronger when people grow together. We believe in building a platform that encourages connection, teamwork, and long-term community value.',
    icon: <Users size={18} />,
  },
  {
    title: 'Opportunity',
    text: 'Every player deserves a chance to compete, improve, and be seen. We want to open doors for both casual gamers and serious competitors.',
    icon: <Rocket size={18} />,
  },
  {
    title: 'Growth',
    text: 'As a startup, growth is at the core of everything we do — growth for our platform, growth for our partners, and growth for the players who trust us.',
    icon: <ShieldCheck size={18} />,
  },
];

const WHY_UPRISING =
  'At UprisingX Esports, we are creating more than a platform. We are building a competitive environment where players can challenge themselves, teams can build their identity, and communities can thrive. Our focus is on delivering experiences that feel modern, exciting, and player-first.';

const WHY_UPRISING_CONTINUED =
  'Whether you are entering your first competition, building a serious roster, or looking for a community that matches your passion, UprisingX Esports is designed to support your journey. We are here to help players rise, teams unite, and esports move forward.';

function AboutSkeleton() {
  return (
    <div className="max-w-7xl mx-auto px-6 py-16 space-y-12" aria-hidden="true">
      {/* Hero + Mission/Vision */}
      <section className="grid xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8 arena-card-premium p-8 md:p-10 space-y-5">
          <Skeleton height={11} width={180} />
          <div className="space-y-2 mt-3">
            <Skeleton height={44} width="80%" />
            <Skeleton height={44} width="60%" />
          </div>
          <div className="mt-7 space-y-4">
            <SkeletonText lines={4} />
            <SkeletonText lines={4} />
            <SkeletonText lines={3} />
          </div>
        </div>
        <div className="xl:col-span-4 space-y-6">
          <div className="arena-card-premium p-6 space-y-3">
            <Skeleton height={11} width={100} />
            <SkeletonText lines={4} />
          </div>
          <div className="arena-card-premium p-6 space-y-3">
            <Skeleton height={11} width={90} />
            <SkeletonText lines={4} />
          </div>
        </div>
      </section>

      {/* Our Story */}
      <div className="arena-card-premium p-8 md:p-10 space-y-5">
        <Skeleton height={11} width={90} />
        <div className="mt-5 grid md:grid-cols-2 gap-8">
          <SkeletonText lines={5} />
          <SkeletonText lines={5} />
        </div>
      </div>

      {/* Core Values */}
      <div className="space-y-5">
        <div className="space-y-2">
          <Skeleton height={11} width={140} />
          <Skeleton height={36} width={200} />
        </div>
        <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="arena-card-premium p-6 space-y-4">
              <Skeleton height={40} width={40} rounded="lg" />
              <Skeleton height={24} width="60%" />
              <SkeletonText lines={3} />
            </div>
          ))}
        </div>
      </div>

      {/* Why UprisingX */}
      <div className="arena-card-premium p-8 md:p-10 space-y-4">
        <Skeleton height={11} width={160} />
        <SkeletonText lines={4} />
        <SkeletonText lines={3} />
        <div className="mt-8 flex gap-3">
          <Skeleton height={48} width={180} rounded="lg" />
          <Skeleton height={48} width={140} rounded="lg" />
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
      <div className="min-h-screen bg-arena-bg bg-[radial-gradient(circle_at_10%_8%,rgba(245,158,11,0.14),transparent_34%),radial-gradient(circle_at_90%_0%,rgba(14,165,233,0.12),transparent_30%)]">
        {!ready ? (
          <AboutSkeleton />
        ) : (
          <div
            className="max-w-7xl mx-auto px-6 py-16 space-y-12"
            style={{ animation: 'fadeInUp 0.4s ease both' }}
          >
            <section className="grid xl:grid-cols-12 gap-6">
              <div className="xl:col-span-8 arena-card-premium p-8 md:p-10">
                <p className="text-2xs uppercase tracking-[0.22em] text-cyan-300 font-semibold">About UprisingX Esports</p>
                <h1 className="font-display text-2xl md:text-5xl text-white leading-[0.95] mt-3">
                  Building The Future
                  <br />
                  Of Competitive Gaming
                </h1>
                <div className="mt-7 space-y-5 text-slate-300 leading-8">
                  <p>{INTRO_PRIMARY}</p>
                  <p>{INTRO_SECONDARY}</p>
                  <p>{INTRO_VALUES}</p>
                </div>
              </div>

              <div className="xl:col-span-4 space-y-6">
                <div className="arena-card-premium p-6">
                  <p className="text-2xs uppercase tracking-[0.2em] text-cyan-300 font-semibold">Our Mission</p>
                  <p className="text-slate-300 leading-7 mt-3">{MISSION}</p>
                </div>
                <div className="arena-card-premium p-6">
                  <p className="text-2xs uppercase tracking-[0.2em] text-gold-400 font-semibold">Our Vision</p>
                  <p className="text-slate-300 leading-7 mt-3">{VISION}</p>
                </div>
              </div>
            </section>

            <section className="arena-card-premium p-8 md:p-10">
              <p className="text-2xs uppercase tracking-[0.2em] text-cyan-300 font-semibold">Our Story</p>
              <div className="mt-5 grid md:grid-cols-2 gap-8 text-slate-300 leading-8">
                <p>{STORY_TEXT}</p>
                <p>{STORY_TEXT_CONTINUED}</p>
              </div>
            </section>

            <section className="space-y-5">
              <div className="flex items-end justify-between gap-4 flex-wrap">
                <div>
                  <p className="text-2xs uppercase tracking-[0.2em] text-cyan-300 font-semibold">What We Stand For</p>
                  <h2 className="font-display text-4xl text-white mt-2">Core Principles</h2>
                </div>
              </div>
              <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-5">
                {VALUES.map((value) => (
                  <article key={value.title} className="arena-card-premium p-6">
                    <div className="w-10 h-10 rounded-xl bg-gold-500/12 text-gold-400 flex items-center justify-center mb-4">
                      {value.icon}
                    </div>
                    <h3 className="font-display text-2xl text-white">{value.title}</h3>
                    <p className="text-sm text-slate-400 leading-7 mt-3">{value.text}</p>
                  </article>
                ))}
              </div>
            </section>

            <section className="arena-card-premium p-8 md:p-10">
              <p className="text-2xs uppercase tracking-[0.2em] text-gold-400 font-semibold">Why UprisingX Esports</p>
              <div className="mt-4 space-y-4 text-slate-300 leading-8">
                <p>{WHY_UPRISING}</p>
                <p>{WHY_UPRISING_CONTINUED}</p>
              </div>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link
                  to="/tournaments"
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gold-500 text-arena-bg font-semibold hover:bg-gold-400 transition-colors"
                >
                  Explore Tournaments
                  <ArrowRight size={15} />
                </Link>
                <Link
                  to="/auth/player/register"
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl border border-arena-border text-slate-300 hover:text-white hover:border-gold-500/60 transition-colors"
                >
                  Join UprisingX
                </Link>
              </div>
            </section>
          </div>
        )}
      </div>
    </PageShell>
  );
}

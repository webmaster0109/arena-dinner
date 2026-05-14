/**
 * Arena 3D — Wondermakers-inspired design
 * Aesthetic: Off-white base · Bold black type · Neon lime accent · Sticky card stacking
 * Animations: Scene-entrance · Text clip reveals · Stagger index · Magnetic pill buttons · Marquee
 */
import { useEffect, useRef, useState, useCallback, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

/* ─── theme tokens ──────────────────────────────────────────────────────── */
const T = {
  bg:      '#f5f5f3',   // off-white base
  bgDark:  '#0c0c0c',   // near-black
  ink:     '#0c0c0c',   // primary text
  inkMid:  '#555',
  inkFaint:'#aaa',
  neon:    '#c8f03a',   // lime-neon accent
  white:   '#ffffff',
  border:  'rgba(12,12,12,.12)',
  borderW: 'rgba(255,255,255,.12)',
};

/* ─── images ─────────────────────────────────────────────────────────────── */
const IMG = {
  hero:    'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=1800&q=80',
  bgmi:    'https://images.unsplash.com/photo-1511512578047-dfb367046420?w=900&q=80',
  ff:      'https://images.unsplash.com/photo-1593305841991-05c297ba4575?w=900&q=80',
  codm:    'https://images.unsplash.com/photo-1535223289429-462ea9301402?w=900&q=80',
  stadium: 'https://images.unsplash.com/photo-1560253023-3ec5d502959f?w=1600&q=80',
  payout:  'https://images.unsplash.com/photo-1607083206968-13611e3d76db?w=900&q=80',
  p1:      'https://images.unsplash.com/photo-1586182987320-4f376d39d787?w=300&q=80',
  p2:      'https://images.unsplash.com/photo-1552058544-f2b08422138a?w=300&q=80',
  p3:      'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=300&q=80',
};

/* ─── data ──────────────────────────────────────────────────────────────── */
const GAMES = [
  {
    id: 'bgmi', label: 'BGMI', fullName: 'Battlegrounds\nMobile India',
    img: IMG.bgmi, tag: 'Most Popular', rank: '01',
    prize: '₹82L', players: '840K', active: '1,200+',
    desc: 'Battle Royale · Squad · Solo · Duo',
    accent: '#c8f03a', accentText: '#0c0c0c',
    badge: 'INDIA #1',
  },
  {
    id: 'ff', label: 'Free Fire', fullName: 'Garena\nFree Fire',
    img: IMG.ff, tag: 'Trending', rank: '02',
    prize: '₹38L', players: '620K', active: '680+',
    desc: 'Survival · Fast-paced · Mobile · Daily',
    accent: '#ff6b35', accentText: '#ffffff',
    badge: 'DAILY CUPS',
  },
  {
    id: 'codm', label: 'COD Mobile', fullName: 'Call of Duty\nMobile',
    img: IMG.codm, tag: 'Rising', rank: '03',
    prize: '₹12L', players: '120K', active: '120+',
    desc: 'Battle Royale · Multiplayer · Rising',
    accent: '#22d3ee', accentText: '#0c0c0c',
    badge: 'BETA',
  },
];

const BUILD_CARDS = [
  { n:'01', title:'Register',     sub:'30-sec signup. UPI KYC optional.',          img:IMG.bgmi  },
  { n:'02', title:'Join Bracket', sub:'Browse by game, prize, region & format.',   img:IMG.ff    },
  { n:'03', title:'Drop In',      sub:'Lobby code sent. Anti-cheat active.',       img:IMG.codm  },
  { n:'04', title:'Get Paid',     sub:'UPI settlement avg 8 min from match close.',img:IMG.payout},
];

const FEATURES = [
  { icon:'01', title:'Anti-Cheat Shield',     desc:'Real-time ML detection across all lobbies. Zero tolerance.' },
  { icon:'02', title:'8-Min UPI Payouts',     desc:'Winnings wired via Cashfree the moment the kill feed locks.' },
  { icon:'03', title:'Verified Brackets',     desc:'Cryptographically signed results. Tamper-proof. Auditable.'  },
  { icon:'04', title:'Region-Locked Lobbies', desc:'Sub-20ms ping matchmaking. Your city, your server.'         },
  { icon:'05', title:'Live Analytics',        desc:'Kill feeds, zone timers, heatmaps — streamed at 60fps.'     },
  { icon:'06', title:'Ranked Seasons',        desc:'Monthly resets, platinum badges, exclusive prize tracks.'    },
];

const STATS = [
  { num:'2.4M',   label:'Players registered' },
  { num:'₹4.2Cr', label:'Paid out in 2026'   },
  { num:'18K+',   label:'Matches per month'  },
  { num:'99.8%',  label:'Payout success'     },
];

const MARQUEE_WORDS = ['BGMI','FREE FIRE','COD MOBILE','LIVE NOW','UPI IN 8 MIN','INDIA #1','ANTI-CHEAT','WIN BIG','SQUAD UP','DAILY CUPS'];

const TESTIMONIALS = [
  { name:'Arjun "ZED" Sharma',    role:'BGMI Pro · Mumbai',       img:IMG.p1, quote:'Payout hit my UPI 6 minutes after the grand final. No other platform is even close.' },
  { name:'Priya "PHOENIX" Nair',  role:'Free Fire Captain · Kochi',img:IMG.p2, quote:'We\'ve run 40+ tournaments here. Lobby codes, anti-cheat, live stats — everything works.' },
  { name:'Rohan "STORM" Gupta',   role:'Valorant IGL · Delhi',    img:IMG.p3, quote:'The ranked system finally rewards strategy over grinding. Season 3 was our breakthrough.' },
];

/* ════════════════════════════════════════════════════════════════════════════
   ATOMS
════════════════════════════════════════════════════════════════════════════ */

/* Pill button — Wondermakers arrow-pill style */
function PillBtn({
  children, to, dark=false, neon=false, className='',
}: { children:React.ReactNode; to?:string; dark?:boolean; neon?:boolean; className?:string }) {
  const r = useRef<HTMLDivElement>(null);
  const onMove = (e: React.MouseEvent) => {
    const el = r.current; if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = (e.clientX - rect.left - rect.width/2) * .28;
    const y = (e.clientY - rect.top  - rect.height/2)* .28;
    gsap.to(el, { x, y, duration:.25, ease:'power2.out' });
  };
  const onLeave = () => gsap.to(r.current, { x:0,y:0, duration:.7, ease:'elastic.out(1,.45)' });

  const bg   = neon ? T.neon  : dark ? T.bgDark : T.white;
  const fg   = neon ? T.ink   : dark ? T.white  : T.ink;
  const arBg = neon ? T.ink   : dark ? T.neon   : T.bgDark;
  const arFg = neon ? T.white : dark ? T.bgDark : T.white;
  const border = neon ? T.neon : dark ? 'rgba(255,255,255,.2)' : T.border;

  const inner = (
    <span className="flex items-center justify-between gap-6 w-full">
      <span className="text-sm font-bold tracking-wide">{children}</span>
      <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 text-sm font-bold"
        style={{ background:arBg, color:arFg }}>→</span>
    </span>
  );

  const cls = `block px-5 py-3 rounded-full border cursor-pointer select-none ${className}`;
  const sty = { background:bg, color:fg, borderColor:border };

  return (
    <div ref={r} className="inline-block" onMouseMove={onMove} onMouseLeave={onLeave}>
      {to
        ? <Link to={to} className={`${cls} no-underline`} style={sty}>{inner}</Link>
        : <span className={cls} style={sty}>{inner}</span>}
    </div>
  );
}

/* Clip reveal — text slides up from behind a mask */
function ClipReveal({ children, delay=0, className='' }: {
  children:React.ReactNode; delay?:number; className?:string;
}) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const o = outer.current; const inn = inner.current; if (!o||!inn) return;
    gsap.set(inn, { y:'105%' });
    const t = ScrollTrigger.create({
      trigger:o, start:'top 90%',
      onEnter:() => gsap.to(inn, { y:'0%', duration:1, delay, ease:'power3.out' }),
    });
    return () => t.kill();
  }, [delay]);
  return (
    <div ref={outer} className={`overflow-hidden ${className}`}>
      <div ref={inner}>{children}</div>
    </div>
  );
}

/* Fade up */
function FadeUp({ children, delay=0, className='', style }: {
  children:React.ReactNode; delay?:number; className?:string; style?:CSSProperties;
}) {
  const r = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = r.current; if (!el) return;
    gsap.set(el, { opacity:0, y:32 });
    const t = ScrollTrigger.create({
      trigger:el, start:'top 88%',
      onEnter:()=>gsap.to(el,{opacity:1,y:0,duration:.9,delay,ease:'power3.out'}),
    });
    return ()=>t.kill();
  },[delay]);
  return <div ref={r} className={className} style={style}>{children}</div>;
}

/* Label pill */
function Label({ children, dark=false }: { children:React.ReactNode; dark?:boolean }) {
  return (
    <FadeUp>
      <span className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[.18em] px-4 py-2 rounded-full mb-6"
        style={{
          background: dark ? 'rgba(255,255,255,.08)' : 'rgba(12,12,12,.07)',
          color: dark ? T.white : T.ink,
          border: `1px solid ${dark ? 'rgba(255,255,255,.12)' : T.border}`,
        }}>
        <span className="w-1.5 h-1.5 rounded-full inline-block" style={{ background: T.neon }} />
        {children}
      </span>
    </FadeUp>
  );
}

/* Section divider */
function Divider({ dark=false }) {
  return <div style={{ height:1, background: dark ? 'rgba(255,255,255,.09)' : T.border }} />;
}

/* ════════════════════════════════════════════════════════════════════════════
   MARQUEE
════════════════════════════════════════════════════════════════════════════ */
function Marquee({ dark=false, reverse=false }: { dark?:boolean; reverse?:boolean }) {
  const inner = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = inner.current; if (!el) return;
    const dir = reverse ? '50%' : '-50%';
    gsap.fromTo(el, { x: reverse?'-50%':'0%' }, { x: dir, duration:24, repeat:-1, ease:'none' });
  }, [reverse]);
  const words = [...MARQUEE_WORDS,...MARQUEE_WORDS,...MARQUEE_WORDS,...MARQUEE_WORDS];
  return (
    <div className="overflow-hidden py-5" style={{
      borderTop:`1px solid ${dark?'rgba(255,255,255,.09)':T.border}`,
      borderBottom:`1px solid ${dark?'rgba(255,255,255,.09)':T.border}`,
      background: dark ? 'rgba(255,255,255,.03)' : 'rgba(12,12,12,.03)',
    }}>
      <div ref={inner} className="flex gap-10 whitespace-nowrap" style={{ width:'max-content' }}>
        {words.map((w,i)=>(
          <span key={i} className="text-[11px] font-black uppercase tracking-[.25em] flex items-center gap-10"
            style={{ color: i%2===0 ? (dark?T.white:T.ink) : T.neon }}>
            {w}
            <span style={{ color: dark?'rgba(255,255,255,.2)':'rgba(12,12,12,.2)' }}>·</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
   CURSOR
════════════════════════════════════════════════════════════════════════════ */
function Cursor() {
  const dot  = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onMove = (e:MouseEvent) => {
      gsap.to(dot.current,  { x:e.clientX, y:e.clientY, duration:.08 });
      gsap.to(ring.current, { x:e.clientX, y:e.clientY, duration:.35 });
    };
    const onEnterLink = () => {
      gsap.to(ring.current, { scale:2.2, opacity:.6, duration:.3 });
      gsap.to(dot.current,  { scale:0, duration:.2 });
    };
    const onLeaveLink = () => {
      gsap.to(ring.current, { scale:1, opacity:1, duration:.4 });
      gsap.to(dot.current,  { scale:1, duration:.2 });
    };
    window.addEventListener('mousemove', onMove);
    document.querySelectorAll('a,button,[role=button]').forEach(el => {
      el.addEventListener('mouseenter', onEnterLink);
      el.addEventListener('mouseleave', onLeaveLink);
    });
    return () => window.removeEventListener('mousemove', onMove);
  }, []);
  return (
    <>
      <div ref={dot}  className="fixed pointer-events-none z-[9999] rounded-full -translate-x-1/2 -translate-y-1/2"
        style={{ width:6,height:6,background:T.ink,top:0,left:0,willChange:'transform' }} />
      <div ref={ring} className="fixed pointer-events-none z-[9998] rounded-full border -translate-x-1/2 -translate-y-1/2"
        style={{ width:32,height:32,top:0,left:0,borderColor:T.ink,willChange:'transform' }} />
    </>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
   GAME CARD — immersive dark hero layout
════════════════════════════════════════════════════════════════════════════ */
function GameCard({ game, index }: { game:typeof GAMES[0]; index:number }) {
  const r   = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLDivElement>(null);
  const [hov, setHov] = useState(false);

  useEffect(() => {
    const el = r.current; if (!el) return;
    gsap.set(el, { opacity:0, y:80, scale:.96 });
    const t = ScrollTrigger.create({
      trigger:el, start:'top 90%',
      onEnter:()=>gsap.to(el,{opacity:1,y:0,scale:1,duration:.9,delay:index*.15,ease:'power3.out'}),
    });
    return ()=>t.kill();
  },[index]);

  const onMove = (e:React.MouseEvent<HTMLDivElement>) => {
    const el = r.current; if (!el) return;
    const rect = el.getBoundingClientRect();
    const x=(e.clientX-rect.left)/rect.width, y=(e.clientY-rect.top)/rect.height;
    gsap.to(el, { rotateX:(y-.5)*-8, rotateY:(x-.5)*8, scale:1.025, duration:.3, ease:'power2.out', transformPerspective:900 });
    gsap.to(img.current, { scale:1.1, duration:.6, ease:'power2.out' });
    setHov(true);
  };
  const onLeave = () => {
    gsap.to(r.current, { rotateX:0,rotateY:0,scale:1, duration:.7, ease:'elastic.out(1,.45)' });
    gsap.to(img.current, { scale:1, duration:.5, ease:'power2.out' });
    setHov(false);
  };

  const lines = game.fullName.split('\n');

  return (
    <Link to="/tournaments">
      <div ref={r} className="relative rounded-3xl overflow-hidden cursor-pointer group"
        style={{
          background: '#0a0a0a',
          border: `1px solid rgba(255,255,255,.08)`,
          transformStyle: 'preserve-3d',
          boxShadow: hov ? `0 32px 80px rgba(0,0,0,.6), 0 0 0 1px ${game.accent}40` : '0 8px 40px rgba(0,0,0,.4)',
          transition: 'box-shadow .3s ease',
        }}
        onMouseMove={onMove} onMouseLeave={onLeave} onMouseEnter={()=>setHov(true)}>

        {/* full-bleed hero image */}
        <div className="relative overflow-hidden" style={{ height: 420 }}>
          <div ref={img} className="absolute inset-0 will-change-transform">
            <img src={game.img} alt={game.label} className="w-full h-full object-cover" loading="lazy" />
          </div>
          {/* rich gradient overlay */}
          <div className="absolute inset-0" style={{
            background: `linear-gradient(180deg,
              rgba(0,0,0,0.1) 0%,
              rgba(0,0,0,0.25) 35%,
              rgba(0,0,0,0.7) 65%,
              rgba(0,0,0,0.95) 100%)`,
          }} />
          {/* accent glow at bottom */}
          <div className="absolute inset-x-0 bottom-0 h-32" style={{
            background: `radial-gradient(ellipse at 50% 100%, ${game.accent}25 0%, transparent 70%)`,
          }} />

          {/* rank badge — top left */}
          <div className="absolute top-5 left-5 flex items-center gap-2">
            <span className="text-[10px] font-black uppercase tracking-[0.18em] px-2.5 py-1 rounded-full"
              style={{ background: `${game.accent}22`, color: game.accent, border: `1px solid ${game.accent}44` }}>
              RANK {game.rank}
            </span>
          </div>

          {/* status badge — top right */}
          <div className="absolute top-5 right-5">
            <span className="text-[10px] font-black uppercase tracking-widest px-3 py-1 rounded-full"
              style={{ background: game.accent, color: game.accentText }}>
              {game.badge}
            </span>
          </div>

          {/* hover CTA overlay */}
          <div className="absolute inset-0 flex items-center justify-center transition-opacity duration-300"
            style={{ opacity: hov ? 1 : 0 }}>
            <div className="flex items-center gap-2 px-6 py-3 rounded-full font-black text-sm uppercase tracking-widest"
              style={{ background: game.accent, color: game.accentText, boxShadow: `0 8px 32px ${game.accent}60` }}>
              Enter Arena
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path d="M1 7h12M8 2l5 5-5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
          </div>

          {/* game title — bottom of image */}
          <div className="absolute bottom-0 inset-x-0 p-6">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] mb-2" style={{ color: `${game.accent}cc` }}>
              {game.tag}
            </p>
            <h3 className="font-black leading-none text-white" style={{ fontSize: 'clamp(1.6rem, 3vw, 2.2rem)' }}>
              {lines.map((line, i) => (
                <span key={i} className="block">{line}</span>
              ))}
            </h3>
            <p className="text-xs mt-2" style={{ color: 'rgba(255,255,255,.5)' }}>{game.desc}</p>
          </div>
        </div>

        {/* stats bar */}
        <div className="px-6 py-5 grid grid-cols-3 gap-4"
          style={{ borderTop: `1px solid rgba(255,255,255,.06)` }}>
          {[
            { k: 'Prize Pool', v: game.prize },
            { k: 'Active', v: game.active },
            { k: 'Players', v: game.players },
          ].map((s, i) => (
            <div key={i} className={i > 0 ? 'border-l pl-4' : ''} style={{ borderColor: 'rgba(255,255,255,.06)' }}>
              <p className="text-[9px] uppercase tracking-[0.15em] mb-1.5" style={{ color: 'rgba(255,255,255,.35)' }}>{s.k}</p>
              <p className="font-black text-sm" style={{ color: i === 0 ? game.accent : '#fff' }}>{s.v}</p>
            </div>
          ))}
        </div>
      </div>
    </Link>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
   STICKY BUILD CARDS
════════════════════════════════════════════════════════════════════════════ */
function BuildCard({ card, index }: { card:typeof BUILD_CARDS[0]; index:number }) {
  const r = useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const el=r.current; if(!el) return;
    gsap.set(el,{opacity:0,y:80,scale:.96});
    const t=ScrollTrigger.create({
      trigger:el,start:'top 88%',
      onEnter:()=>gsap.to(el,{opacity:1,y:0,scale:1,duration:.85,ease:'power3.out',delay:index*.05}),
    });
    return()=>t.kill();
  },[index]);

  return (
    <div ref={r} className="sticky rounded-3xl overflow-hidden"
      style={{
        top:`${80+index*20}px`,
        marginBottom:'-18%',
        border:`1px solid ${T.border}`,
        background:T.white,
        boxShadow:'0 8px 40px rgba(0,0,0,.08)',
      }}>
      <div className="relative overflow-hidden" style={{ height:260 }}>
        <img src={card.img} alt="" className="w-full h-full object-cover" loading="lazy" />
        <div className="absolute inset-0" style={{
          background:'linear-gradient(to bottom,transparent 30%,rgba(0,0,0,.6))',
        }} />
        <div className="absolute top-5 left-5">
          <span className="text-xs font-black px-3 py-1.5 rounded-full"
            style={{ background:T.neon, color:T.ink }}>Step {card.n}</span>
        </div>
      </div>
      <div className="p-7">
        <h3 className="text-2xl font-black mb-2" style={{ color:T.ink }}>{card.title}</h3>
        <p className="text-sm leading-relaxed" style={{ color:T.inkMid }}>{card.sub}</p>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
   FEATURE ROW
════════════════════════════════════════════════════════════════════════════ */
function FeatRow({ feat, index, dark=false }: { feat:typeof FEATURES[0]; index:number; dark?:boolean }) {
  const r = useRef<HTMLDivElement>(null);
  const [hov,setHov]=useState(false);
  useEffect(()=>{
    const el=r.current; if(!el) return;
    gsap.set(el,{opacity:0,x:-30});
    const t=ScrollTrigger.create({
      trigger:el,start:'top 88%',
      onEnter:()=>gsap.to(el,{opacity:1,x:0,duration:.7,delay:index*.06,ease:'power3.out'}),
    });
    return()=>t.kill();
  },[index]);

  const bord = dark?'rgba(255,255,255,.09)':T.border;
  return (
    <div ref={r} className="flex items-center justify-between gap-8 py-6 cursor-default"
      style={{ borderBottom:`1px solid ${bord}`, opacity:0 }}
      onMouseEnter={()=>{setHov(true);gsap.to(r.current,{x:6,duration:.2});}}
      onMouseLeave={()=>{setHov(false);gsap.to(r.current,{x:0,duration:.4,ease:'elastic.out(1,.5)'}); }}>
      <div className="flex items-center gap-6">
        <span className="text-xs font-black tabular-nums" style={{ color:T.neon }}>{feat.icon}</span>
        <h3 className="font-black text-base md:text-lg" style={{ color:dark?T.white:T.ink }}>{feat.title}</h3>
      </div>
      <p className="text-sm leading-relaxed max-w-xs text-right hidden md:block" style={{ color:dark?T.inkFaint:T.inkMid }}>
        {feat.desc}
      </p>
      <span className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center transition-all duration-300"
        style={{ background:hov?T.neon:'transparent', border:`1px solid ${hov?T.neon:bord}`, color:hov?T.ink:(dark?T.white:T.ink) }}>
        →
      </span>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
   HERO FLOATING CARD
════════════════════════════════════════════════════════════════════════════ */
function LiveWidget() {
  const r = useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!r.current) return;
    gsap.fromTo(r.current,{opacity:0,y:40},{opacity:1,y:0,duration:1,delay:1.3,ease:'power3.out'});
    gsap.to(r.current,{y:-10,duration:3.5,repeat:-1,yoyo:true,ease:'sine.inOut',delay:2.5});
  },[]);
  return (
    <div ref={r} className="rounded-2xl p-5 w-64 opacity-0"
      style={{ background:T.white, border:`1px solid ${T.border}`, boxShadow:'0 24px 60px rgba(0,0,0,.12)' }}>
      <div className="flex items-center gap-2 mb-4">
        <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse block" />
        <span className="text-[10px] font-black uppercase tracking-widest" style={{ color:'#ef4444' }}>Live · Finals</span>
        <span className="ml-auto text-[10px]" style={{ color:T.inkFaint }}>ID 8A29F</span>
      </div>
      <p className="font-black text-sm mb-0.5" style={{ color:T.ink }}>BGMI Summer Showdown</p>
      <p className="text-xs mb-4" style={{ color:T.inkFaint }}>Erangel · Squad · Bo5</p>
      <div className="flex items-center justify-between text-center mb-4">
        <div><div className="w-9 h-9 rounded-xl flex items-center justify-center text-xs font-black mb-1" style={{ background:T.neon, color:T.ink }}>GXR</div><p className="text-[10px] font-bold" style={{ color:T.ink }}>GodsXReborn</p></div>
        <div className="text-xl font-black" style={{ color:T.ink }}><span style={{ color:T.neon }}>3</span> : 1</div>
        <div><div className="w-9 h-9 rounded-xl flex items-center justify-center text-xs font-black mb-1" style={{ background:'#e5e5e5', color:T.ink }}>SV</div><p className="text-[10px] font-bold" style={{ color:T.ink }}>StormVipers</p></div>
      </div>
      <div className="h-1 rounded-full overflow-hidden" style={{ background:'#e5e5e5' }}>
        <div className="h-full rounded-full" style={{ width:'72%', background:T.neon }} />
      </div>
      <p className="text-[10px] mt-2 text-right" style={{ color:T.inkFaint }}>⏱ 02:14 remaining</p>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
   MAIN PAGE
════════════════════════════════════════════════════════════════════════════ */
export function Arena3DPage() {
  const pageRef    = useRef<HTMLDivElement>(null);
  const navRef     = useRef<HTMLElement>(null);
  const heroRef    = useRef<HTMLElement>(null);
  const heroImgRef = useRef<HTMLDivElement>(null);
  const h1Ref      = useRef<HTMLHeadingElement>(null);
  const subRef     = useRef<HTMLParagraphElement>(null);
  const ctaRef     = useRef<HTMLDivElement>(null);
  const badgeRef   = useRef<HTMLDivElement>(null);
  const loaderRef  = useRef<HTMLDivElement>(null);
  const loadNumRef = useRef<HTMLSpanElement>(null);
  const marqueeRef = useRef<HTMLDivElement>(null);

  /* ── Loading screen ─────────────────────────────────────────────── */
  useEffect(() => {
    const loader = loaderRef.current;
    const num    = loadNumRef.current;
    if (!loader || !num) return;

    const obj = { v:0 };
    const tl = gsap.timeline({
      onComplete: () => {
        gsap.to(loader, { yPercent:-100, duration:.9, ease:'power3.inOut', delay:.2,
          onComplete:()=>{ if(loader) loader.style.display='none'; },
        });
        /* hero entrance after loader */
        gsap.fromTo(heroImgRef.current, { scale:1.15, filter:'blur(10px)' }, { scale:1, filter:'blur(0px)', duration:2, ease:'power2.out' });
        gsap.fromTo(badgeRef.current, { opacity:0,y:20 }, { opacity:1,y:0,duration:.7,delay:.1,ease:'power3.out' });
        const lines = h1Ref.current?.querySelectorAll('.line-inner');
        if (lines) gsap.fromTo(lines,{yPercent:110},{yPercent:0,duration:1,stagger:.12,ease:'power3.out',delay:.2});
        gsap.fromTo(subRef.current,  { opacity:0,y:24 }, { opacity:1,y:0,duration:.8,delay:.7,ease:'power3.out' });
        gsap.fromTo(ctaRef.current,  { opacity:0,y:16 }, { opacity:1,y:0,duration:.7,delay:.9,ease:'power3.out' });
      },
    });
    tl.to(obj, {
      v:100, duration:1.8, ease:'power2.inOut',
      onUpdate(){ if(num) num.textContent = Math.round(obj.v)+'%'; },
    });

    /* nav scroll behavior */
    ScrollTrigger.create({
      start:'top -60',
      onEnter:()=>gsap.to(navRef.current,{borderBottomColor:'rgba(12,12,12,.12)',duration:.3}),
      onLeaveBack:()=>gsap.to(navRef.current,{borderBottomColor:'transparent',duration:.3}),
    });

    return () => ScrollTrigger.getAll().forEach(t=>t.kill());
  }, []);

  /* ── Horizontal marquee (hero section word-ticker) ──────────────── */
  useEffect(() => {
    const el = marqueeRef.current; if (!el) return;
    gsap.fromTo(el, { x:'0%' }, { x:'-50%', duration:20, repeat:-1, ease:'none' });
  }, []);

  /* ── Hero parallax on scroll ────────────────────────────────────── */
  useEffect(() => {
    ScrollTrigger.create({
      trigger:heroRef.current, start:'top top', end:'bottom top', scrub:1.5,
      onUpdate:s=>gsap.set(heroImgRef.current,{y:s.progress*100}),
    });
  }, []);

  /* ── Hero mouse layer parallax ──────────────────────────────────── */
  const onHeroMove = useCallback((e:React.MouseEvent<HTMLElement>) => {
    const r = heroRef.current; if (!r) return;
    const { width,height } = r.getBoundingClientRect();
    const x=(e.clientX/width-.5)*18, y=(e.clientY/height-.5)*8;
    gsap.to('.h3d', { rotateY:x*.5, rotateX:-y*.5, duration:.5, ease:'power2.out', transformPerspective:1200 });
  }, []);

  return (
    <div ref={pageRef} style={{ background:T.bg, color:T.ink, fontFamily:"'Inter','Helvetica Neue',system-ui,sans-serif", overflowX:'hidden' }}>
      <Cursor />

      {/* ── LOADER ─────────────────────────────────────────────────── */}
      <div ref={loaderRef} className="fixed inset-0 z-[9000] flex flex-col items-center justify-center"
        style={{ background:T.bgDark }}>
        <span ref={loadNumRef} className="text-7xl font-black tabular-nums" style={{ color:T.white }}>0%</span>
        <div className="skeleton-shimmer mt-4 h-2 w-36 rounded-full" aria-hidden="true" />
        <div className="absolute bottom-10 left-0 right-0 h-px overflow-hidden">
          <div className="h-full" style={{ background:T.neon, width:'100%', transformOrigin:'left', animation:'loaderBar 1.8s ease-in-out forwards' }} />
        </div>
      </div>

      <style>{`
        @keyframes loaderBar{ from{transform:scaleX(0)} to{transform:scaleX(1)} }
        @keyframes pulse{ 0%,100%{opacity:1} 50%{opacity:.4} }
        * { box-sizing:border-box; }
        ::-webkit-scrollbar{ width:4px }
        ::-webkit-scrollbar-track{ background:${T.bg} }
        ::-webkit-scrollbar-thumb{ background:${T.ink}; border-radius:2px }
        html{ scroll-behavior:smooth }
        .no-underline{ text-decoration:none }
      `}</style>

      {/* ── NAV ────────────────────────────────────────────────────── */}
      <nav ref={navRef} className="fixed top-0 left-0 right-0 z-50 flex items-center justify-between px-6 md:px-12 h-16"
        style={{ background:T.bg, borderBottom:'1px solid transparent', backdropFilter:'blur(14px)' }}>
        <Link to="/" className="no-underline flex items-center gap-2">
          <span className="font-black text-lg tracking-tight" style={{ color:T.ink }}>ARENA</span>
          <span className="text-[10px] font-black px-2 py-0.5 rounded-md" style={{ background:T.neon, color:T.ink }}>3D</span>
        </Link>
        <div className="hidden md:flex items-center gap-8 text-sm font-semibold" style={{ color:T.inkMid }}>
          {[['#games','Games'],['#protocol','Protocol'],['#features','Features'],['#join','Join']].map(([h,l])=>(
            <a key={h} href={h} className="no-underline hover:opacity-70 transition-opacity">{l}</a>
          ))}
        </div>
        <PillBtn to="/auth/player/register" dark>Play Now</PillBtn>
      </nav>

      {/* ── HERO ───────────────────────────────────────────────────── */}
      <section ref={heroRef} id="hero" className="relative min-h-screen flex items-center overflow-hidden"
        style={{ paddingTop:64 }} onMouseMove={onHeroMove}>

        {/* bg image */}
        <div ref={heroImgRef} className="absolute inset-0 will-change-transform">
          <img src={IMG.hero} alt="" className="w-full h-full object-cover" />
          <div className="absolute inset-0" style={{
            background:'linear-gradient(to right,rgba(245,245,243,.97) 50%,rgba(245,245,243,.7) 80%,rgba(245,245,243,.3) 100%)',
          }} />
          {/* grain texture */}
          <div className="absolute inset-0 opacity-[.04]" style={{
            backgroundImage:`url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`,
            backgroundSize:'200px 200px',
          }} />
        </div>

        <div className="relative z-10 w-full max-w-7xl mx-auto px-6 md:px-12 py-20">
          <div className="h3d max-w-3xl" style={{ transformStyle:'preserve-3d' }}>
            {/* badge */}
            <div ref={badgeRef} className="inline-flex items-center gap-2 mb-8 px-4 py-2 rounded-full" style={{ opacity:0, background:'rgba(12,12,12,.07)', border:`1px solid ${T.border}` }}>
              <span className="w-1.5 h-1.5 rounded-full block" style={{ background:T.neon, animation:'pulse 1.5s ease infinite' }} />
              <span className="text-[11px] font-bold uppercase tracking-[.2em]" style={{ color:T.ink }}>India's #1 Esports Platform · Live 24/7</span>
            </div>

            {/* headline — each line wrapped for clip reveal */}
            <h1 ref={h1Ref} className="font-black leading-[.9] mb-8 overflow-hidden"
              style={{ fontSize:'clamp(4rem,10vw,9rem)', letterSpacing:'-.02em' }}>
              {['BATTLE.','CONQUER.','GET PAID.'].map((line,i)=>(
                <div key={i} className="overflow-hidden">
                  <div className="line-inner" style={{
                    transform:'translateY(110%)',
                    color: i===1 ? 'transparent' : T.ink,
                    WebkitTextStroke: i===1 ? `2px ${T.ink}` : 'none',
                    WebkitTextFillColor: i===2 ? T.neon : undefined,
                  }}>{line}</div>
                </div>
              ))}
            </h1>

            <p ref={subRef} className="text-lg md:text-xl leading-relaxed max-w-lg mb-10" style={{ opacity:0, color:T.inkMid }}>
              Compete in BGMI, Free Fire & Valorant every day. Verified lobbies, real-time anti-cheat, and UPI payouts that hit in minutes — not days.
            </p>

            <div ref={ctaRef} className="flex flex-wrap gap-4" style={{ opacity:0 }}>
              <PillBtn to="/tournaments" neon>Browse Tournaments</PillBtn>
              <PillBtn to="/auth/player/register">Join Free · 30 sec</PillBtn>
            </div>
          </div>

          {/* floating live widget */}
          <div className="absolute right-8 md:right-16 top-1/2 -translate-y-1/2 hidden lg:block">
            <LiveWidget />
          </div>
        </div>

        {/* bottom word ticker */}
        <div className="absolute bottom-0 left-0 right-0 overflow-hidden py-4 border-t" style={{ borderColor:T.border }}>
          <div ref={marqueeRef} className="flex gap-10 whitespace-nowrap" style={{ width:'max-content' }}>
            {[...MARQUEE_WORDS,...MARQUEE_WORDS,...MARQUEE_WORDS,...MARQUEE_WORDS].map((w,i)=>(
              <span key={i} className="text-xs font-black uppercase tracking-[.22em]"
                style={{ color:i%3===0?T.neon:(i%3===1?T.ink:T.inkFaint) }}>
                {w} <span style={{ color:T.border }}>·</span>
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* ── ABOUT STRIP ────────────────────────────────────────────── */}
      <section className="py-20 px-6 md:px-12">
        <div className="max-w-7xl mx-auto grid md:grid-cols-2 gap-12 items-end">
          <ClipReveal>
            <p className="text-3xl md:text-4xl font-black leading-tight" style={{ color:T.ink }}>
              We built the platform India's competitive gaming scene was waiting for.
            </p>
          </ClipReveal>
          <FadeUp delay={.2}>
            <p className="text-base leading-relaxed" style={{ color:T.inkMid }}>
              No delays. No gatekeeping. Just verified tournaments, live brackets, instant UPI settlements, and the infrastructure to host 18,000 matches every month across 5 major titles.
            </p>
            <div className="mt-8">
              <PillBtn to="/about">Our Story</PillBtn>
            </div>
          </FadeUp>
        </div>
      </section>

      <Divider />

      {/* ── STATS ──────────────────────────────────────────────────── */}
      <section id="stats" className="py-20 px-6 md:px-12">
        <div className="max-w-7xl mx-auto">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-px" style={{ background:T.border }}>
            {STATS.map((s,i)=>(
              <StatBlock key={s.label} stat={s} index={i} />
            ))}
          </div>
        </div>
      </section>

      <Divider />
      <Marquee />

      {/* ── GAMES ──────────────────────────────────────────────────── */}
      <section id="games" className="py-28 px-6 md:px-12" style={{ background: T.bgDark }}>
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-16">
            <div>
              <Label dark>3 Titles · 1 Platform</Label>
              <ClipReveal>
                <h2 className="text-4xl md:text-6xl font-black leading-none" style={{ color: T.white }}>
                  Pick Your<br />
                  <span style={{ WebkitTextStroke:`2px ${T.neon}`, color:'transparent' }}>Arena.</span>
                </h2>
              </ClipReveal>
            </div>
            <FadeUp delay={.2} className="md:max-w-xs">
              <p className="text-sm leading-relaxed" style={{ color: T.inkFaint }}>
                BGMI, Free Fire, and COD Mobile — each title has its own brackets, anti-cheat, and prize track.
              </p>
              <div className="mt-5"><PillBtn to="/tournaments" dark>All Tournaments</PillBtn></div>
            </FadeUp>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {GAMES.map((g,i)=><GameCard key={g.id} game={g} index={i} />)}
          </div>
        </div>
      </section>

      <Divider />

      {/* ── PROTOCOL (sticky cards) ────────────────────────────────── */}
      <section id="protocol" className="py-28 px-6 md:px-12" style={{ background:T.bgDark }}>
        <div className="max-w-7xl mx-auto">
          <div className="grid md:grid-cols-2 gap-16 items-start">
            {/* left — sticky */}
            <div className="md:sticky md:top-24">
              <Label dark>Match Protocol</Label>
              <ClipReveal>
                <h2 className="text-4xl md:text-6xl font-black leading-none mb-6" style={{ color:T.white }}>
                  Four Steps.<br />
                  <span style={{ color:T.neon }}>No Gates.</span>
                </h2>
              </ClipReveal>
              <FadeUp delay={.2}>
                <p className="text-base leading-relaxed mb-8" style={{ color:T.inkFaint }}>
                  From account creation to UPI settlement — the entire flow is automated, auditable, and faster than any competitor.
                </p>
                <PillBtn to="/tournaments" dark>Start Playing</PillBtn>
              </FadeUp>
              {/* stat callout */}
              <FadeUp delay={.35} className="mt-12 p-6 rounded-2xl" style={{ background:'rgba(255,255,255,.05)', border:'1px solid rgba(255,255,255,.09)' }}>
                <p className="text-4xl font-black mb-1" style={{ color:T.neon }}>8 min</p>
                <p className="text-sm" style={{ color:T.inkFaint }}>Average UPI settlement time from match close to bank credit.</p>
              </FadeUp>
            </div>
            {/* right — stacking cards */}
            <div className="space-y-4 pb-40">
              {BUILD_CARDS.map((c,i)=><BuildCard key={c.n} card={c} index={i} />)}
            </div>
          </div>
        </div>
      </section>

      {/* ── FEATURES ───────────────────────────────────────────────── */}
      <section id="features" className="py-28 px-6 md:px-12" style={{ background:T.bgDark }}>
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-14">
            <div>
              <Label dark>Platform Edge</Label>
              <ClipReveal>
                <h2 className="text-4xl md:text-5xl font-black" style={{ color:T.white }}>
                  Built for<br /><span style={{ color:T.neon }}>Winners.</span>
                </h2>
              </ClipReveal>
            </div>
          </div>
          <div style={{ borderTop:'1px solid rgba(255,255,255,.09)' }}>
            {FEATURES.map((f,i)=><FeatRow key={f.title} feat={f} index={i} dark />)}
          </div>
          <FadeUp delay={.2} className="mt-12">
            <PillBtn to="/auth/player/register" dark>Get Started Free</PillBtn>
          </FadeUp>
        </div>
      </section>

      <Marquee dark reverse />

      {/* ── STADIUM SPLIT ──────────────────────────────────────────── */}
      <StadiumSplit />

      {/* ── TESTIMONIALS ───────────────────────────────────────────── */}
      <section className="py-28 px-6 md:px-12">
        <div className="max-w-7xl mx-auto">
          <div className="mb-16 text-center">
            <Label>Player Stories</Label>
            <ClipReveal className="inline-block">
              <h2 className="text-4xl md:text-6xl font-black" style={{ color:T.ink }}>
                Winners Speak.
              </h2>
            </ClipReveal>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {TESTIMONIALS.map((t,i)=><TestiCard key={t.name} t={t} index={i} />)}
          </div>
        </div>
      </section>

      <Divider />

      {/* ── FINAL CTA ──────────────────────────────────────────────── */}
      <FinalCTA />

      {/* ── FOOTER ─────────────────────────────────────────────────── */}
      <footer className="py-12 px-6 md:px-12" style={{ borderTop:`1px solid ${T.border}` }}>
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-2">
            <span className="font-black text-base" style={{ color:T.ink }}>ARENA</span>
            <span className="text-[10px] font-black px-2 py-0.5 rounded-md" style={{ background:T.neon, color:T.ink }}>3D</span>
            <span className="text-xs ml-3" style={{ color:T.inkFaint }}>© 2026 ArenaDinner</span>
          </div>
          <div className="flex items-center gap-6 text-xs font-semibold" style={{ color:T.inkMid }}>
            {['/', '/tournaments', '/leaderboard', '/auth/player/register'].map((path,i)=>(
              <Link key={path} to={path} className="no-underline hover:opacity-60 transition-opacity">
                {['Home','Tournaments','Leaderboard','Sign Up'][i]}
              </Link>
            ))}
          </div>
        </div>
      </footer>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
   STAT BLOCK
════════════════════════════════════════════════════════════════════════════ */
function StatBlock({ stat, index }: { stat:typeof STATS[0]; index:number }) {
  const r = useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const el=r.current; if(!el) return;
    gsap.set(el,{opacity:0,y:30});
    const t=ScrollTrigger.create({
      trigger:el,start:'top 85%',
      onEnter:()=>gsap.to(el,{opacity:1,y:0,duration:.7,delay:index*.1,ease:'power3.out'}),
    });
    return()=>t.kill();
  },[index]);
  return (
    <div ref={r} className="p-8 text-center" style={{ background:T.bg, opacity:0 }}>
      <p className="text-4xl md:text-5xl font-black mb-2" style={{ color:T.ink }}>{stat.num}</p>
      <p className="text-xs uppercase tracking-widest" style={{ color:T.inkFaint }}>{stat.label}</p>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
   STADIUM SPLIT
════════════════════════════════════════════════════════════════════════════ */
function StadiumSplit() {
  const r    = useRef<HTMLDivElement>(null);
  const imgR = useRef<HTMLDivElement>(null);
  useEffect(()=>{
    ScrollTrigger.create({
      trigger:r.current,start:'top bottom',end:'bottom top',scrub:1.5,
      onUpdate:s=>gsap.set(imgR.current,{y:(s.progress-.5)*70}),
    });
  },[]);
  return (
    <div ref={r} className="grid md:grid-cols-2 min-h-[540px]">
      {/* image half */}
      <div className="relative overflow-hidden" style={{ minHeight:320 }}>
        <div ref={imgR} className="absolute inset-[-10%] will-change-transform">
          <img src={IMG.stadium} alt="" className="w-full h-full object-cover" loading="lazy" />
        </div>
        <div className="absolute inset-0" style={{ background:'rgba(245,245,243,.08)' }} />
      </div>
      {/* text half */}
      <div className="flex flex-col justify-center p-10 md:p-16" style={{ background:T.bg }}>
        <Label>The Arena</Label>
        <ClipReveal>
          <h2 className="text-4xl md:text-5xl font-black leading-tight mb-6" style={{ color:T.ink }}>
            18,000+ Matches.<br />Every Month.
          </h2>
        </ClipReveal>
        <FadeUp delay={.2}>
          <p className="text-base leading-relaxed mb-8" style={{ color:T.inkMid }}>
            Tournaments fire every two hours around the clock. From ₹50 solo grinds to ₹5L grand finals — find your level, claim your bracket.
          </p>
          <PillBtn to="/tournaments" neon>Browse All Tournaments</PillBtn>
        </FadeUp>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
   TESTIMONIAL CARD
════════════════════════════════════════════════════════════════════════════ */
function TestiCard({ t, index }: { t:typeof TESTIMONIALS[0]; index:number }) {
  const r = useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const el=r.current; if(!el) return;
    gsap.set(el,{opacity:0,y:50,scale:.96});
    const trigger=ScrollTrigger.create({
      trigger:el,start:'top 88%',
      onEnter:()=>gsap.to(el,{opacity:1,y:0,scale:1,duration:.75,delay:index*.1,ease:'power3.out'}),
    });
    return()=>trigger.kill();
  },[index]);
  return (
    <div ref={r} className="rounded-2xl p-8 flex flex-col"
      style={{ opacity:0, background:T.white, border:`1px solid ${T.border}`, minHeight:280 }}>
      <div className="flex items-center gap-3 mb-6">
        <img src={t.img} alt={t.name} className="w-11 h-11 rounded-full object-cover" loading="lazy" />
        <div>
          <p className="font-black text-sm" style={{ color:T.ink }}>{t.name}</p>
          <p className="text-xs" style={{ color:T.inkFaint }}>{t.role}</p>
        </div>
        <span className="ml-auto text-2xl font-black" style={{ color:T.neon }}>"</span>
      </div>
      <p className="text-sm leading-relaxed flex-1" style={{ color:T.inkMid }}>"{t.quote}"</p>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
   FINAL CTA
════════════════════════════════════════════════════════════════════════════ */
function FinalCTA() {
  const r   = useRef<HTMLElement>(null);
  const bgR = useRef<HTMLDivElement>(null);

  useEffect(()=>{
    const el=r.current; if(!el) return;
    ScrollTrigger.create({
      trigger:el,start:'top 75%',
      onEnter:()=>gsap.fromTo(el.querySelectorAll('.ci'),{opacity:0,y:50},{opacity:1,y:0,duration:.8,stagger:.14,ease:'power3.out'}),
    });
    const onMove=(e:MouseEvent)=>{
      const rect=el.getBoundingClientRect();
      const x=((e.clientX-rect.left)/rect.width)*100, y=((e.clientY-rect.top)/rect.height)*100;
      gsap.to(bgR.current,{
        background:`radial-gradient(circle at ${x}% ${y}%, rgba(200,240,58,.18), transparent 65%)`,
        duration:.35,
      });
    };
    el.addEventListener('mousemove',onMove);
    return()=>el.removeEventListener('mousemove',onMove);
  },[]);

  return (
    <section ref={r} id="join" className="relative py-44 px-6 text-center overflow-hidden" style={{ background:T.bgDark }}>
      <div ref={bgR} className="absolute inset-0 pointer-events-none" />
      {/* grid */}
      <div className="absolute inset-0 pointer-events-none" style={{
        backgroundImage:`linear-gradient(rgba(255,255,255,.025) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.025) 1px,transparent 1px)`,
        backgroundSize:'70px 70px',
      }} />
      <div className="absolute top-0 left-0 right-0 h-px" style={{ background:`linear-gradient(90deg,transparent,${T.neon}80,transparent)` }} />
      <div className="relative max-w-4xl mx-auto">
        <div className="ci inline-flex items-center gap-2 px-4 py-2 rounded-full mb-8" style={{ opacity:0, background:'rgba(200,240,58,.1)', border:`1px solid rgba(200,240,58,.3)` }}>
          <span className="w-1.5 h-1.5 rounded-full block" style={{ background:T.neon, animation:'pulse 1.5s ease infinite' }} />
          <span className="text-[11px] font-bold uppercase tracking-[.22em]" style={{ color:T.neon }}>The Arena is Open</span>
        </div>
        <h2 className="ci font-black leading-none mb-8" style={{ opacity:0, fontSize:'clamp(3rem,9vw,8rem)' }}>
          <span className="block" style={{ color:T.white }}>Stop Scrolling.</span>
          <span className="block" style={{ color:T.neon }}>Start Winning.</span>
        </h2>
        <p className="ci text-base md:text-xl leading-relaxed max-w-lg mx-auto mb-12" style={{ opacity:0, color:T.inkFaint }}>
          Your first tournament is live right now. Sign up free in 30 seconds, claim your lobby code, and let your aim do the talking.
        </p>
        <div className="ci flex flex-col sm:flex-row items-center justify-center gap-5" style={{ opacity:0 }}>
          <PillBtn to="/auth/player/register" neon>Join Uprising-X Now</PillBtn>
          <PillBtn to="/tournaments" dark>Browse Tournaments</PillBtn>
        </div>
      </div>
    </section>
  );
}

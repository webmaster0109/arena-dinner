import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, Clock3, ExternalLink, Newspaper } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { PageShell } from '../components/layout/PageShell';
import { SkeletonNewsCard } from '../components/ui/Skeleton';
import { newsApi, type NewsPost } from '../lib/api';
import { queryKeys } from '../lib/queryKeys';
import { useSiteSettings } from '../context/SiteSettingsContext';
import { SeoMeta } from '../components/seo/SeoMeta';

const CATEGORY_LABELS: Record<NewsPost['category'], string> = {
  bgmi: 'BGMI',
  free_fire: 'Free Fire',
  cod_mobile: 'COD Mobile',
  general: 'General',
};

function formatDate(value: string | null) {
  if (!value) return 'Draft';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 'Draft';
  return parsed.toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function ArticleMeta({ post, compact = false }: { post: NewsPost; compact?: boolean }) {
  return (
    <div className={`flex flex-wrap items-center gap-3 text-xs ${compact ? 'text-slate-500' : 'text-slate-400'}`}>
      <span className="inline-flex items-center gap-1.5">
        <CalendarDays size={14} />
        {formatDate(post.published_at)}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <Clock3 size={14} />
        {post.read_time_minutes || 3} min read
      </span>
      {post.source_name ? <span>{post.source_name}</span> : null}
      <span>{post.content_type_label}</span>
    </div>
  );
}

function NewsCard({ post, featured = false }: { post: NewsPost; featured?: boolean }) {
  return (
    <article className={`arena-card overflow-hidden group hover:border-gold-500/50 transition-colors ${featured ? 'grid lg:grid-cols-[1.15fr_0.85fr]' : ''}`}>
      <Link to={`/news/${post.slug}`} className={`block overflow-hidden bg-arena-surface ${featured ? 'min-h-[18rem] lg:min-h-full' : 'h-52'}`}>
        {post.cover_image_url ? (
          <img
            src={post.cover_image_url}
            alt={post.title}
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
            loading={featured ? 'eager' : 'lazy'}
            decoding="async"
          />
        ) : (
          <div className="h-full w-full bg-[linear-gradient(135deg,rgba(245,158,11,0.22),rgba(14,165,233,0.14),rgba(15,23,42,0.8))]" />
        )}
      </Link>
      <div className={`${featured ? 'p-6 md:p-8' : 'p-5'} flex min-h-full flex-col`}>
        <div className="flex items-center justify-between gap-3">
          <span className="rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1 text-2xs font-bold uppercase tracking-[0.18em] text-cyan-200">
            {post.category_label || CATEGORY_LABELS[post.category] || 'General'}
          </span>
          <span className="rounded-full border border-gold-400/25 bg-gold-400/10 px-3 py-1 text-2xs font-bold uppercase tracking-[0.18em] text-gold-200">
            {post.content_type_label}
          </span>
          {post.source_url ? (
            <a
              href={post.source_url}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open source: ${post.source_name ?? post.title}`}
              className="rounded-lg border border-arena-border p-2 text-slate-400 hover:border-gold-500/50 hover:text-gold-300"
            >
              <ExternalLink size={15} />
            </a>
          ) : null}
        </div>
        <div className={`${featured ? 'mt-5 space-y-4' : 'mt-4 space-y-3'} flex-1`}>
          <ArticleMeta post={post} compact={!featured} />
          <Link to={`/news/${post.slug}`}>
            <h2 className={`${featured ? 'font-display text-3xl md:text-4xl' : 'font-display text-2xl'} leading-tight text-white group-hover:text-gold-200 transition-colors`}>
              {post.title}
            </h2>
          </Link>
          <p className={`text-sm leading-6 text-slate-400 ${featured ? 'md:text-base md:leading-7' : 'line-clamp-3'}`}>
            {post.excerpt}
          </p>
        </div>
        <Link
          to={`/news/${post.slug}`}
          className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-gold-400 group-hover:text-gold-300"
        >
          Read article
          <ArrowRight size={14} />
        </Link>
      </div>
    </article>
  );
}

export function NewsPage() {
  const { settings } = useSiteSettings();
  const websiteName = settings.website_name || 'ArenaDinner';

  const { data: posts = [], isLoading: loading } = useQuery<NewsPost[]>({
    queryKey: queryKeys.news(),
    queryFn: () => newsApi.list({ limit: 100 }),
    staleTime: 60_000,
  });

  const featuredPost = posts[0] ?? null;
  const secondaryPosts = featuredPost ? posts.slice(1) : posts;

  return (
    <PageShell variant="public">
      <SeoMeta
        title="Esports News"
        description={`Read ${websiteName} esports news, game guides, tournament recaps, winner interviews, and competitive updates.`}
        canonicalUrl={`${window.location.origin}/news`}
      />
      <div className="min-h-screen bg-arena-bg bg-[radial-gradient(circle_at_12%_18%,rgba(245,158,11,0.12),transparent_42%),radial-gradient(circle_at_88%_4%,rgba(14,165,233,0.12),transparent_36%)]">
        <div className="max-w-7xl mx-auto px-6 py-12 md:py-16 space-y-10">
          <header className="max-w-3xl space-y-4">
            <div className="space-y-4">
              <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-cyan-300">
                <Newspaper size={14} />
                {websiteName} Wire
              </p>
              <h1 className="font-display text-4xl md:text-6xl font-bold text-white leading-none">
                Latest News
              </h1>
              <p className="text-slate-400 max-w-3xl md:text-lg">
                Latest published mobile esports news, game guides, tournament recaps, winner interviews, and competitive updates.
              </p>
            </div>
          </header>

          {loading ? (
            <section className="space-y-6">
              <SkeletonNewsCard featured />
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                {Array.from({ length: 3 }).map((_, i) => <SkeletonNewsCard key={i} />)}
              </div>
            </section>
          ) : posts.length === 0 ? (
            <div className="arena-card p-8 text-center text-sm text-slate-400">No published news posts found.</div>
          ) : (
            <section className="space-y-6">
              {featuredPost ? <NewsCard post={featuredPost} featured /> : null}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                {secondaryPosts.map((post) => (
                  <NewsCard key={post.id} post={post} />
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </PageShell>
  );
}

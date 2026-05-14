import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, Clock3, ExternalLink } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import { Skeleton, SkeletonText } from '../components/ui/Skeleton';
import { SeoMeta } from '../components/seo/SeoMeta';
import { newsApi, type NewsPost } from '../lib/api';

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
    month: 'long',
    year: 'numeric',
  });
}

function NewsDetailSkeleton() {
  return (
    <PageShell variant="public">
      <article className="min-h-screen bg-arena-bg bg-[radial-gradient(circle_at_12%_15%,rgba(245,158,11,0.12),transparent_40%),radial-gradient(circle_at_86%_2%,rgba(14,165,233,0.1),transparent_35%)]">
        <div className="max-w-4xl mx-auto px-6 py-12 space-y-8" aria-busy="true" aria-label="Loading news article">
          <Skeleton height={18} width={120} />

          <header className="space-y-5">
            <div className="flex flex-wrap items-center gap-3">
              <Skeleton height={24} width={96} rounded="full" />
              <Skeleton height={16} width={132} />
              <Skeleton height={16} width={92} />
            </div>
            <div className="space-y-3">
              <Skeleton height={54} width="92%" />
              <Skeleton height={54} width="76%" />
            </div>
            <SkeletonText lines={2} className="max-w-3xl" />
            <div className="flex flex-wrap items-center gap-3">
              <Skeleton height={12} width={96} />
              <Skeleton height={12} width={132} />
              <Skeleton height={12} width={118} />
            </div>
          </header>

          <Skeleton height="28rem" className="w-full border border-arena-border" rounded="lg" />

          <section className="arena-card p-8 md:p-10">
            <div className="space-y-6">
              <SkeletonText lines={4} />
              <SkeletonText lines={5} />
              <SkeletonText lines={3} />
            </div>
          </section>
        </div>
      </article>
    </PageShell>
  );
}

export function NewsDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [post, setPost] = useState<NewsPost | null>(null);

  useEffect(() => {
    if (!slug) return;
    let active = true;

    const load = async () => {
      setLoading(true);
      try {
        const result = await newsApi.detail(slug);
        if (!active) return;
        setPost(result);
      } catch {
        if (!active) return;
        setPost(null);
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, [slug]);

  if (loading) {
    return <NewsDetailSkeleton />;
  }

  if (!post) {
    return (
      <PageShell variant="public">
        <div className="max-w-3xl mx-auto px-6 py-20 space-y-4">
          <p className="text-slate-400">Story not found.</p>
          <button
            type="button"
            onClick={() => navigate('/news')}
            className="text-gold-400 hover:text-gold-300 font-semibold"
          >
            Back to news
          </button>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell variant="public">
      <SeoMeta
        title={post.seo?.title || post.title}
        description={post.seo?.description || post.excerpt}
        canonicalUrl={post.seo?.canonical_url}
        imageUrl={post.seo?.image_url || post.share_image_url || post.cover_image_url}
        type="article"
        publishedAt={post.published_at}
        updatedAt={post.updated_at}
        tags={post.tags}
        jsonLd={{
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: post.seo?.title || post.title,
          description: post.seo?.description || post.excerpt,
          image: post.seo?.image_url || post.share_image_url || post.cover_image_url || undefined,
          datePublished: post.published_at || undefined,
          dateModified: post.updated_at,
          author: post.author_username ? { '@type': 'Person', name: post.author_username } : undefined,
          articleSection: post.content_type_label,
          keywords: post.tags.join(', '),
          mainEntityOfPage: post.seo?.canonical_url || `${window.location.origin}/news/${post.slug}`,
        }}
      />
      <article className="min-h-screen bg-arena-bg bg-[radial-gradient(circle_at_12%_15%,rgba(245,158,11,0.12),transparent_40%),radial-gradient(circle_at_86%_2%,rgba(14,165,233,0.1),transparent_35%)]">
        <div className="max-w-4xl mx-auto px-6 py-12 space-y-8">
          <Link to="/news" className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white">
            <ArrowLeft size={14} />
            Back to news
          </Link>

          <header className="space-y-4">
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
              <span className="rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1 text-2xs font-bold uppercase tracking-[0.18em] text-cyan-200">
                {post.category_label || CATEGORY_LABELS[post.category] || 'General'}
              </span>
              <span className="rounded-full border border-gold-400/25 bg-gold-400/10 px-3 py-1 text-2xs font-bold uppercase tracking-[0.18em] text-gold-200">
                {post.content_type_label}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays size={14} />
                {formatDate(post.published_at)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock3 size={14} />
                {post.read_time_minutes || 3} min read
              </span>
            </div>
            <h1 className="font-display text-5xl font-bold text-white leading-tight">{post.title}</h1>
            <p className="text-lg text-slate-400 max-w-3xl">{post.excerpt}</p>
            <div className="flex flex-wrap items-center gap-3 text-xs uppercase tracking-[0.2em] text-slate-500">
              {post.author_username ? <span>By {post.author_username}</span> : null}
              {post.source_name ? <span>Source: {post.source_name}</span> : null}
              {post.source_url ? (
                <a
                  href={post.source_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-gold-400 hover:text-gold-300"
                >
                  Original report
                  <ExternalLink size={13} />
                </a>
              ) : null}
            </div>
            {post.tags.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {post.tags.map((tag) => (
                  <Link
                    key={tag}
                    to={`/news?tag=${encodeURIComponent(tag)}`}
                    className="rounded-full border border-arena-border bg-arena-surface/70 px-3 py-1 text-xs text-slate-300 hover:border-cyan-400/50 hover:text-white"
                  >
                    #{tag}
                  </Link>
                ))}
              </div>
            ) : null}
          </header>

          {post.cover_image_url ? (
            <img
              src={post.cover_image_url}
              alt={post.title}
              className="w-full max-h-[28rem] object-cover rounded-2xl border border-arena-border"
              loading="lazy"
              decoding="async"
            />
          ) : null}

          <section className="arena-card p-8 md:p-10">
            <div className="max-w-none">
              {post.content.split('\n').map((paragraph, index) => (
                <p key={`${post.id}-paragraph-${index}`} className="text-slate-300 leading-8 mb-5 last:mb-0">
                  {paragraph.trim() || '\u00A0'}
                </p>
              ))}
            </div>
          </section>
        </div>
      </article>
    </PageShell>
  );
}

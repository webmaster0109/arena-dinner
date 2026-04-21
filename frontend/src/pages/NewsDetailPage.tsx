import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import { newsApi, type NewsPost } from '../lib/api';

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
    return (
      <PageShell variant="public">
        <div className="max-w-3xl mx-auto px-6 py-20 text-slate-400">Loading story...</div>
      </PageShell>
    );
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
      <article className="min-h-screen bg-arena-bg bg-[radial-gradient(circle_at_12%_15%,rgba(245,158,11,0.12),transparent_40%),radial-gradient(circle_at_86%_2%,rgba(14,165,233,0.1),transparent_35%)]">
        <div className="max-w-4xl mx-auto px-6 py-12 space-y-8">
          <Link to="/news" className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white">
            <ArrowLeft size={14} />
            Back to news
          </Link>

          <header className="space-y-4">
            <p className="text-2xs uppercase tracking-[0.2em] text-cyan-300">{formatDate(post.published_at)}</p>
            <h1 className="font-display text-5xl font-bold text-white leading-tight">{post.title}</h1>
            <p className="text-lg text-slate-400 max-w-3xl">{post.excerpt}</p>
            {post.author_username ? (
              <p className="text-xs uppercase tracking-[0.2em] text-slate-500">By {post.author_username}</p>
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

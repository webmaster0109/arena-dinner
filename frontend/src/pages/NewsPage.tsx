import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Newspaper, Search } from 'lucide-react';
import { PageShell } from '../components/layout/PageShell';
import { Input } from '../components/ui/Input';
import { Button } from '../components/ui/Button';
import { newsApi, type NewsPost } from '../lib/api';
import { useSiteSettings } from '../context/SiteSettingsContext';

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

export function NewsPage() {
  const { settings } = useSiteSettings();
  const websiteName = settings.website_name || 'ArenaDinner';
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('q') ?? '');
  const [loading, setLoading] = useState(true);
  const [posts, setPosts] = useState<NewsPost[]>([]);

  const activeQuery = useMemo(() => searchParams.get('q') ?? '', [searchParams]);

  useEffect(() => {
    let active = true;

    const load = async () => {
      setLoading(true);
      try {
        const result = await newsApi.list({ q: activeQuery || undefined, limit: 100 });
        if (!active) return;
        setPosts(result);
      } catch {
        if (!active) return;
        setPosts([]);
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, [activeQuery]);

  const handleSearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = search.trim();
    if (!next) {
      setSearchParams({});
      return;
    }
    setSearchParams({ q: next });
  };

  return (
    <PageShell variant="public">
      <div className="min-h-screen bg-arena-bg bg-[radial-gradient(circle_at_12%_18%,rgba(245,158,11,0.12),transparent_42%),radial-gradient(circle_at_88%_4%,rgba(14,165,233,0.12),transparent_36%)]">
        <div className="max-w-6xl mx-auto px-6 py-16 space-y-8">
          <div className="space-y-3">
            <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-cyan-300">
              <Newspaper size={14} />
              {websiteName} Updates
            </p>
            <h1 className="font-display text-5xl font-bold text-white leading-none">Latest News</h1>
            <p className="text-slate-400 max-w-2xl">
              Tournament announcements, platform updates, esports stories, and community highlights.
            </p>
          </div>

          <form onSubmit={handleSearch} className="max-w-xl">
            <div className="flex gap-2">
              <Input
                icon={<Search size={16} />}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search news..."
              />
              <Button type="submit" variant="secondary">Search</Button>
            </div>
          </form>

          {loading ? (
            <div className="arena-card p-8 text-center text-sm text-slate-400">Loading news...</div>
          ) : posts.length === 0 ? (
            <div className="arena-card p-8 text-center text-sm text-slate-400">No news posts found.</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
              {posts.map((post) => (
                <article key={post.id} className="arena-card overflow-hidden group hover:border-gold-500/40 transition-colors">
                  {post.cover_image_url ? (
                    <img
                      src={post.cover_image_url}
                      alt={post.title}
                      className="w-full h-48 object-cover"
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    <div className="h-48 bg-gradient-to-br from-arena-hover via-arena-card to-arena-surface" />
                  )}
                  <div className="p-5 space-y-3">
                    <p className="text-2xs uppercase tracking-[0.2em] text-slate-500">{formatDate(post.published_at)}</p>
                    <h2 className="font-display text-2xl text-white leading-tight">{post.title}</h2>
                    <p className="text-sm text-slate-400 line-clamp-3">{post.excerpt}</p>
                    <Link
                      to={`/news/${post.slug}`}
                      className="inline-flex items-center gap-1.5 text-sm font-semibold text-gold-400 group-hover:text-gold-300"
                    >
                      Read story
                      <ArrowRight size={14} />
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </PageShell>
  );
}

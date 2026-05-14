import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, Edit3, Newspaper, Plus, Save, Trash2 } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Input, Textarea } from '../../components/ui/Input';
import { ImageUploadField } from '../../components/ui/ImageUploadField';
import { Skeleton, SkeletonText } from '../../components/ui/Skeleton';
import { useNotification } from '../../context/NotificationContext';
import { newsApi, type NewsPost } from '../../lib/api';

interface FormState {
  title: string;
  excerpt: string;
  content: string;
  cover_image_url: string;
  category: NewsPost['category'];
  content_type: NewsPost['content_type'];
  tags: string;
  source_name: string;
  source_url: string;
  read_time_minutes: string;
  seo_title: string;
  seo_description: string;
  canonical_url: string;
  share_image_url: string;
  is_published: boolean;
  published_at: string;
}

const CATEGORY_OPTIONS: Array<{ value: NewsPost['category']; label: string }> = [
  { value: 'bgmi', label: 'BGMI' },
  { value: 'free_fire', label: 'Free Fire' },
  { value: 'cod_mobile', label: 'COD Mobile' },
  { value: 'general', label: 'General' },
];

const CONTENT_TYPE_OPTIONS: Array<{ value: NewsPost['content_type']; label: string }> = [
  { value: 'news', label: 'News' },
  { value: 'game_guide', label: 'Game Guide' },
  { value: 'tournament_recap', label: 'Tournament Recap' },
  { value: 'winner_interview', label: 'Winner Interview' },
];

const EMPTY_FORM: FormState = {
  title: '',
  excerpt: '',
  content: '',
  cover_image_url: '',
  category: 'bgmi',
  content_type: 'news',
  tags: '',
  source_name: '',
  source_url: '',
  read_time_minutes: '3',
  seo_title: '',
  seo_description: '',
  canonical_url: '',
  share_image_url: '',
  is_published: true,
  published_at: '',
};

function toLocalDatetime(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

export function AdminNewsPage() {
  const { notify } = useNotification();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [posts, setPosts] = useState<NewsPost[]>([]);
  const [editing, setEditing] = useState<NewsPost | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);

  const loadPosts = useCallback(async () => {
    setLoading(true);
    try {
      const list = await newsApi.adminList();
      setPosts(list);
    } catch (error) {
      notify('warning', 'Could not load news', error instanceof Error ? error.message : 'Request failed');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadPosts();
  }, [loadPosts]);

  const canSave = useMemo(() => {
    return form.title.trim().length > 0 && form.excerpt.trim().length > 0 && form.content.trim().length > 0;
  }, [form]);

  const resetForm = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
  };

  const hydrateForm = (post: NewsPost) => {
    setEditing(post);
    setForm({
      title: post.title,
      excerpt: post.excerpt,
      content: post.content,
      cover_image_url: post.cover_image_url ?? '',
      category: post.category,
      content_type: post.content_type,
      tags: post.tags.join(', '),
      source_name: post.source_name ?? '',
      source_url: post.source_url ?? '',
      read_time_minutes: String(post.read_time_minutes || 3),
      seo_title: post.seo_title ?? '',
      seo_description: post.seo_description ?? '',
      canonical_url: post.canonical_url ?? '',
      share_image_url: post.share_image_url ?? '',
      is_published: post.is_published,
      published_at: toLocalDatetime(post.published_at),
    });
  };

  const updateField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        excerpt: form.excerpt.trim(),
        content: form.content.trim(),
        cover_image_url: form.cover_image_url.trim() || null,
        category: form.category,
        content_type: form.content_type,
        tags: form.tags
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
        source_name: form.source_name.trim() || null,
        source_url: form.source_url.trim() || null,
        read_time_minutes: Math.max(1, Number.parseInt(form.read_time_minutes || '3', 10) || 3),
        seo_title: form.seo_title.trim() || null,
        seo_description: form.seo_description.trim() || null,
        canonical_url: form.canonical_url.trim() || null,
        share_image_url: form.share_image_url.trim() || null,
        is_published: form.is_published,
        published_at: form.published_at || null,
      };

      if (editing) {
        const updated = await newsApi.adminUpdate(editing.id, payload);
        setPosts((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
        hydrateForm(updated);
        notify('success', 'News updated', 'Post updated successfully.');
      } else {
        const created = await newsApi.adminCreate(payload);
        setPosts((prev) => [created, ...prev]);
        hydrateForm(created);
        notify('success', 'News published', 'Post created successfully.');
      }
    } catch (error) {
      notify('warning', 'Save failed', error instanceof Error ? error.message : 'Request failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (post: NewsPost) => {
    setDeletingId(post.id);
    try {
      await newsApi.adminDelete(post.id);
      setPosts((prev) => prev.filter((item) => item.id !== post.id));
      if (editing?.id === post.id) resetForm();
      notify('success', 'Deleted', 'News post deleted.');
    } catch (error) {
      notify('warning', 'Delete failed', error instanceof Error ? error.message : 'Request failed');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">News & Blogs</h1>
          <p className="text-slate-400 text-sm mt-1">Create and manage editorial updates visible on landing and public news pages.</p>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
          <Card className="xl:col-span-3">
            <CardHeader className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Newspaper size={18} className="text-cyan-400" />
                <h2 className="font-display text-lg font-bold text-white">
                  {editing ? 'Edit Post' : 'Create Post'}
                </h2>
              </div>
              {editing ? (
                <Button size="sm" variant="ghost" onClick={resetForm}>New Draft</Button>
              ) : null}
            </CardHeader>
            <CardBody className="space-y-4">
              <Input
                label="Title"
                value={form.title}
                onChange={(event) => updateField('title', event.target.value)}
                placeholder="BGMI Championship Week 3 Recap"
              />
              <Textarea
                label="Excerpt"
                rows={3}
                value={form.excerpt}
                onChange={(event) => updateField('excerpt', event.target.value)}
                placeholder="Short summary shown in cards and carousel."
              />
              <Textarea
                label="Content"
                rows={12}
                value={form.content}
                onChange={(event) => updateField('content', event.target.value)}
                placeholder="Write full article content here..."
              />
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <label className="space-y-1.5">
                  <span className="text-xs font-semibold text-slate-400">Category</span>
                  <select
                    value={form.category}
                    onChange={(event) => updateField('category', event.target.value as NewsPost['category'])}
                    className="w-full h-11 rounded-xl border border-arena-border bg-arena-surface px-3 text-sm text-white outline-none focus:border-gold-500"
                  >
                    {CATEGORY_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1.5">
                  <span className="text-xs font-semibold text-slate-400">Content Type</span>
                  <select
                    value={form.content_type}
                    onChange={(event) => updateField('content_type', event.target.value as NewsPost['content_type'])}
                    className="w-full h-11 rounded-xl border border-arena-border bg-arena-surface px-3 text-sm text-white outline-none focus:border-gold-500"
                  >
                    {CONTENT_TYPE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <Input
                  label="Source Name"
                  value={form.source_name}
                  onChange={(event) => updateField('source_name', event.target.value)}
                  placeholder="Sportsdunia"
                />
                <Input
                  label="Read Time"
                  type="number"
                  min="1"
                  value={form.read_time_minutes}
                  onChange={(event) => updateField('read_time_minutes', event.target.value)}
                  placeholder="3"
                />
              </div>
              <Input
                label="Tags"
                value={form.tags}
                onChange={(event) => updateField('tags', event.target.value)}
                placeholder="bgmi strategy, finals recap, winner interview"
                hint="Comma-separated. Used for content discovery and article metadata."
              />
              <Input
                label="Source URL"
                value={form.source_url}
                onChange={(event) => updateField('source_url', event.target.value)}
                placeholder="https://example.com/story"
              />
              <ImageUploadField
                label="Cover Image"
                value={form.cover_image_url}
                onChange={(url) => updateField('cover_image_url', url)}
                folder="news/covers"
                previewClassName="w-full h-44 object-cover rounded-xl border border-arena-border bg-arena-surface"
              />
              <div className="arena-card p-4 space-y-4">
                <div>
                  <p className="text-sm font-semibold text-white">SEO & Share Card</p>
                  <p className="text-xs text-slate-500 mt-1">Optional fields. Blank values fall back to title, excerpt, cover image, and /news/slug.</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Input
                    label="SEO Title"
                    value={form.seo_title}
                    maxLength={70}
                    onChange={(event) => updateField('seo_title', event.target.value)}
                    placeholder="Short search title"
                  />
                  <Input
                    label="Canonical URL"
                    value={form.canonical_url}
                    onChange={(event) => updateField('canonical_url', event.target.value)}
                    placeholder="https://yourdomain.com/news/story-slug"
                  />
                </div>
                <Textarea
                  label="SEO Description"
                  rows={3}
                  maxLength={180}
                  value={form.seo_description}
                  onChange={(event) => updateField('seo_description', event.target.value)}
                  placeholder="Search and social preview summary."
                />
                <Input
                  label="Share Image URL"
                  value={form.share_image_url}
                  onChange={(event) => updateField('share_image_url', event.target.value)}
                  placeholder="https://cdn.example.com/share-card.jpg"
                  hint="Used for OpenGraph and Twitter cards. Leave blank to use cover image."
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="arena-card p-3 flex items-center gap-2 text-sm text-slate-300">
                  <input
                    type="checkbox"
                    checked={form.is_published}
                    onChange={(event) => updateField('is_published', event.target.checked)}
                    className="rounded border-arena-border bg-arena-surface"
                  />
                  Publish Now
                </label>
                <Input
                  label="Published At"
                  type="datetime-local"
                  value={form.published_at}
                  onChange={(event) => updateField('published_at', event.target.value)}
                  hint="Optional. Leave empty to use current time when publishing."
                />
              </div>
              <div className="flex justify-end">
                <Button icon={editing ? <Save size={16} /> : <Plus size={16} />} onClick={handleSave} disabled={!canSave} loading={saving}>
                  {editing ? 'Update Post' : 'Create Post'}
                </Button>
              </div>
            </CardBody>
          </Card>

          <Card className="xl:col-span-2">
            <CardHeader className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-white">All Posts</h2>
              <span className="text-xs text-slate-500">{posts.length} total</span>
            </CardHeader>
            <CardBody className="p-0">
              {loading ? (
                <div className="max-h-[46rem] overflow-y-auto divide-y divide-arena-border/70" aria-busy="true">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="px-4 py-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 space-y-2">
                          <Skeleton height={16} width="78%" />
                          <Skeleton height={10} width="50%" />
                          <Skeleton height={10} width="42%" />
                        </div>
                        <Skeleton height={22} width={70} rounded="full" />
                      </div>
                      <SkeletonText lines={2} />
                      <div className="flex items-center justify-between gap-3">
                        <Skeleton height={12} width={140} />
                        <div className="flex items-center gap-2">
                          <Skeleton height={28} width={54} />
                          <Skeleton height={28} width={64} />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : posts.length === 0 ? (
                <div className="px-5 py-8 text-sm text-slate-500">No posts yet.</div>
              ) : (
                <div className="max-h-[46rem] overflow-y-auto divide-y divide-arena-border/70">
                  {posts.map((post) => (
                    <div key={post.id} className="px-4 py-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-white">{post.title}</p>
                          <p className="text-2xs text-slate-500 mt-1">@{post.slug}</p>
                          <p className="text-2xs text-cyan-300 mt-1">
                            {CATEGORY_OPTIONS.find((option) => option.value === post.category)?.label ?? 'General'}
                            {' / '}
                            {CONTENT_TYPE_OPTIONS.find((option) => option.value === post.content_type)?.label ?? 'News'}
                            {post.source_name ? ` - ${post.source_name}` : ''}
                          </p>
                        </div>
                        <span className={`text-2xs px-2 py-1 rounded-full ${post.is_published ? 'bg-success-500/15 text-success-400' : 'bg-slate-700 text-slate-300'}`}>
                          {post.is_published ? 'Published' : 'Draft'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 line-clamp-3">{post.excerpt}</p>
                      <div className="flex items-center justify-between">
                        <p className="text-2xs text-slate-500 inline-flex items-center gap-1">
                          <CalendarClock size={12} />
                          {post.published_at ? new Date(post.published_at).toLocaleString() : 'Not scheduled'}
                        </p>
                        <div className="flex items-center gap-2">
                          <Button
                            size="xs"
                            variant="secondary"
                            icon={<Edit3 size={12} />}
                            onClick={() => hydrateForm(post)}
                          >
                            Edit
                          </Button>
                          <Button
                            size="xs"
                            variant="danger"
                            icon={<Trash2 size={12} />}
                            loading={deletingId === post.id}
                            onClick={() => {
                              void handleDelete(post);
                            }}
                          >
                            Delete
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </PageShell>
  );
}

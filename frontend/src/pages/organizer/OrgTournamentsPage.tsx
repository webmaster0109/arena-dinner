import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Eye, Settings, BarChart3, Pause, Trash2, Play } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Card, CardBody } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Skeleton, SkeletonTournamentCard } from '../../components/ui/Skeleton';
import { TournamentCard } from '../../components/tournament/TournamentCard';
import { formatCurrency } from '../../lib/utils';
import { tournamentsApi } from '../../lib/api';
import type { Tournament } from '../../types/database';
import { useNotification } from '../../context/NotificationContext';

export function OrgTournamentsPage() {
  const fallbackBanner = 'https://images.pexels.com/photos/7915509/pexels-photo-7915509.jpeg';
  const { notify } = useNotification();
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

  const hasStarted = (tournament: Tournament) => {
    if (tournament.status === 'ongoing' || tournament.status === 'completed') {
      return true;
    }
    if (!tournament.start_date) return false;
    return new Date(tournament.start_date).getTime() <= Date.now();
  };

  const handlePauseTournament = async (tournament: Tournament) => {
    if (hasStarted(tournament)) {
      notify('warning', 'Cannot pause', 'Tournament already started.');
      return;
    }

    const confirmed = window.confirm(`Pause "${tournament.title}"? You can reopen it later from edit page.`);
    if (!confirmed) return;

    setActionLoadingId(tournament.id);
    try {
      const updated = await tournamentsApi.update(tournament.id, { status: 'draft' });
      setTournaments((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      notify('success', 'Tournament paused', `"${tournament.title}" moved to Draft.`);
    } catch (error) {
      notify('warning', 'Pause failed', error instanceof Error ? error.message : 'Request failed');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleDeleteTournament = async (tournament: Tournament) => {
    if (hasStarted(tournament)) {
      notify('warning', 'Cannot delete', 'Tournament already started.');
      return;
    }

    const confirmed = window.confirm(`Delete "${tournament.title}"? This action cannot be undone.`);
    if (!confirmed) return;

    setActionLoadingId(tournament.id);
    try {
      await tournamentsApi.remove(tournament.id);
      setTournaments((prev) => prev.filter((item) => item.id !== tournament.id));
      notify('success', 'Tournament deleted', `"${tournament.title}" has been deleted.`);
    } catch (error) {
      notify('warning', 'Delete failed', error instanceof Error ? error.message : 'Request failed');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleReopenTournament = async (tournament: Tournament) => {
    if (hasStarted(tournament)) {
      notify('warning', 'Cannot reopen', 'Tournament already started.');
      return;
    }

    const confirmed = window.confirm(`Reopen "${tournament.title}" for registrations?`);
    if (!confirmed) return;

    setActionLoadingId(tournament.id);
    try {
      const updated = await tournamentsApi.update(tournament.id, { status: 'open' });
      setTournaments((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      notify('success', 'Tournament reopened', `"${tournament.title}" is open for registrations.`);
    } catch (error) {
      notify('warning', 'Reopen failed', error instanceof Error ? error.message : 'Request failed');
    } finally {
      setActionLoadingId(null);
    }
  };

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const data = await tournamentsApi.my();
        if (active) setTournaments(data);
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-3xl font-bold text-white">My Tournaments</h1>
            <p className="text-slate-400 text-sm">Manage and monitor your tournaments</p>
          </div>
          <Link to="/org/tournaments/create">
            <Button icon={<Plus size={16} />}>Create Tournament</Button>
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-4">
          {loading ? (
            Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="space-y-2" aria-busy="true">
                <SkeletonTournamentCard />
                <div className="arena-card p-2.5 flex items-center justify-end gap-2">
                  {Array.from({ length: 4 }).map((__, actionIndex) => (
                    <Skeleton key={actionIndex} height={34} width={34} />
                  ))}
                </div>
              </div>
            ))
          ) : tournaments.length === 0 ? (
            <Card>
              <CardBody className="text-slate-500 text-sm">No tournaments created yet.</CardBody>
            </Card>
          ) : (
            tournaments.map((tournament) => {
              const revenue = tournament.filled_slots * tournament.entry_fee;
              const started = hasStarted(tournament);
              const isBusy = actionLoadingId === tournament.id;

              return (
                <div key={tournament.id} className="space-y-2">
                  <TournamentCard
                    tournament={{ ...tournament, banner_url: tournament.banner_url || fallbackBanner }}
                    linkTo={`/org/tournaments/${tournament.id}`}
                    actionLabel="Manage"
                    extraBadges={<Badge variant="neutral" size="sm">Revenue {formatCurrency(revenue)}</Badge>}
                  />

                  <div className="arena-card p-2.5 flex items-center justify-end gap-2">
                    <Link
                      to={`/tournaments/${tournament.id}`}
                      aria-label={`View ${tournament.title}`}
                      className="p-2 rounded-lg bg-arena-surface border border-arena-border text-slate-400 hover:text-white hover:border-gold-500/40 transition-colors"
                    >
                      <Eye size={16} />
                    </Link>
                    <Link
                      to={`/org/tournaments/${tournament.id}`}
                      aria-label={`Manage ${tournament.title}`}
                      className="p-2 rounded-lg bg-arena-surface border border-arena-border text-slate-400 hover:text-white hover:border-gold-500/40 transition-colors"
                    >
                      <Settings size={16} />
                    </Link>
                    <Link
                      to={`/org/tournaments/${tournament.id}/live`}
                      aria-label={`Open live stats for ${tournament.title}`}
                      className="p-2 rounded-lg bg-arena-surface border border-arena-border text-slate-400 hover:text-white hover:border-cyan-500/40 transition-colors"
                    >
                      <BarChart3 size={16} />
                    </Link>
                    {!started && (
                      <>
                        {tournament.status === 'open' && (
                          <button
                            type="button"
                            onClick={() => handlePauseTournament(tournament)}
                            disabled={isBusy}
                            aria-label={`Pause ${tournament.title}`}
                            className="p-2 rounded-lg bg-arena-surface border border-arena-border text-slate-400 hover:text-white hover:border-warning-500/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <Pause size={16} />
                          </button>
                        )}
                        {tournament.status === 'draft' && (
                          <button
                            type="button"
                            onClick={() => handleReopenTournament(tournament)}
                            disabled={isBusy}
                            aria-label={`Reopen ${tournament.title}`}
                            className="p-2 rounded-lg bg-arena-surface border border-arena-border text-slate-400 hover:text-success-400 hover:border-success-500/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <Play size={16} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteTournament(tournament)}
                          disabled={isBusy}
                          aria-label={`Delete ${tournament.title}`}
                          className="p-2 rounded-lg bg-arena-surface border border-arena-border text-slate-400 hover:text-danger-400 hover:border-danger-500/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Trash2 size={16} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </PageShell>
  );
}

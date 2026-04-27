import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, Search } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Input, Select } from '../../components/ui/Input';
import { SkeletonTableRows } from '../../components/ui/Skeleton';
import { dashboardsApi } from '../../lib/api';
import type { Tournament } from '../../types/database';
import { formatCurrency, getGameConfig, getStatusConfig } from '../../lib/utils';

export function AdminTournamentsPage() {
  const [loading, setLoading] = useState(true);
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [game, setGame] = useState('all');
  const fallbackBanner = 'https://images.pexels.com/photos/7915509/pexels-photo-7915509.jpeg';

  useEffect(() => {
    let active = true;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const result = await dashboardsApi.adminTournaments({ search, status, game });
        if (!active) return;
        setTournaments(result);
      } finally {
        if (active) setLoading(false);
      }
    }, 250);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search, status, game]);

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">Tournaments</h1>
          <p className="text-slate-400 text-sm mt-1">Manage all tournaments across the platform</p>
        </div>

        <Card>
          <CardBody className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <Input
              label="Search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Tournament title"
              icon={<Search size={16} />}
            />
            <Select
              label="Status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              options={[
                { value: 'all', label: 'All status' },
                { value: 'draft', label: 'Draft' },
                { value: 'open', label: 'Open' },
                { value: 'ongoing', label: 'Ongoing' },
                { value: 'completed', label: 'Completed' },
                { value: 'cancelled', label: 'Cancelled' },
              ]}
            />
            <Select
              label="Game"
              value={game}
              onChange={(event) => setGame(event.target.value)}
              options={[
                { value: 'all', label: 'All games' },
                { value: 'bgmi', label: 'BGMI' },
                { value: 'freefire', label: 'Free Fire' },
              ]}
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="font-display text-lg font-bold text-white">All Tournaments</h2>
          </CardHeader>
          <CardBody className="p-0">
            {loading ? (
              <div className="arena-table-wrap">
                <table className="w-full">
                  <tbody>
                    <SkeletonTableRows rows={6} cols={6} />
                  </tbody>
                </table>
              </div>
            ) : tournaments.length === 0 ? (
              <div className="px-5 py-8 text-sm text-slate-500">No tournaments found.</div>
            ) : (
              <div className="arena-table-wrap"><table className="w-full">
                <thead>
                  <tr className="border-b border-arena-border">
                    <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Tournament</th>
                    <th className="text-left text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Status</th>
                    <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Slots</th>
                    <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Entry</th>
                    <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3">Prize</th>
                    <th className="text-right text-2xs uppercase tracking-wider text-slate-500 px-5 py-3"></th>
                  </tr>
                </thead>
                <tbody>
                  {tournaments.map((tournament) => {
                    const statusConfig = getStatusConfig(tournament.status);
                    const gameConfig = getGameConfig(tournament.game);
                    return (
                      <tr key={tournament.id} className="border-b border-arena-border/50 last:border-0 hover:bg-arena-hover transition-colors">
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-3">
                            <img
                              src={tournament.banner_url || fallbackBanner}
                              alt={tournament.title}
                              className="w-10 h-10 rounded-lg object-cover"
                              width={40}
                              height={40}
                              onError={(event) => {
                                event.currentTarget.src = fallbackBanner;
                              }}
                            />
                            <div>
                              <p className="text-sm font-semibold text-white">{tournament.title}</p>
                              <Badge variant={gameConfig.variant} size="sm">{gameConfig.label}</Badge>
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3">
                          <Badge variant={statusConfig.variant} dot={statusConfig.dot} size="sm">
                            {statusConfig.label}
                          </Badge>
                        </td>
                        <td className="px-5 py-3 text-right text-sm text-slate-400">
                          {tournament.filled_slots}/{tournament.total_slots}
                        </td>
                        <td className="px-5 py-3 text-right text-sm text-slate-300">{formatCurrency(tournament.entry_fee)}</td>
                        <td className="px-5 py-3 text-right text-sm font-bold text-gold-400">{formatCurrency(tournament.prize_pool)}</td>
                        <td className="px-5 py-3 text-right">
                          <Link
                            to={`/tournaments/${tournament.id}`}
                            aria-label={`Open ${tournament.title}`}
                            className="p-1.5 rounded-lg hover:bg-arena-border text-slate-500 hover:text-white transition-colors inline-flex"
                          >
                            <Eye size={14} />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></div>
            )}
          </CardBody>
        </Card>
      </div>
    </PageShell>
  );
}

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Swords, Trophy } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Badge } from '../../components/ui/Badge';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { TournamentCard } from '../../components/tournament/TournamentCard';
import { dashboardsApi, type PlayerTournamentsData } from '../../lib/api';
import { formatTimeLeft } from '../../lib/utils';
import { SkeletonTournamentCard } from '../../components/ui/Skeleton';

function ApprovalBadge({ status }: { status: 'pending' | 'approved' | 'rejected' }) {
  if (status === 'approved') return <Badge variant="success" size="sm">Approved</Badge>;
  if (status === 'rejected') return <Badge variant="danger" size="sm">Rejected</Badge>;
  return <Badge variant="neutral" size="sm">Approval Pending</Badge>;
}

function PaymentBadge({ status }: { status: 'pending' | 'paid' | 'refunded' }) {
  if (status === 'paid') return <Badge variant="success" size="sm">Paid</Badge>;
  if (status === 'refunded') return <Badge variant="neutral" size="sm">Refunded</Badge>;
  return <Badge variant="warning" size="sm">Payment Pending</Badge>;
}

export function PlayerTournamentsPage() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PlayerTournamentsData | null>(null);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const response = await dashboardsApi.playerTournaments();
        if (active) setData(response);
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, []);

  const registered = data?.registered ?? [];
  const discover = data?.discover ?? [];

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-3xl font-bold text-white">My Tournaments</h1>
            <p className="text-slate-400 text-sm mt-1">Track your registrations and discover open events</p>
          </div>
          <Link to="/tournaments">
            <Button icon={<Swords size={16} />} size="sm">Browse Tournaments</Button>
          </Link>
        </div>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Trophy size={18} className="text-gold-400" />
              <h2 className="font-display text-lg font-bold text-white">Registered Tournaments</h2>
            </div>
          </CardHeader>
          <CardBody className="space-y-3">
            {loading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <SkeletonTournamentCard />
                <SkeletonTournamentCard />
              </div>
            ) : registered.length === 0 ? (
              <div className="space-y-3">
                <p className="text-sm text-slate-500">You have not registered in any tournament yet.</p>
                <Link to="/tournaments">
                  <Button size="sm" variant="outline">Explore Tournaments</Button>
                </Link>
              </div>
            ) : (
              registered.map((entry) => {
                const tournament = entry.tournament;

                return (
                  <TournamentCard
                    key={entry.registration_id}
                    tournament={tournament}
                    linkTo={`/tournaments/${tournament.id}`}
                    actionLabel={tournament.status === 'ongoing' ? 'Watch Live' : 'View Details'}
                    extraBadges={
                      <>
                        <ApprovalBadge status={entry.approval_status} />
                        <PaymentBadge status={entry.payment_status} />
                      </>
                    }
                    bottomMeta={
                      <div className="grid grid-cols-2 gap-2">
                        <p>Team: <span className="text-white">{entry.team.name}</span></p>
                        <p>Slot: <span className="text-white">{entry.slot_number ?? 'TBD'}</span></p>
                      </div>
                    }
                  />
                );
              })
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="font-display text-lg font-bold text-white">Recommended Open Tournaments</h2>
          </CardHeader>
          <CardBody className="space-y-3">
            {loading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <SkeletonTournamentCard />
                <SkeletonTournamentCard />
              </div>
            ) : discover.length === 0 ? (
              <p className="text-sm text-slate-500">No open tournaments available right now.</p>
            ) : (
              discover.map((tournament) => {
                return (
                  <TournamentCard
                    key={tournament.id}
                    tournament={tournament}
                    linkTo={`/tournaments/${tournament.id}`}
                    actionLabel={tournament.status === 'ongoing' ? 'Watch Live' : 'Register'}
                    bottomMeta={tournament.registration_deadline ? <span>{formatTimeLeft(tournament.registration_deadline)}</span> : null}
                  />
                );
              })
            )}
          </CardBody>
        </Card>
      </div>
    </PageShell>
  );
}

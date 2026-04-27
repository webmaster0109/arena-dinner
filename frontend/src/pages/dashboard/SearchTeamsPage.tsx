import { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, ShieldCheck, Users } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { OptimizedImage } from '../../components/ui/OptimizedImage';
import { Skeleton, SkeletonText } from '../../components/ui/Skeleton';
import { useNotification } from '../../context/NotificationContext';
import { useAuth } from '../../context/AuthContext';
import { ApiError, dashboardsApi, type TeamSearchResponse } from '../../lib/api';

const REQUEST_STATUS_LABEL: Record<string, string> = {
  pending: 'Request Pending',
  accepted: 'Accepted',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

export function SearchTeamsPage() {
  const { profile } = useAuth();
  const { notify } = useNotification();
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [sendingTeamId, setSendingTeamId] = useState<string | null>(null);
  const [data, setData] = useState<TeamSearchResponse | null>(null);

  const loadTeams = useCallback(async (q: string) => {
    setLoading(true);
    try {
      const payload = await dashboardsApi.searchTeams(q);
      setData(payload);
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not load teams.';
      notify('warning', 'Failed to load teams', message);
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadTeams(query);
    }, 250);
    return () => clearTimeout(timer);
  }, [loadTeams, query]);

  const playerCanJoinTeam = Boolean(data?.player_can_join_team);
  const results = useMemo(() => data?.results ?? [], [data]);

  const handleRequestJoin = async (teamId: string) => {
    setSendingTeamId(teamId);
    try {
      const payload = await dashboardsApi.requestToJoinTeam(teamId, {
        in_game_name: profile?.username || '',
        message: 'Hi captain, I want to join your team.',
      });
      notify('success', 'Join request sent', payload.detail);
      await loadTeams(query);
    } catch (error) {
      const message = error instanceof ApiError ? error.detail : 'Could not send join request.';
      notify('warning', 'Request failed', message);
    } finally {
      setSendingTeamId(null);
    }
  };

  return (
    <PageShell variant="dashboard">
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">Search Teams</h1>
          <p className="text-sm text-slate-400 mt-1">
            Browse available teams/clans and send a join request to captains.
          </p>
        </div>

        {!playerCanJoinTeam && (
          <Card className="arena-card-premium">
            <CardBody>
              <p className="text-sm text-warning-300">
                You are already part of a team/captain roster. Leave current team before requesting to join another.
              </p>
            </CardBody>
          </Card>
        )}

        <Card className="arena-card-premium">
          <CardBody className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end">
            <Input
              label="Search by team, tag, or captain"
              placeholder="e.g. Tarzen, S8UL"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <Button
              variant="secondary"
              icon={<Search size={16} />}
              onClick={() => {
                void loadTeams(query);
              }}
            >
              Refresh
            </Button>
          </CardBody>
        </Card>

        {loading ? (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4" aria-busy="true">
            {Array.from({ length: 4 }).map((_, i) => (
              <Card key={i} className="arena-card-premium">
                <CardBody className="space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <Skeleton height={44} width={44} />
                      <div className="space-y-2">
                        <Skeleton height={18} width={140} />
                        <Skeleton height={12} width={90} />
                      </div>
                    </div>
                    <Skeleton height={24} width={80} rounded="full" />
                  </div>
                  <SkeletonText lines={2} />
                  <div className="flex justify-between gap-3">
                    <Skeleton height={32} width={96} />
                    <Skeleton height={32} width={110} />
                  </div>
                </CardBody>
              </Card>
            ))}
          </div>
        ) : results.length === 0 ? (
          <Card className="arena-card-premium">
            <CardBody>
              <p className="text-sm text-slate-400">No teams found for current search.</p>
            </CardBody>
          </Card>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {results.map((team) => {
              const latestStatus = team.latest_join_request?.status ?? null;
              const isPendingRequest = latestStatus === 'pending';
              const showRequestButton = team.can_request_join && playerCanJoinTeam;

              return (
                <Card key={team.id} className="arena-card-premium">
                  <CardHeader>
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-xl border border-arena-border bg-arena-surface overflow-hidden flex-shrink-0">
                          {team.logo_url ? (
                            <OptimizedImage
                              src={team.logo_url}
                              alt={`${team.name} logo`}
                              width={44}
                              height={44}
                              pictureClassName="block w-full h-full"
                              className="w-full h-full object-cover"
                              fit="cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-sm text-slate-400 font-bold">
                              {team.name.charAt(0).toUpperCase()}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <h2 className="font-display text-lg text-white font-bold truncate">{team.name}</h2>
                          <p className="text-2xs text-slate-500 truncate">
                            Captain: {team.captain.display_name || team.captain.username}
                          </p>
                        </div>
                      </div>
                      {team.tag && <Badge variant="neutral" size="sm">{team.tag}</Badge>}
                    </div>
                  </CardHeader>
                  <CardBody className="space-y-3">
                    <div className="flex flex-wrap gap-2 text-2xs">
                      <Badge variant={team.is_full ? 'warning' : 'success'} size="sm">
                        {team.is_full ? 'Team Full' : `${team.open_slots} slot(s) open`}
                      </Badge>
                      <Badge variant="cyan" size="sm">
                        <Users size={12} className="mr-1" />
                        {team.member_count}/{team.max_members_allowed}
                      </Badge>
                      {team.tournament && (
                        <Badge variant="neutral" size="sm">{team.tournament.title}</Badge>
                      )}
                    </div>

                    <div className="text-xs text-slate-400">
                      Team requests are reviewed by captain. You join roster only after approval.
                    </div>

                    {team.has_pending_invitation ? (
                      <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-300">
                        Captain has already invited you. Go to My Team page to accept/decline.
                      </div>
                    ) : latestStatus ? (
                      <div className="rounded-lg border border-arena-border bg-arena-surface px-3 py-2 text-xs text-slate-300 flex items-center justify-between">
                        <span>Latest request status</span>
                        <span className="font-semibold">{REQUEST_STATUS_LABEL[latestStatus] || latestStatus}</span>
                      </div>
                    ) : null}

                    <div className="flex items-center justify-end">
                      {showRequestButton ? (
                        <Button
                          size="sm"
                          icon={<ShieldCheck size={14} />}
                          loading={sendingTeamId === team.id}
                          onClick={() => {
                            void handleRequestJoin(team.id);
                          }}
                        >
                          Send Join Request
                        </Button>
                      ) : (
                        <Button size="sm" variant="secondary" disabled={isPendingRequest || !playerCanJoinTeam}>
                          {isPendingRequest ? 'Request Pending' : 'Unavailable'}
                        </Button>
                      )}
                    </div>
                  </CardBody>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </PageShell>
  );
}

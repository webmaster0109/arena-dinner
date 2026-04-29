import type {
  Notification as AppNotification,
  Profile,
  Referral,
  ReferralCode,
  SeasonPassTier,
  Team,
  TransactionType,
  Tournament,
} from '../types/database';

const configuredApiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
const API_BASE_URL = (configuredApiBase || (import.meta.env.DEV ? '/api' : '')).replace(/\/$/, '');

const ACCESS_TOKEN_KEY = 'arena_access_token';
const REFRESH_TOKEN_KEY = 'arena_refresh_token';
const DEVICE_ID_KEY = 'arena_device_id';

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.status = status;
    this.detail = detail;
  }
}

function extractErrorMessage(errorData: unknown): string {
  if (!errorData) return 'Request failed';
  if (typeof errorData === 'string') return errorData;
  if (typeof errorData !== 'object') return 'Request failed';

  const record = errorData as Record<string, unknown>;
  const detail = record.detail;
  if (typeof detail === 'string') return detail;

  const nonField = record.non_field_errors;
  if (Array.isArray(nonField) && typeof nonField[0] === 'string') {
    return nonField[0];
  }

  const firstValue = Object.values(record)[0];
  if (Array.isArray(firstValue) && typeof firstValue[0] === 'string') {
    return firstValue[0];
  }

  return 'Request failed';
}

interface TokenPair {
  access: string;
  refresh: string;
}

interface AuthUser {
  id: string;
  email: string;
}

export interface AuthPayload {
  user: AuthUser;
  profile: Profile;
}

interface LoginResponse extends AuthPayload {
  access: string;
  refresh: string;
}

interface OtpRequestResponse {
  message: string;
  expires_in_minutes: number;
}

export interface OtpVerifyPayload {
  email: string;
  otp: string;
}

export interface PasswordResetRequestPayload {
  email: string;
}

export interface PasswordResetConfirmPayload {
  token: string;
  password: string;
}

export interface RegisterPayload {
  email: string;
  password: string;
  username: string;
  role: 'player' | 'organizer';
  bgmi_uid?: string;
  ff_uid?: string;
  referral_code?: string;
}

export interface GoogleAuthPayload {
  credential: string;
  role?: 'player' | 'organizer';
  username?: string;
  referral_code?: string;
}

export interface ProfileUpdatePayload {
  username?: string;
  display_name?: string | null;
  phone_number?: string | null;
  avatar_url?: string | null;
  bgmi_uid?: string | null;
  ff_uid?: string | null;
}

export interface LeaderboardEntryApi {
  team_id: string;
  team_name: string;
  kills: number;
  placement: number | null;
  placement_points: number;
  kill_points: number;
  total_points: number;
  rank: number;
  change: 'up' | 'down' | 'same';
}

export interface KillFeedEventApi {
  id: string;
  tournament_id: string;
  attacker_team_id: string | null;
  attacker_team_name: string | null;
  victim_team_name: string;
  kills: number;
  message: string;
  created_by_id: string | null;
  created_at: string;
}

export interface LiveControlEntryApi {
  team_id: string;
  team_name: string;
  placement: number | null;
  kills: number;
  placement_points: number;
  kill_points: number;
  total_points: number;
}

export interface LiveControlData {
  match_number: number;
  entries: LiveControlEntryApi[];
  scoring: {
    kill_points_per_kill: number;
    placement: Record<string, number>;
  };
}

export interface PrizeDistributionEntryApi {
  id: string;
  position: number;
  amount: number;
  user_id: string;
  username: string;
  team_id: string | null;
  team_name: string | null;
  transaction_id: string | null;
  created_at: string;
}

export interface PrizeDistributionApi {
  id: string;
  tournament_id: string;
  match_id: string;
  triggered_by_id: string | null;
  status: 'credited' | 'failed';
  total_distributed: number;
  summary: {
    positions?: Array<{
      position: number;
      team_id: string;
      team_name: string;
      team_size: string;
      position_prize: number;
      recipients: Array<{
        user_id: string;
        username: string;
        amount: number;
      }>;
    }>;
  } | null;
  created_at: string;
  credited_at: string | null;
  entries: PrizeDistributionEntryApi[];
}

export interface LiveControlUpdatePayload {
  match_number?: number;
  mark_completed?: boolean;
  entries: Array<{
    team_id: string;
    placement: number | null;
    kills: number;
  }>;
}

export interface KillFeedCreatePayload {
  attacker_team_id: string;
  victim_team_name: string;
  kills?: number;
}

export interface TournamentTeam extends Team {
  captain_profile?: Pick<Profile, 'id' | 'username' | 'avatar_url'>;
}

type TournamentUpdatePayload = Partial<
  Omit<Tournament, 'id' | 'organizer_id' | 'created_at' | 'updated_at'>
>;

export interface PlayerDashboardData {
  stats: {
    active_registrations: number;
    team_members: number;
    deposit_balance?: number;
    winning_balance?: number;
    wallet_balance: number;
    total_earnings: number;
  };
  active_tournaments: Tournament[];
  upcoming_tournament: Tournament | null;
  schedule: Tournament[];
  team_roster: Array<{ id: string; username: string; is_captain: boolean }>;
}

export interface OrganizerDashboardData {
  stats: {
    total_entries_collected: number;
    prizes_distributed: number;
    net_revenue: number;
    active_tournaments: number;
  };
  tenant_context: {
    active_tenant: OrganizerTenantRecord | null;
    tenants: OrganizerTenantRecord[];
  };
  tournaments: Tournament[];
  recent_registrations: Array<{ team: string; tournament: string; time: string }>;
}

export interface PlayerRegisteredTournament {
  registration_id: string;
  registered_at: string;
  payment_status: 'pending' | 'paid' | 'refunded';
  approval_status: 'pending' | 'approved' | 'rejected';
  slot_number: number | null;
  team: {
    id: string;
    name: string;
    tag: string | null;
    logo_url: string | null;
  };
  tournament: Tournament;
}

export interface PlayerTournamentsData {
  registered: PlayerRegisteredTournament[];
  discover: Tournament[];
}

export interface PlayerTeamMember {
  id: string;
  username: string;
  avatar_url: string | null;
  in_game_name: string;
  is_captain: boolean;
  optimistic?: boolean;
}

export interface PlayerTeamInvitation {
  id: string;
  team_id: string;
  team_name: string;
  team_tag: string | null;
  team_logo_url: string | null;
  invited_user_id: string;
  invited_user_username: string;
  invited_user_email: string;
  invited_user_avatar_url: string | null;
  invited_by_id: string;
  invited_by_username: string;
  in_game_name: string;
  message: string | null;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
  responded_at: string | null;
  created_at: string;
  updated_at: string;
  optimistic?: boolean;
}

export interface PlayerTeamJoinRequest {
  id: string;
  team_id: string;
  team_name: string;
  team_tag: string | null;
  team_logo_url: string | null;
  player_id: string;
  player_username: string;
  player_email: string;
  player_avatar_url: string | null;
  player_display_name: string | null;
  player_bgmi_uid: string | null;
  player_ff_uid: string | null;
  player_created_at: string;
  in_game_name: string | null;
  message: string | null;
  status: 'pending' | 'accepted' | 'rejected' | 'cancelled';
  reviewed_by_id: string | null;
  reviewed_by_username: string | null;
  review_note: string | null;
  responded_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PlayerTeam {
  id: string;
  name: string;
  tag: string | null;
  logo_url: string | null;
  is_captain: boolean;
  captain: {
    id: string;
    username: string;
    avatar_url: string | null;
  };
  tournament: {
    id: string;
    title: string;
    status: string;
    game: string;
    start_date: string | null;
  } | null;
  members: PlayerTeamMember[];
  member_count: number;
  min_members_required: number;
  max_members_allowed: number;
  is_ready_for_registration: boolean;
  pending_invitations: PlayerTeamInvitation[];
  incoming_join_requests: PlayerTeamJoinRequest[];
}

export interface CaptaincyRequest {
  id: string;
  requested_team_name: string;
  requested_team_tag: string | null;
  status: 'pending' | 'approved' | 'rejected';
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PlayerTeamsData {
  teams: PlayerTeam[];
  incoming_invitations: PlayerTeamInvitation[];
  outgoing_join_requests: PlayerTeamJoinRequest[];
  can_create_team: boolean;
  can_request_captaincy: boolean;
  captain_assignment_required: boolean;
  pending_captaincy_request: CaptaincyRequest | null;
  team_constraints: {
    min_members: number;
    max_members: number;
  };
}

export interface CreatePlayerTeamPayload {
  name: string;
  tag?: string;
  logo_url?: string;
  request_captaincy?: boolean;
}

export interface CreatePlayerTeamResponse {
  detail?: string;
  team?: PlayerTeam;
  captaincy_request?: CaptaincyRequest;
}

export interface UpdatePlayerTeamPayload {
  name?: string;
  tag?: string | null;
  logo_url?: string | null;
}

export interface AddPlayerTeamMemberPayload {
  identifier: string;
  in_game_name: string;
}

export interface SendPlayerTeamInviteResponse {
  detail: string;
  team: PlayerTeam;
  invitation: PlayerTeamInvitation;
}

export interface TeamSearchResult {
  id: string;
  name: string;
  tag: string | null;
  logo_url: string | null;
  captain: {
    id: string;
    username: string;
    avatar_url: string | null;
    display_name: string | null;
  };
  member_count: number;
  max_members_allowed: number;
  open_slots: number;
  is_full: boolean;
  tournament: {
    id: string;
    title: string;
    status: string;
    game: string;
  } | null;
  can_request_join: boolean;
  has_pending_invitation: boolean;
  latest_join_request: {
    id: string;
    status: 'pending' | 'accepted' | 'rejected' | 'cancelled';
    created_at: string;
    updated_at: string;
    review_note: string | null;
  } | null;
}

export interface TeamSearchResponse {
  results: TeamSearchResult[];
  team_constraints: {
    min_members: number;
    max_members: number;
  };
  player_can_join_team: boolean;
}

export interface PlayerTeammateCandidate {
  id: string;
  username: string;
  email: string;
  avatar_url: string | null;
  eligible: boolean;
  reason: string;
}

export interface PlayerWalletTransaction {
  id: string;
  type: TransactionType | 'referral_bonus';
  status: 'pending' | 'success' | 'failed';
  amount: number;
  description: string;
  external_reference: string | null;
  metadata?: Record<string, unknown>;
  created_at: string;
  tournament: {
    id: string;
    title: string;
  } | null;
}

export interface PlayerWalletData {
  wallet_balance: number;
  deposit_balance: number;
  winning_balance: number;
  topup_enabled?: boolean;
  summary: {
    prize_total: number;
    entry_total: number;
    deposit_total: number;
    referral_total: number;
  };
  withdrawal_limits: PlayerWithdrawalLimits;
  withdrawals: PlayerWithdrawalRecord[];
  // KYC / withdrawal gate fields
  kyc_mode: 'full' | 'phone_only';
  kyc_enabled: boolean;
  kyc_status: string;
  kyc_verified: boolean;
  kyc_required: boolean;
  phone_otp_supported?: boolean;
  phone_verification_required: boolean;
  phone_verified: boolean;
  phone_verification_session_id?: string | null;
  admin_upi: string | null;
  winning_history: Array<{
    id: string;
    amount: number;
    position: number | null;
    match_id: string | null;
    team_id: string | null;
    description: string;
    created_at: string;
    tournament: {
      id: string;
      title: string;
    } | null;
  }>;
  transactions: PlayerWalletTransaction[];
}

export interface PlayerWithdrawalLimits {
  min_per_request: number;
  max_per_request: number;
  max_daily_amount: number;
  max_daily_attempts: number;
  used_today: number;
  remaining_today: number;
  attempts_used_today: number;
  remaining_attempts_today: number;
  has_pending_request: boolean;
}

export interface PlayerWithdrawalRecord {
  id: string;
  user_id: string;
  amount: number;
  status: 'pending' | 'approved' | 'rejected';
  payout_reference: string | null;
  reason: string | null;
  metadata: Record<string, unknown>;
  payout_method: 'upi' | 'bank' | null;
  payout_destination:
    | {
      method: 'upi';
      upi_id: string | null;
      upi_id_masked: string | null;
    }
    | {
      method: 'bank';
      bank_account_name: string | null;
      bank_account_number: string | null;
      bank_account_number_masked: string | null;
      bank_ifsc: string | null;
    }
    | null;
  requested_at: string;
  processed_at: string | null;
  processed_by_id: string | null;
}

export interface WithdrawalRequestPayload {
  amount: number;
  payout_method: 'upi' | 'bank';
  upi_id?: string;
  bank_account_name?: string;
  bank_account_number?: string;
  bank_ifsc?: string;
  // KYC-off mode: verified phone session ID
  phone_session_id?: string;
}

// KYC types
export type KYCStatus =
  | 'not_started' | 'pan_submitted' | 'pan_verified' | 'pan_failed'
  | 'aadhaar_otp_sent' | 'aadhaar_submitted' | 'aadhaar_verified' | 'aadhaar_failed'
  | 'under_review' | 'verified' | 'rejected';

export interface KYCProfile {
  id: string;
  status: KYCStatus;
  pan_number: string | null;
  pan_name: string | null;
  pan_dob: string | null;
  pan_verified_at: string | null;
  aadhaar_number_last4: string | null;
  aadhaar_name: string | null;
  aadhaar_dob: string | null;
  aadhaar_verified_at: string | null;
  review_note: string | null;
  reviewed_at: string | null;
  rejection_reason: string | null;
  rejected_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface KYCStatusResponse {
  kyc: KYCProfile;
  is_verified: boolean;
  next_step: string;
  can_withdraw: boolean;
}

export interface PhoneVerificationSession {
  id: string;
  status: 'pending' | 'verified' | 'expired' | 'failed';
  phone_masked: string;
  verified_at: string | null;
  expires_at: string;
}

export interface PhoneOTPRequestResponse {
  detail: string;
  session_id: string;
  expires_in_minutes: number;
}

export interface PhoneOTPVerifyResponse {
  detail: string;
  verified: boolean;
  session_id: string;
  phone_number: string;
}

export interface AdminDashboardData {
  platform_stats: {
    total_users: number;
    active_tournaments: number;
    verified_organizers: number;
    platform_revenue: number;
  };
  tournaments: Tournament[];
  tenants: Array<{
    id: string;
    name: string;
    slug: string;
    tournaments: number;
    revenue: number;
    verified: boolean;
  }>;
  pending_actions: Array<unknown>;
  system_status: Array<{ label: string; status: string }>;
}

export interface AdminObservabilitySnapshot {
  counters: Record<string, number>;
  gauges: Record<string, number>;
  slow_endpoints: Array<{
    ts: string;
    endpoint: string;
    status_code: number;
    response_time_ms: number;
    db_query_count: number;
  }>;
  recent_events: Array<Record<string, unknown>>;
  leaderboard_rebuild_times: Array<{
    ts: string;
    tournament_id: string | null;
    duration_ms: number;
  }>;
  celery_queue_length: Record<string, number>;
  redis_memory: {
    used_memory: number;
    used_memory_human: string;
    maxmemory_human: string;
    mem_fragmentation_ratio: number;
  };
  postgres_slow_queries: {
    count: number;
    samples: Array<{ query: string; age_seconds: number }>;
  };
}

export interface AdminTenantRecord {
  id: string;
  owner_id: string;
  owner_username: string;
  owner_email: string;
  name: string;
  slug: string;
  logo_url: string | null;
  banner_url: string | null;
  primary_color: string;
  description: string | null;
  verified: boolean;
  tournaments: number;
  revenue: number;
  created_at: string;
}

export interface AdminOrganizerOption {
  id: string;
  username: string;
  email: string;
}

export interface CreateAdminTenantPayload {
  owner_id: string;
  name: string;
  slug?: string;
  logo_url?: string;
  banner_url?: string;
  primary_color?: string;
  description?: string;
  is_verified?: boolean;
}

export interface OrganizerTenantRecord {
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  banner_url: string | null;
  primary_color: string;
  description: string | null;
  verified: boolean;
  tournaments: number;
  revenue: number;
  created_at: string;
}

export interface UpdateOrganizerTenantPayload {
  name?: string;
  slug?: string;
  logo_url?: string;
  banner_url?: string;
  primary_color?: string;
  description?: string;
}

export interface AdminUserSummary {
  total_users: number;
  players: number;
  captains: number;
  organizers: number;
  admins: number;
}

export interface AdminUserRecord {
  id: string;
  username: string;
  email: string;
  role: 'player' | 'captain' | 'organizer' | 'admin';
  wallet_balance: number;
  is_active: boolean;
  pending_captaincy_request: boolean;
  created_at: string;
}

export interface AdminUsersResponse {
  summary: AdminUserSummary;
  results: AdminUserRecord[];
}

export interface AdminCaptainAssignmentResponse {
  detail: string;
  user: AdminUserRecord;
}

export interface AdminFinanceTransactionRecord {
  id: string;
  type: string;
  status: 'pending' | 'success' | 'failed';
  amount: number;
  description: string;
  external_reference: string | null;
  created_at: string;
  metadata?: Record<string, unknown>;
  user_id: string;
  user_username: string;
  user_email: string;
  tournament_id: string | null;
  tournament_title: string | null;
}

export interface AdminFinanceData {
  summary: {
    platform_revenue: number;
    entry_fees: number;
    deposits: number;
    prize_payouts: number;
    refunds: number;
    referral_bonuses: number;
    organizer_collections: number;
    wallet_debits: number;
    total_count: number;
    pending_count: number;
    failed_count: number;
    success_count: number;
  };
  applied_filters?: {
    status: string;
    type: string;
    q: string;
    date_from: string | null;
    date_to: string | null;
  };
  transactions: AdminFinanceTransactionRecord[];
}

export interface CashfreeOrderResponse {
  transaction_id: string;
  order_id: string;
  cf_order_id: string;
  payment_session_id: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  base_amount: number;
  fee_percent: number;
  fee_amount: number;
  total_amount: number;
  prefill?: {
    name?: string;
    email?: string;
    contact?: string;
  };
}

export interface WalletTopupVerifyPayload {
  transaction_id: string;
  cashfree_order_id?: string;
}

export interface OrganizerFinanceRecord {
  id: string;
  status: 'pending' | 'success' | 'failed';
  amount: number;
  description: string;
  external_reference: string | null;
  created_at: string;
  payment_method?: string;
  player?: {
    id: string;
    username: string;
    email: string;
  };
  winner?: {
    id: string;
    username: string;
    email: string;
  };
  tournament: {
    id: string;
    title: string;
  } | null;
  type?: string;
  metadata?: Record<string, unknown>;
}

export interface OrganizerFinanceData {
  summary: {
    wallet_balance: number;
    deposit_balance?: number;
    winning_balance?: number;
    participant_collections: number;
    wallet_topups: number;
    wallet_debits: number;
    payouts_successful: number;
    payouts_pending: number;
    refunds_issued: number;
  };
  participant_payments: OrganizerFinanceRecord[];
  payouts: OrganizerFinanceRecord[];
  wallet_transactions: OrganizerFinanceRecord[];
}

export interface AdminWithdrawalRecord extends PlayerWithdrawalRecord {
  user: {
    id: string;
    username: string;
    email: string;
  };
  processed_by_username: string | null;
}

export interface AdminWithdrawalData {
  summary: {
    pending: number;
    approved: number;
    rejected: number;
    total: number;
  };
  results: AdminWithdrawalRecord[];
}

export interface AdminPlatformSettings {
  website_name: string;
  website_logo: string | null;
  favicon_icon: string | null;
  support_email: string | null;
  maintenance_mode: boolean;
  registrations_enabled: boolean;
  tournaments_visible: boolean;
  gst_enabled: boolean;
  gst_percentage: number;
  kyc_enabled: boolean;
  withdrawal_admin_upi: string | null;
  updated_at: string;
}

export interface PublicSiteSettings {
  website_name: string;
  website_logo: string | null;
  favicon_icon: string | null;
  maintenance_mode: boolean;
  gst_enabled: boolean;
  gst_percentage: number;
  kyc_enabled: boolean;
  withdrawal_admin_upi: string | null;
  updated_at: string;
}

export interface AdminSiteSettings extends PublicSiteSettings {
  support_email: string | null;
  registrations_enabled: boolean;
  tournaments_visible: boolean;
}

export interface ImageUploadResponse {
  url: string;
  thumbnail_url: string | null;
  file_id: string;
  file_path: string;
  width: number | null;
  height: number | null;
  size: number;
  original_size: number;
  was_resized: boolean;
  content_type: string;
}

export interface NewsPost {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  cover_image_url: string | null;
  category: 'bgmi' | 'free_fire' | 'cod_mobile' | 'general';
  source_name: string | null;
  source_url: string | null;
  read_time_minutes: number;
  is_published: boolean;
  published_at: string | null;
  author_username: string | null;
  created_at: string;
  updated_at: string;
}

export interface NewsPostPayload {
  title: string;
  excerpt: string;
  content: string;
  cover_image_url?: string | null;
  category?: NewsPost['category'];
  source_name?: string | null;
  source_url?: string | null;
  read_time_minutes?: number;
  is_published: boolean;
  published_at?: string | null;
}

export interface ReferralsOverview {
  referral_code: ReferralCode | null;
  referrals: Referral[];
  confirmed_count: number;
  pending_count: number;
}

export interface NotificationsResponse {
  results: AppNotification[];
  unread_count: number;
}

export interface SeasonPassTierWithClaim extends SeasonPassTier {
  claimed: boolean;
  claimed_at: string | null;
}

export type SupportTicketCategory =
  | 'payment_not_credited'
  | 'withdrawal_not_received'
  | 'tournament_entry_issue';

export type SupportTicketStatus = 'open' | 'in_review' | 'resolved' | 'closed';

export type SupportTicketPriority = 'high' | 'medium';

export interface SupportTicketAttachmentInput {
  file_url: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
}

export interface SupportTicketAttachment extends SupportTicketAttachmentInput {
  id: string;
  created_at: string;
}

export interface SupportTicketMessage {
  id: string;
  sender_id: string | null;
  sender_username: string | null;
  sender_avatar_url: string | null;
  sender_role: 'player' | 'agent' | 'system';
  message: string;
  is_internal: boolean;
  attachments: SupportTicketAttachment[];
  created_at: string;
}

export interface SupportTicketStatusEvent {
  id: string;
  from_status: SupportTicketStatus | null;
  to_status: SupportTicketStatus;
  changed_by_id: string | null;
  changed_by_username: string | null;
  note: string;
  created_at: string;
}

export interface SupportTicketSummary {
  id: string;
  ticket_number: string;
  user_name: string;
  user_email: string;
  category: SupportTicketCategory;
  category_label: string;
  priority: SupportTicketPriority;
  priority_label: string;
  status: SupportTicketStatus;
  status_label: string;
  subject: string;
  created_at: string;
  updated_at: string;
  sla_due_at: string;
  estimated_resolution_hours: number;
  is_reopen_allowed: boolean;
  is_sla_breached: boolean;
}

export interface SupportTicketDetail extends SupportTicketSummary {
  user_id: string;
  user_name: string;
  user_email: string;
  user_phone: string | null;
  assigned_agent_id: string | null;
  assigned_agent_username: string | null;
  description: string;
  details: Record<string, unknown>;
  attachments: SupportTicketAttachment[];
  messages: SupportTicketMessage[];
  status_timeline: SupportTicketStatusEvent[];
  resolved_at: string | null;
  closed_at: string | null;
  reopened_until: string | null;
  last_player_reply_at: string | null;
  last_agent_reply_at: string | null;
}

export interface SupportTicketCreatePayload {
  category: SupportTicketCategory;
  subject?: string;
  description: string;
  details: Record<string, unknown>;
  attachments?: SupportTicketAttachmentInput[];
}

export interface SupportTicketMessagePayload {
  message?: string;
  attachments?: SupportTicketAttachmentInput[];
}

export interface SupportTicketManagePayload {
  status?: SupportTicketStatus;
  assigned_agent_id?: string | null;
  note?: string;
}

export interface SupportAttachmentUploadResponse extends SupportTicketAttachmentInput {
  file_id: string;
  file_path: string;
}

type PaginatedResponse<T> = {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
};

let refreshPromise: Promise<string | null> | null = null;

function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function getStoredAccessToken() {
  return getAccessToken();
}

function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_TOKEN_KEY);
}

function getDeviceId(): string {
  const existing = localStorage.getItem(DEVICE_ID_KEY);
  if (existing) return existing;

  const generated = `${crypto.randomUUID()}`;
  localStorage.setItem(DEVICE_ID_KEY, generated);
  return generated;
}

export function setTokens(tokens: TokenPair) {
  localStorage.setItem(ACCESS_TOKEN_KEY, tokens.access);
  localStorage.setItem(REFRESH_TOKEN_KEY, tokens.refresh);
}

export function clearTokens() {
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
}

export function hasStoredSession() {
  return Boolean(getAccessToken() || getRefreshToken());
}

async function parseResponse(response: Response) {
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return response.json();
  }

  const text = await response.text();
  return text ? { detail: text } : null;
}

async function refreshAccessToken(): Promise<string | null> {
  const refresh = getRefreshToken();
  if (!refresh) return null;

  if (!refreshPromise) {
    refreshPromise = (async () => {
      const response = await fetch(`${API_BASE_URL}/auth/refresh/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh }),
      });

      if (!response.ok) {
        clearTokens();
        return null;
      }

      const data = (await response.json()) as { access: string };
      localStorage.setItem(ACCESS_TOKEN_KEY, data.access);
      return data.access;
    })().finally(() => {
      refreshPromise = null;
    });
  }

  return refreshPromise;
}

async function apiRequest<T>(path: string, init: RequestInit = {}, auth = true): Promise<T> {
  if (!API_BASE_URL) {
    throw new ApiError(
      500,
      'API base URL is not configured. Set VITE_API_BASE_URL to your backend URL (for example: https://api.yourdomain.com/api).'
    );
  }

  const headers = new Headers(init.headers);
  const isFormDataBody = typeof FormData !== 'undefined' && init.body instanceof FormData;
  if (!headers.has('Content-Type') && init.body && !isFormDataBody) {
    headers.set('Content-Type', 'application/json');
  }

  const token = getAccessToken();
  if (auth && token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
  });

  if (response.status === 401 && auth) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      headers.set('Authorization', `Bearer ${refreshed}`);
      const retry = await fetch(`${API_BASE_URL}${path}`, {
        ...init,
        headers,
      });

      if (!retry.ok) {
        const retryError = await parseResponse(retry);
        throw new ApiError(retry.status, extractErrorMessage(retryError));
      }

      if (retry.status === 204) return null as T;
      return parseResponse(retry) as Promise<T>;
    }
  }

  if (!response.ok) {
    const errorData = await parseResponse(response);
    throw new ApiError(response.status, extractErrorMessage(errorData));
  }

  if (response.status === 204) {
    return null as T;
  }

  return parseResponse(response) as Promise<T>;
}

function normalizeArrayResponse<T>(payload: T[] | PaginatedResponse<T>): T[] {
  if (Array.isArray(payload)) {
    return payload;
  }
  if (payload && Array.isArray(payload.results)) {
    return payload.results;
  }
  return [];
}

export const authApi = {
  async login(email: string, password: string) {
    const data = await apiRequest<LoginResponse>(
      '/auth/login/',
      {
        method: 'POST',
        headers: {
          'X-Device-ID': getDeviceId(),
        },
        body: JSON.stringify({ email, password }),
      },
      false
    );

    setTokens({ access: data.access, refresh: data.refresh });
    return { user: data.user, profile: data.profile } satisfies AuthPayload;
  },

  async register(payload: RegisterPayload) {
    const data = await apiRequest<AuthPayload>(
      '/auth/register/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      false
    );

    return data;
  },

  async googleAuth(payload: GoogleAuthPayload) {
    const data = await apiRequest<LoginResponse>(
      '/auth/google/',
      {
        method: 'POST',
        headers: {
          'X-Device-ID': getDeviceId(),
        },
        body: JSON.stringify(payload),
      },
      false
    );

    setTokens({ access: data.access, refresh: data.refresh });
    return { user: data.user, profile: data.profile } satisfies AuthPayload;
  },

  requestRegisterOtp(payload: RegisterPayload) {
    return apiRequest<OtpRequestResponse>(
      '/auth/register/request-otp/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      false
    );
  },

  verifyRegisterOtp(payload: OtpVerifyPayload) {
    return apiRequest<AuthPayload>(
      '/auth/register/verify-otp/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      false
    );
  },

  requestPasswordReset(payload: PasswordResetRequestPayload) {
    return apiRequest<{ message: string }>(
      '/auth/password-reset/request/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      false
    );
  },

  confirmPasswordReset(payload: PasswordResetConfirmPayload) {
    return apiRequest<{ message: string }>(
      '/auth/password-reset/confirm/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      false
    );
  },

  me() {
    return apiRequest<AuthPayload>('/auth/me/');
  },

  updateProfile(payload: ProfileUpdatePayload) {
    return apiRequest<AuthPayload>('/auth/me/', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async logout() {
    try {
      await apiRequest('/auth/logout/', { method: 'POST' });
    } catch {
      // Token may already be expired/invalid; local session should still be cleared.
    } finally {
      clearTokens();
    }
  },
};

export const tournamentsApi = {
  async list(params?: Record<string, string>) {
    const query = params
      ? `?${new URLSearchParams(params).toString()}`
      : '';
    const payload = await apiRequest<Tournament[] | PaginatedResponse<Tournament>>(
      `/tournaments/${query}`,
      { method: 'GET' }
    );
    return normalizeArrayResponse(payload);
  },

  detail(id: string) {
    return apiRequest<Tournament>(`/tournaments/${id}/`, { method: 'GET' });
  },

  teams(id: string) {
    return apiRequest<TournamentTeam[]>(`/tournaments/${id}/teams/`, { method: 'GET' });
  },

  leaderboard(id: string) {
    return apiRequest<LeaderboardEntryApi[]>(`/tournaments/${id}/leaderboard/`, { method: 'GET' });
  },

  liveControl(id: string, matchNumber = 1) {
    return apiRequest<LiveControlData>(`/tournaments/${id}/live-control/?match_number=${matchNumber}`, { method: 'GET' });
  },

  updateLiveControl(id: string, payload: LiveControlUpdatePayload) {
    return apiRequest<{ ok: boolean; match_number: number; leaderboard: LeaderboardEntryApi[]; prize_distribution: PrizeDistributionApi | null }>(
      `/tournaments/${id}/live-control/`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  prizeDistribution(id: string) {
    return apiRequest<PrizeDistributionApi>(`/tournaments/${id}/prize-distribution/`, { method: 'GET' });
  },

  killFeed(id: string) {
    return apiRequest<KillFeedEventApi[]>(`/tournaments/${id}/kill-feed/`, { method: 'GET' });
  },

  addKillFeed(id: string, payload: KillFeedCreatePayload) {
    return apiRequest<KillFeedEventApi>(`/tournaments/${id}/kill-feed/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  ongoing() {
    return apiRequest<Tournament[]>('/tournaments/live/', { method: 'GET' });
  },

  create(payload: Partial<Tournament>) {
    return apiRequest<Tournament>('/tournaments/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  update(id: string, payload: TournamentUpdatePayload) {
    return apiRequest<Tournament>(`/tournaments/${id}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  remove(id: string) {
    return apiRequest<null>(`/tournaments/${id}/`, {
      method: 'DELETE',
    });
  },

  my() {
    return apiRequest<Tournament[]>('/tournaments/my/', { method: 'GET' });
  },
};

export const dashboardsApi = {
  siteSettings() {
    return apiRequest<PublicSiteSettings>('/dashboards/site-settings/', { method: 'GET' }, false);
  },
  player() {
    return apiRequest<PlayerDashboardData>('/dashboards/player/');
  },
  playerTournaments() {
    return apiRequest<PlayerTournamentsData>('/dashboards/player/tournaments/');
  },
  createTournamentPaymentOrder(tournamentId: string) {
    return apiRequest<CashfreeOrderResponse>(`/dashboards/player/tournaments/${tournamentId}/payment-order/`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
  markTournamentPaymentFailed(tournamentId: string, payload: { payment_transaction_id: string; reason?: string }) {
    return apiRequest<{ ok: boolean; updated: boolean }>(`/dashboards/player/tournaments/${tournamentId}/payment-fail/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  registerPlayerTournament(
    tournamentId: string,
    payload?:
      | {
          payment_method?: 'wallet' | 'cashfree' | 'free';
          payment_transaction_id?: string;
          cashfree_order_id?: string;
        }
      | undefined
  ) {
    return apiRequest<{
      detail: string;
      registration_id: string;
      approval_status: 'pending' | 'approved' | 'rejected';
      payment_status: 'pending' | 'paid' | 'refunded';
      payment_method?: 'wallet' | 'cashfree' | 'free';
      transaction_id: string | null;
      payment_reference: string | null;
      pricing?: {
        base_amount: number;
        fee_percent: number;
        fee_amount: number;
        total_amount: number;
      };
      invoice_number?: string | null;
    }>(`/dashboards/player/tournaments/${tournamentId}/register/`, {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    });
  },
  playerTeams() {
    return apiRequest<PlayerTeamsData>('/dashboards/player/teams/');
  },
  searchTeams(query?: string) {
    const params = new URLSearchParams();
    if (query?.trim()) params.set('q', query.trim());
    const suffix = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<TeamSearchResponse>(`/dashboards/player/teams/search/${suffix}`);
  },
  requestToJoinTeam(teamId: string, payload?: { in_game_name?: string; message?: string }) {
    return apiRequest<{ detail: string; join_request: PlayerTeamJoinRequest }>(
      `/dashboards/player/teams/${teamId}/join-requests/`,
      {
        method: 'POST',
        body: JSON.stringify(payload ?? {}),
      }
    );
  },
  decideTeamJoinRequest(teamId: string, joinRequestId: string, payload: { action: 'accept' | 'reject'; review_note?: string }) {
    return apiRequest<{ detail: string; team?: PlayerTeam; join_request: PlayerTeamJoinRequest }>(
      `/dashboards/player/teams/${teamId}/join-requests/${joinRequestId}/decision/`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  createPlayerTeam(payload: CreatePlayerTeamPayload) {
    return apiRequest<CreatePlayerTeamResponse>('/dashboards/player/teams/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updatePlayerTeam(teamId: string, payload: UpdatePlayerTeamPayload) {
    return apiRequest<{ detail: string; team: PlayerTeam }>(`/dashboards/player/teams/${teamId}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  searchPlayerTeammateCandidates(teamId: string, query: string) {
    const params = new URLSearchParams({ q: query }).toString();
    return apiRequest<{ results: PlayerTeammateCandidate[] }>(
      `/dashboards/player/teams/${teamId}/candidates/?${params}`
    );
  },
  sendPlayerTeamInvite(teamId: string, payload: AddPlayerTeamMemberPayload) {
    return apiRequest<SendPlayerTeamInviteResponse>(
      `/dashboards/player/teams/${teamId}/members/`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  removePlayerTeamMember(teamId: string, memberId: string) {
    return apiRequest<{ detail: string; team: PlayerTeam }>(
      `/dashboards/player/teams/${teamId}/members/${memberId}/`,
      {
        method: 'DELETE',
      }
    );
  },
  respondToPlayerTeamInvitation(invitationId: string, action: 'accept' | 'decline') {
    return apiRequest<{ detail: string; team?: PlayerTeam }>(
      `/dashboards/player/team-invitations/${invitationId}/respond/`,
      {
        method: 'POST',
        body: JSON.stringify({ action }),
      }
    );
  },
  leavePlayerTeam(teamId: string) {
    return apiRequest<{ detail: string; team_id: string }>(`/dashboards/player/teams/${teamId}/leave/`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
  transferPlayerTeamCaptain(teamId: string, teammateId: string) {
    return apiRequest<{ detail: string; team: PlayerTeam }>(
      `/dashboards/player/teams/${teamId}/transfer-captain/`,
      {
        method: 'POST',
        body: JSON.stringify({ teammate_id: teammateId }),
      }
    );
  },
  playerWallet() {
    return apiRequest<PlayerWalletData>('/dashboards/player/wallet/');
  },
  requestWithdrawal(payload: WithdrawalRequestPayload) {
    return apiRequest<{
      detail: string;
      wallet_balance: number;
      winning_balance: number;
      withdrawal: PlayerWithdrawalRecord;
      withdrawal_limits: PlayerWithdrawalLimits;
    }>('/dashboards/player/wallet/withdrawals/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  playerWithdrawals() {
    return apiRequest<{
      withdrawal_limits: PlayerWithdrawalLimits;
      withdrawals: PlayerWithdrawalRecord[];
      kyc_mode: 'full' | 'phone_only';
      kyc_enabled: boolean;
      kyc_status: string;
      kyc_verified: boolean;
      kyc_required: boolean;
      phone_otp_supported?: boolean;
      phone_verification_required: boolean;
      phone_verified: boolean;
      phone_verification_session_id?: string | null;
      admin_upi: string | null;
    }>('/dashboards/player/wallet/withdrawals/');
  },
  // KYC API
  kycStatus() {
    return apiRequest<KYCStatusResponse>('/kyc/status/');
  },
  kycVerifyPAN(pan_number: string) {
    return apiRequest<{ detail: string; kyc: KYCProfile; next_step: string }>(
      '/kyc/verify/pan/', { method: 'POST', body: JSON.stringify({ pan_number }) }
    );
  },
  kycAadhaarOTPRequest(aadhaar_number: string) {
    return apiRequest<{ detail: string; ref_id: string; kyc: KYCProfile; next_step: string }>(
      '/kyc/verify/aadhaar/otp/request/', { method: 'POST', body: JSON.stringify({ aadhaar_number }) }
    );
  },
  kycAadhaarOTPVerify(otp: string) {
    return apiRequest<{ detail: string; kyc: KYCProfile; is_verified: boolean; can_withdraw: boolean }>(
      '/kyc/verify/aadhaar/otp/verify/', { method: 'POST', body: JSON.stringify({ otp }) }
    );
  },
  // Phone OTP (KYC-off withdrawal gate)
  phoneOTPRequest(phone_number: string) {
    return apiRequest<PhoneOTPRequestResponse>(
      '/kyc/phone/otp/request/', { method: 'POST', body: JSON.stringify({ phone_number }) }
    );
  },
  phoneOTPVerify(session_id: string, otp: string) {
    return apiRequest<PhoneOTPVerifyResponse>(
      '/kyc/phone/otp/verify/', { method: 'POST', body: JSON.stringify({ session_id, otp }) }
    );
  },
  phoneVerificationStatus() {
    return apiRequest<{ verified: boolean; session: PhoneVerificationSession | null }>('/kyc/phone/status/');
  },
  createWalletTopupOrder(amount: number) {
    return apiRequest<CashfreeOrderResponse>('/dashboards/wallet/topup/create-order/', {
      method: 'POST',
      body: JSON.stringify({ amount }),
    });
  },
  verifyWalletTopup(payload: WalletTopupVerifyPayload) {
    return apiRequest<{ detail: string; wallet_balance: number; transaction_id: string; invoice_number?: string | null }>(
      '/dashboards/wallet/topup/verify/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  markWalletTopupFailed(payload: { transaction_id: string; reason?: string }) {
    return apiRequest<{ ok: boolean; updated: boolean }>('/dashboards/wallet/topup/mark-failed/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  organizer(tenantId?: string) {
    if (!tenantId) {
      return apiRequest<OrganizerDashboardData>('/dashboards/organizer/');
    }
    const query = new URLSearchParams({ tenant: tenantId }).toString();
    return apiRequest<OrganizerDashboardData>(`/dashboards/organizer/?${query}`);
  },
  organizerFinance(organizerId?: string) {
    const query = new URLSearchParams();
    if (organizerId) query.set('organizer_id', organizerId);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return apiRequest<OrganizerFinanceData>(`/dashboards/organizer/finance/${suffix}`);
  },
  initiateOrganizerPayout(payload: { tournament_id: string; team_id: string; amount?: number; upi_id?: string }) {
    return apiRequest<{ detail: string; transaction_id: string; status: 'pending' | 'success' | 'failed' }>(
      '/dashboards/organizer/payouts/initiate/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  updateOrganizerPayoutStatus(
    transactionId: string,
    payload: { status: 'success' | 'failed'; transfer_reference?: string; reason?: string }
  ) {
    return apiRequest<{ detail: string; status: 'pending' | 'success' | 'failed' }>(
      `/dashboards/organizer/payouts/${transactionId}/status/`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  admin() {
    return apiRequest<AdminDashboardData>('/dashboards/admin/');
  },
  adminObservability() {
    return apiRequest<AdminObservabilitySnapshot>('/dashboards/admin/observability/');
  },
  async adminTournaments(params?: { search?: string; status?: string; game?: string }) {
    const query = new URLSearchParams();
    if (params?.search) query.set('search', params.search);
    if (params?.status) query.set('status', params.status);
    if (params?.game) query.set('game', params.game);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    const payload = await apiRequest<{ results: Tournament[] }>(`/dashboards/admin/tournaments/${suffix}`);
    return payload.results;
  },
  async adminTenants() {
    const payload = await apiRequest<{ results: AdminTenantRecord[] }>('/dashboards/admin/tenants/');
    return payload.results;
  },
  async adminOrganizers() {
    const payload = await apiRequest<{ results: AdminOrganizerOption[] }>('/dashboards/admin/organizers/');
    return payload.results;
  },
  createAdminTenant(payload: CreateAdminTenantPayload) {
    return apiRequest<AdminTenantRecord>('/dashboards/admin/tenants/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async organizerTenants() {
    const payload = await apiRequest<{ results: OrganizerTenantRecord[] }>('/dashboards/organizer/tenants/');
    return payload.results;
  },
  updateOrganizerTenant(tenantId: string, payload: UpdateOrganizerTenantPayload) {
    return apiRequest<OrganizerTenantRecord>(`/dashboards/organizer/tenants/${tenantId}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  adminUsers(params?: { search?: string; role?: string }) {
    const query = new URLSearchParams();
    if (params?.search) query.set('search', params.search);
    if (params?.role) query.set('role', params.role);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return apiRequest<AdminUsersResponse>(`/dashboards/admin/users/${suffix}`);
  },
  updateAdminUserCaptain(userId: string, isCaptain: boolean) {
    return apiRequest<AdminCaptainAssignmentResponse>(`/dashboards/admin/users/${userId}/captain/`, {
      method: 'POST',
      body: JSON.stringify({ is_captain: isCaptain }),
    });
  },
  adminFinance(params?: { status?: string; type?: string; q?: string; date_from?: string; date_to?: string }) {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.type) query.set('type', params.type);
    if (params?.q) query.set('q', params.q);
    if (params?.date_from) query.set('date_from', params.date_from);
    if (params?.date_to) query.set('date_to', params.date_to);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return apiRequest<AdminFinanceData>(`/dashboards/admin/finance/${suffix}`);
  },
  reconcileAdminFinanceTransaction(transactionId: string, payload: { status: 'success' | 'failed'; note?: string }) {
    return apiRequest<{ detail: string; transaction: AdminFinanceTransactionRecord }>(
      `/dashboards/admin/finance/${transactionId}/reconcile/`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  adminWithdrawals(params?: { status?: string }) {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return apiRequest<AdminWithdrawalData>(`/dashboards/admin/withdrawals/${suffix}`);
  },
  adminActionWithdrawal(
    withdrawalId: string,
    payload: { status: 'approved' | 'rejected'; payout_reference?: string; reason?: string }
  ) {
    return apiRequest<{ detail: string; withdrawal: AdminWithdrawalRecord }>(
      `/dashboards/admin/withdrawals/${withdrawalId}/action/`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  adminSettings() {
    return apiRequest<AdminPlatformSettings>('/dashboards/admin/settings/');
  },
  updateAdminSettings(payload: Partial<AdminPlatformSettings>) {
    return apiRequest<AdminPlatformSettings>('/dashboards/admin/settings/', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
};

export const newsApi = {
  async list(params?: { limit?: number; q?: string; category?: string }) {
    const query = new URLSearchParams();
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.q) query.set('q', params.q);
    if (params?.category) query.set('category', params.category);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    const payload = await apiRequest<{ results: NewsPost[] }>(`/news/${suffix}`, { method: 'GET' }, false);
    return payload.results;
  },

  detail(slug: string) {
    return apiRequest<NewsPost>(`/news/${slug}/`, { method: 'GET' }, false);
  },

  async adminList(params?: { q?: string; category?: string }) {
    const query = new URLSearchParams();
    if (params?.q) query.set('q', params.q);
    if (params?.category) query.set('category', params.category);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    const payload = await apiRequest<{ results: NewsPost[] }>(`/news/admin/${suffix}`);
    return payload.results;
  },

  adminCreate(payload: NewsPostPayload) {
    return apiRequest<NewsPost>('/news/admin/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  adminUpdate(id: string, payload: Partial<NewsPostPayload>) {
    return apiRequest<NewsPost>(`/news/admin/${id}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  adminDelete(id: string) {
    return apiRequest<null>(`/news/admin/${id}/`, {
      method: 'DELETE',
    });
  },
};

export const referralsApi = {
  overview() {
    return apiRequest<ReferralsOverview>('/referrals/overview/');
  },

  seasonPass() {
    return apiRequest<{ tiers: SeasonPassTierWithClaim[] }>('/referrals/season-pass/');
  },

  claimTier(tierId: string) {
    return apiRequest<{ ok: boolean; error?: string }>('/referrals/season-pass/claim/', {
      method: 'POST',
      body: JSON.stringify({ tier_id: tierId }),
    });
  },
};

export const notificationsApi = {
  list(limit = 20) {
    return apiRequest<NotificationsResponse>(`/notifications/?limit=${limit}`);
  },

  markRead(notificationId: string) {
    return apiRequest<{ ok: boolean; updated?: number }>('/notifications/mark-read/', {
      method: 'POST',
      body: JSON.stringify({ notification_id: notificationId }),
    });
  },

  markAllRead() {
    return apiRequest<{ ok: boolean; updated?: number }>('/notifications/mark-read/', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
};

export const uploadsApi = {
  uploadImage(file: File, options?: { folder?: string }) {
    const formData = new FormData();
    formData.append('file', file);
    if (options?.folder) {
      formData.append('folder', options.folder);
    }
    return apiRequest<ImageUploadResponse>('/uploads/image/', {
      method: 'POST',
      body: formData,
    });
  },
};

export const supportApi = {
  listTickets(params?: {
    status?: SupportTicketStatus | 'all';
    category?: SupportTicketCategory | 'all';
    search?: string;
    player?: string;
    ordering?: 'created_at' | '-created_at' | 'updated_at' | '-updated_at' | 'user__username' | '-user__username';
  }) {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.category) query.set('category', params.category);
    if (params?.search) query.set('search', params.search);
    if (params?.player) query.set('player', params.player);
    if (params?.ordering) query.set('ordering', params.ordering);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return apiRequest<{ results: SupportTicketSummary[] }>(`/support/tickets/${suffix}`).then((payload) => payload.results);
  },

  createTicket(payload: SupportTicketCreatePayload) {
    return apiRequest<SupportTicketDetail>('/support/tickets/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  ticketDetail(ticketId: string) {
    return apiRequest<SupportTicketDetail>(`/support/tickets/${ticketId}/`);
  },

  addMessage(ticketId: string, payload: SupportTicketMessagePayload) {
    return apiRequest<SupportTicketDetail>(`/support/tickets/${ticketId}/messages/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  reopenTicket(ticketId: string, message?: string) {
    return apiRequest<SupportTicketDetail>(`/support/tickets/${ticketId}/reopen/`, {
      method: 'POST',
      body: JSON.stringify({ message: message ?? '' }),
    });
  },

  manageTicket(ticketId: string, payload: SupportTicketManagePayload) {
    return apiRequest<SupportTicketDetail>(`/support/tickets/${ticketId}/manage/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  uploadAttachment(file: File) {
    const formData = new FormData();
    formData.append('file', file);
    return apiRequest<SupportAttachmentUploadResponse>('/support/attachments/upload/', {
      method: 'POST',
      body: formData,
    });
  },
};

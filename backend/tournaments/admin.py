from django.contrib import admin

from .models import (
    EmailEventLog,
    Match,
    MatchResult,
    Notification,
    PaymentInvoice,
    PrizeDistribution,
    PrizeDistributionEntry,
    Registration,
    Team,
    TeamJoinInvitation,
    TeamJoinRequest,
    TeamMember,
    Tenant,
    Tournament,
    Transaction,
    WithdrawalAuditLog,
    WithdrawalRequest,
)

admin.site.register(Tenant)
admin.site.register(Tournament)
admin.site.register(Team)
admin.site.register(TeamMember)
admin.site.register(TeamJoinInvitation)
admin.site.register(TeamJoinRequest)
admin.site.register(Registration)
admin.site.register(Match)
admin.site.register(MatchResult)
admin.site.register(Notification)
admin.site.register(Transaction)
admin.site.register(PaymentInvoice)
admin.site.register(PrizeDistribution)
admin.site.register(PrizeDistributionEntry)
admin.site.register(WithdrawalRequest)
admin.site.register(WithdrawalAuditLog)
admin.site.register(EmailEventLog)

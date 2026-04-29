from django.contrib.postgres.indexes import GinIndex
from django.db import migrations, models


class Migration(migrations.Migration):
    """
    Query-driven index pass for high-traffic tournament workflows.

    Focus areas:
    - Tournament discovery/listing and organizer dashboards
    - Registration + leaderboard joins
    - Wallet history / transaction admin filters
    - Withdrawal lifecycle and payout webhooks
    - Team invitation / join-request inbox flows
    """

    dependencies = [
        ("tournaments", "0011_performance_indexes"),
    ]

    operations = [
        # 0011 introduced this with a non-existent status value ("live").
        migrations.RemoveIndex(
            model_name="tournament",
            name="tournament_live_start_idx",
        ),
        migrations.AddIndex(
            model_name="tournament",
            index=models.Index(
                fields=["start_date"],
                condition=models.Q(status="ongoing"),
                name="tour_ongoing_start_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="tournament",
            index=models.Index(
                fields=["status", "-created_at"],
                name="tour_status_time_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="tournament",
            index=models.Index(
                fields=["organizer", "status", "-created_at"],
                name="tour_org_status_time_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="tournament",
            index=models.Index(
                fields=["tenant", "status", "-created_at"],
                name="tour_tenant_stat_time_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="team",
            index=models.Index(
                fields=["name"],
                name="team_name_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="registration",
            index=models.Index(
                fields=["tournament", "approval_status", "payment_status"],
                name="reg_tour_appr_pay_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="registration",
            index=models.Index(
                fields=["team", "-registered_at"],
                name="reg_team_time_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="killfeedevent",
            index=models.Index(
                fields=["tournament", "-created_at"],
                name="killfeed_tour_time_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="transaction",
            index=models.Index(
                fields=["status", "type", "-created_at"],
                name="tx_status_type_time_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="transaction",
            index=models.Index(
                fields=["user", "status", "type", "-created_at"],
                name="tx_user_stat_type_time_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="transaction",
            index=models.Index(
                fields=["-created_at"],
                condition=models.Q(status="pending"),
                name="tx_pending_time_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="transaction",
            index=GinIndex(
                fields=["metadata"],
                name="tx_metadata_gin_idx",
                opclasses=["jsonb_path_ops"],
            ),
        ),
        migrations.AddIndex(
            model_name="paymentinvoice",
            index=models.Index(
                fields=["user", "-created_at"],
                name="payinv_user_time_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="paymentinvoice",
            index=models.Index(
                fields=["payment_status", "-created_at"],
                name="payinv_status_time_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="paymentinvoice",
            index=models.Index(
                fields=["email_status", "-created_at"],
                name="payinv_email_time_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="paymentinvoice",
            index=models.Index(
                fields=["cashfree_order_id"],
                name="payinv_orderid_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="paymentinvoice",
            index=models.Index(
                fields=["cf_payment_id"],
                name="payinv_cfpayid_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="prizedistribution",
            index=models.Index(
                fields=["tournament", "-created_at"],
                name="prize_tour_time_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="prizedistributionentry",
            index=models.Index(
                fields=["distribution", "position", "created_at"],
                name="prize_entry_dist_pos_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="withdrawalrequest",
            index=models.Index(
                fields=["user", "status", "-requested_at"],
                name="wdr_user_status_time_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="withdrawalrequest",
            index=models.Index(
                fields=["status", "-requested_at"],
                name="wdr_status_time_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="withdrawalrequest",
            index=GinIndex(
                fields=["metadata"],
                name="wdr_metadata_gin_idx",
                opclasses=["jsonb_path_ops"],
            ),
        ),
        migrations.AddIndex(
            model_name="teamjoininvitation",
            index=models.Index(
                fields=["invited_user", "status", "-created_at"],
                name="tji_user_status_time_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="teamjoininvitation",
            index=models.Index(
                fields=["team", "status", "-created_at"],
                name="tji_team_status_time_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="teamjoinrequest",
            index=models.Index(
                fields=["player", "status", "-created_at"],
                name="tjr_player_stat_time_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="teamjoinrequest",
            index=models.Index(
                fields=["team", "status", "-created_at"],
                name="tjr_team_status_time_idx",
            ),
        ),
    ]

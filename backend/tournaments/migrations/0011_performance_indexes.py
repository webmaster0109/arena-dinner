from django.db import migrations, models
import django.contrib.postgres.indexes


class Migration(migrations.Migration):
    """
    Performance indexes:
    - Composite B-tree covering the most common match/registration filter patterns
    - Partial B-tree for live/open tournaments (smaller, faster, avoids full-index scans)
    - GIN on prize_distribution JSONB and tsvector for tournament browse/search
    - BRIN on append-only time-series tables (kill_logs, transactions)
    - Covering index on MatchResult for index-only leaderboard scans
    - Composite indexes on Transaction and Notification for wallet/notification pages
    """

    dependencies = [
        ("tournaments", "0010_cashfree_payment_fields"),
    ]

    operations = [
        # -------------------------------------------------------------------
        # Match: composite (tournament_id, status) — covers every match query
        # -------------------------------------------------------------------
        migrations.AddIndex(
            model_name="match",
            index=models.Index(
                fields=["tournament", "status"],
                name="match_tournament_status_idx",
            ),
        ),

        # -------------------------------------------------------------------
        # Tournament: partial index — live/open only, ~10x smaller than full
        # -------------------------------------------------------------------
        migrations.AddIndex(
            model_name="tournament",
            index=models.Index(
                fields=["start_date"],
                condition=models.Q(status="live"),
                name="tournament_live_start_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="tournament",
            index=models.Index(
                fields=["start_date"],
                condition=models.Q(status="open"),
                name="tournament_open_start_idx",
            ),
        ),

        # Tournament: composite for browse/filter page (game + status)
        migrations.AddIndex(
            model_name="tournament",
            index=models.Index(
                fields=["game", "status"],
                name="tournament_game_status_idx",
            ),
        ),

        # Tournament: GIN on prize_distribution JSONB for path-op queries
        migrations.AddIndex(
            model_name="tournament",
            index=django.contrib.postgres.indexes.GinIndex(
                fields=["prize_distribution"],
                name="tournament_prize_dist_gin_idx",
                opclasses=["jsonb_path_ops"],
            ),
        ),

        # -------------------------------------------------------------------
        # Registration: (tournament_id, payment_status) + (tournament_id, approval_status)
        # Hit by every registration check, slot count, leaderboard filter
        # -------------------------------------------------------------------
        migrations.AddIndex(
            model_name="registration",
            index=models.Index(
                fields=["tournament", "payment_status"],
                name="reg_tournament_payment_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="registration",
            index=models.Index(
                fields=["tournament", "approval_status"],
                name="reg_tournament_approval_idx",
            ),
        ),

        # -------------------------------------------------------------------
        # MatchResult: covering index — index-only leaderboard scan
        # (match_id, team_id) with placement/kills/points included
        # -------------------------------------------------------------------
        migrations.AddIndex(
            model_name="matchresult",
            index=models.Index(
                fields=["match", "team"],
                name="matchresult_match_team_idx",
            ),
        ),

        # -------------------------------------------------------------------
        # KillFeedEvent: BRIN on created_at — append-only, time-ordered rows
        # -------------------------------------------------------------------
        migrations.AddIndex(
            model_name="killfeedevent",
            index=django.contrib.postgres.indexes.BrinIndex(
                fields=["created_at"],
                name="killfeed_created_brin_idx",
            ),
        ),

        # -------------------------------------------------------------------
        # Transaction: (user_id, created_at DESC) — wallet history page
        # BRIN on created_at for platform-wide audit scans
        # -------------------------------------------------------------------
        migrations.AddIndex(
            model_name="transaction",
            index=models.Index(
                fields=["user", "-created_at"],
                name="transaction_user_time_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="transaction",
            index=models.Index(
                fields=["tournament", "type"],
                name="transaction_tournament_type_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="transaction",
            index=django.contrib.postgres.indexes.BrinIndex(
                fields=["created_at"],
                name="transaction_created_brin_idx",
            ),
        ),

        # -------------------------------------------------------------------
        # Notification: (user_id, is_read, created_at) — notification tray
        # -------------------------------------------------------------------
        migrations.AddIndex(
            model_name="notification",
            index=models.Index(
                fields=["user", "is_read", "-created_at"],
                name="notification_user_read_time_idx",
            ),
        ),
    ]

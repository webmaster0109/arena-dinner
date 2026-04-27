"""
Read-replica router.

Analytics/reporting queries (admin dashboards, leaderboard, finance) are
routed to the replica when DB_REPLICA_HOST is configured. All writes and
transaction-sensitive reads stay on the primary.

Set DB_REPLICA_HOST in the environment to enable. When unset the router
is a no-op and all traffic goes to the default database.
"""

import os

# Apps whose read queries may safely go to the replica.
_REPLICA_READ_APPS = frozenset(
    [
        "tournaments",
        "dashboards",
        "news",
        "referrals",
    ]
)

# Model-level overrides: always use primary regardless of app.
_PRIMARY_ONLY_MODELS = frozenset(
    [
        "transaction",
        "registration",
        "withdrawalrequest",
        "kycprofile",
    ]
)


class ReplicaRouter:
    """Route read queries for analytics apps to the replica when available."""

    _replica_available: bool | None = None

    @classmethod
    def _has_replica(cls) -> bool:
        if cls._replica_available is None:
            cls._replica_available = bool(os.getenv("DB_REPLICA_HOST"))
        return cls._replica_available

    def db_for_read(self, model, **hints):
        if not self._has_replica():
            return None
        if model._meta.app_label not in _REPLICA_READ_APPS:
            return None
        if model._meta.model_name in _PRIMARY_ONLY_MODELS:
            return None
        return "replica"

    def db_for_write(self, model, **hints):
        return "default"

    def allow_relation(self, obj1, obj2, **hints):
        # Allow relations between objects on the same database family.
        db_set = {"default", "replica"}
        if obj1._state.db in db_set and obj2._state.db in db_set:
            return True
        return None

    def allow_migrate(self, db, app_label, model_name=None, **hints):
        # Migrations only run on the primary.
        return db == "default"

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings

from referrals.models import (
    Referral,
    ReferralCode,
    SeasonPassClaim,
    apply_referral_code,
    finalize_referral_for_user_signup,
)
from referrals.services import ReferralValidationError, has_referral_cycle


class ReferralGraphValidationTests(TestCase):
    def _create_user(self, handle: str):
        User = get_user_model()
        return User.objects.create_user(
            email=f"{handle}@example.com",
            username=handle,
            password="StrongPass123!",
        )

    def test_blocks_self_referral(self):
        user = self._create_user("self_ref_player")
        code = ReferralCode.get_or_create_for_user(user)

        with self.assertRaisesMessage(ReferralValidationError, "Self-referral is not allowed."):
            apply_referral_code(user, code.code)

        self.assertEqual(Referral.objects.count(), 0)

    def test_blocks_referral_cycle(self):
        user_a = self._create_user("player_a")
        user_b = self._create_user("player_b")
        user_c = self._create_user("player_c")

        code_a = ReferralCode.get_or_create_for_user(user_a)
        code_b = ReferralCode.get_or_create_for_user(user_b)
        code_c = ReferralCode.get_or_create_for_user(user_c)

        apply_referral_code(user_b, code_a.code)  # A -> B
        apply_referral_code(user_c, code_b.code)  # B -> C

        self.assertTrue(has_referral_cycle(referrer=user_c, referred=user_a))
        with self.assertRaisesMessage(ReferralValidationError, "Referral cycle detected."):
            apply_referral_code(user_a, code_c.code)  # C -> A would close cycle

        self.assertEqual(Referral.objects.count(), 2)

    def test_allows_valid_referral_chain(self):
        referrer = self._create_user("root_referrer")
        referee = self._create_user("leaf_referee")
        code = ReferralCode.get_or_create_for_user(referrer)

        referral = apply_referral_code(referee, code.code)
        self.assertIsNotNone(referral)
        self.assertEqual(referral.referrer_id, referrer.id)
        self.assertEqual(referral.referee_id, referee.id)
        self.assertFalse(has_referral_cycle(referrer=referrer, referred=referee))

    @override_settings(REFERRAL_MAX_PER_IP_24H=1)
    def test_blocks_referral_velocity_for_same_ip(self):
        referrer = self._create_user("velocity_referrer")
        referee_one = self._create_user("velocity_referee_one")
        referee_two = self._create_user("velocity_referee_two")
        code = ReferralCode.get_or_create_for_user(referrer)

        apply_referral_code(referee_one, code.code, source_ip="198.51.100.7")
        with self.assertRaisesMessage(ReferralValidationError, "Too many referrals from this IP. Try again later."):
            apply_referral_code(referee_two, code.code, source_ip="198.51.100.7")


class ReferralMilestoneRewardTests(TestCase):
    def _create_user(self, handle: str, phone: str | None = None):
        User = get_user_model()
        return User.objects.create_user(
            email=f"{handle}@example.com",
            username=handle,
            password="StrongPass123!",
            phone_number=phone,
        )

    def _invite_and_finalize(self, *, referrer, handle: str, phone: str):
        referee = self._create_user(handle, phone=phone)
        code = ReferralCode.get_or_create_for_user(referrer)
        referral = apply_referral_code(referee, code.code)
        self.assertIsNotNone(referral)
        finalize_referral_for_user_signup(referee)
        return Referral.objects.get(referee=referee)

    def test_step_by_step_milestones_reset_counter(self):
        referrer = self._create_user("milestone_referrer")

        for idx in range(3):
            self._invite_and_finalize(
                referrer=referrer,
                handle=f"rookie_{idx}",
                phone=f"90000000{idx:02d}",
            )

        self.assertEqual(SeasonPassClaim.objects.filter(user=referrer).count(), 1)
        first_claim = SeasonPassClaim.objects.filter(user=referrer).order_by("tier__tier_number").first()
        assert first_claim is not None
        self.assertEqual(first_claim.tier.tier_number, 1)
        self.assertEqual(first_claim.reward_amount, 1500)
        self.assertEqual(
            Referral.objects.filter(
                referrer=referrer,
                status=Referral.Status.CONFIRMED,
                milestone_claim__isnull=True,
            ).count(),
            0,
        )

        for idx in range(5):
            self._invite_and_finalize(
                referrer=referrer,
                handle=f"amateur_{idx}",
                phone=f"90100000{idx:02d}",
            )

        claims = SeasonPassClaim.objects.filter(user=referrer).order_by("tier__tier_number")
        self.assertEqual(claims.count(), 2)
        second_claim = claims.last()
        assert second_claim is not None
        self.assertEqual(second_claim.tier.tier_number, 2)
        self.assertEqual(second_claim.reward_amount, 2500)

        code = ReferralCode.get_or_create_for_user(referrer)
        self.assertEqual(code.total_rewards_earned, 4000)

        referrer.refresh_from_db()
        self.assertEqual(referrer.deposit_balance, 4000)
        self.assertEqual(referrer.wallet_balance, 4000)

    def test_duplicate_phone_signup_marked_invalid(self):
        referrer = self._create_user("phone_referrer")

        first = self._invite_and_finalize(
            referrer=referrer,
            handle="first_unique_ref",
            phone="9887766554",
        )
        self.assertEqual(first.status, Referral.Status.CONFIRMED)

        second = self._invite_and_finalize(
            referrer=referrer,
            handle="second_duplicate_ref",
            phone="9887766554",
        )
        self.assertEqual(second.status, Referral.Status.INVALID)
        self.assertIn(second.invalid_reason, {"duplicate_phone", "duplicate_identity"})

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings

from referrals.models import Referral, ReferralCode, apply_referral_code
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

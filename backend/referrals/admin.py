from django.contrib import admin

from .models import Referral, ReferralCode, SeasonPassClaim, SeasonPassTier

admin.site.register(ReferralCode)
admin.site.register(Referral)
admin.site.register(SeasonPassTier)
admin.site.register(SeasonPassClaim)

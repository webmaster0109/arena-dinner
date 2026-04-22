from django.urls import path

from .views import (
    AdminKYCDetailView,
    AdminKYCListView,
    AdminKYCUserView,
    KYCAadhaarOTPRequestView,
    KYCAadhaarOTPVerifyView,
    KYCStatusView,
    KYCVerifyPANView,
    PhoneOTPRequestView,
    PhoneOTPVerifyView,
    PhoneVerificationStatusView,
)

urlpatterns = [
    # Player KYC (PAN + Aadhaar — used when kyc_enabled=True)
    path("status/", KYCStatusView.as_view(), name="kyc-status"),
    path("verify/pan/", KYCVerifyPANView.as_view(), name="kyc-verify-pan"),
    path("verify/aadhaar/otp/request/", KYCAadhaarOTPRequestView.as_view(), name="kyc-aadhaar-otp-request"),
    path("verify/aadhaar/otp/verify/", KYCAadhaarOTPVerifyView.as_view(), name="kyc-aadhaar-otp-verify"),

    # Phone OTP verification (used when kyc_enabled=False, before withdrawal)
    path("phone/otp/request/", PhoneOTPRequestView.as_view(), name="kyc-phone-otp-request"),
    path("phone/otp/verify/", PhoneOTPVerifyView.as_view(), name="kyc-phone-otp-verify"),
    path("phone/status/", PhoneVerificationStatusView.as_view(), name="kyc-phone-status"),

    # Admin KYC management
    path("admin/list/", AdminKYCListView.as_view(), name="kyc-admin-list"),
    path("admin/<str:kyc_id>/", AdminKYCDetailView.as_view(), name="kyc-admin-detail"),
    path("admin/user/<str:user_id>/", AdminKYCUserView.as_view(), name="kyc-admin-user"),
]

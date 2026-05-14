from django.urls import path

from .views import (
    DiscordAuthView,
    DiscordConnectView,
    FacebookAuthView,
    FacebookConnectView,
    GoogleConnectView,
    GoogleAuthView,
    LoginView,
    LogoutView,
    MeView,
    PasswordResetConfirmView,
    PasswordResetRequestView,
    RefreshView,
    RegisterRequestOtpView,
    RegisterVerifyOtpView,
    RegisterView,
)

urlpatterns = [
    path("register/", RegisterView.as_view(), name="auth-register"),
    path("register/request-otp/", RegisterRequestOtpView.as_view(), name="auth-register-request-otp"),
    path("register/verify-otp/", RegisterVerifyOtpView.as_view(), name="auth-register-verify-otp"),
    path("login/", LoginView.as_view(), name="auth-login"),
    path("google/", GoogleAuthView.as_view(), name="auth-google"),
    path("google/connect/", GoogleConnectView.as_view(), name="auth-google-connect"),
    path("facebook/", FacebookAuthView.as_view(), name="auth-facebook"),
    path("facebook/connect/", FacebookConnectView.as_view(), name="auth-facebook-connect"),
    path("discord/", DiscordAuthView.as_view(), name="auth-discord"),
    path("discord/connect/", DiscordConnectView.as_view(), name="auth-discord-connect"),
    path("refresh/", RefreshView.as_view(), name="auth-refresh"),
    path("password-reset/request/", PasswordResetRequestView.as_view(), name="auth-password-reset-request"),
    path("password-reset/confirm/", PasswordResetConfirmView.as_view(), name="auth-password-reset-confirm"),
    path("me/", MeView.as_view(), name="auth-me"),
    path("logout/", LogoutView.as_view(), name="auth-logout"),
]

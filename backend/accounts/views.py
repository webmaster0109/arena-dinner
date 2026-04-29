from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from django.conf import settings
from config.rate_limits import hit_rate_limit, reject_response_for_rule

from .security import get_client_ip
from .serializers import (
    GoogleAuthSerializer,
    LoginSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    ProfileSerializer,
    ProfileUpdateSerializer,
    RegisterOtpRequestSerializer,
    RegisterOtpVerifySerializer,
    RegisterSerializer,
)


class RegisterView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        ip = get_client_ip(request) or "unknown"
        allowed, retry_after = hit_rate_limit("register", ip)
        if not allowed:
            return reject_response_for_rule("register", retry_after)

        serializer = RegisterSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        return Response(
            {
                "message": "Account created successfully.",
                "user": {"id": str(user.id), "email": user.email},
                "profile": ProfileSerializer(user).data,
            },
            status=status.HTTP_201_CREATED,
        )


class RegisterRequestOtpView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        otp_target = str(request.data.get("phone_number") or "").strip()
        if not otp_target:
            otp_target = str(request.data.get("email") or "").strip().lower()
        allowed, retry_after = hit_rate_limit("otp_send", otp_target or "unknown")
        if not allowed:
            return reject_response_for_rule("otp_send", retry_after)

        serializer = RegisterOtpRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(
            {
                "message": "OTP sent successfully. Verify OTP to activate your account.",
                "expires_in_minutes": settings.REGISTRATION_OTP_EXPIRY_MINUTES,
            },
            status=status.HTTP_200_OK,
        )


class RegisterVerifyOtpView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        otp_session = str(request.data.get("email") or "").strip().lower()
        allowed, retry_after = hit_rate_limit("otp_verify", otp_session or "unknown")
        if not allowed:
            return reject_response_for_rule("otp_verify", retry_after)

        serializer = RegisterOtpVerifySerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        return Response(
            {
                "message": "Account verified and created successfully.",
                "user": {"id": str(user.id), "email": user.email},
                "profile": ProfileSerializer(user).data,
            },
            status=status.HTTP_201_CREATED,
        )


class PasswordResetRequestView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response({"message": "If this email exists, a reset link has been sent."})


class PasswordResetConfirmView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response({"message": "Password reset successful."})


class LoginView(TokenObtainPairView):
    serializer_class = LoginSerializer

    def post(self, request, *args, **kwargs):
        login_identifier = str(request.data.get("email") or request.data.get("username") or "").strip().lower()
        if not login_identifier:
            login_identifier = get_client_ip(request) or "unknown"
        allowed, retry_after = hit_rate_limit("login", login_identifier)
        if not allowed:
            return reject_response_for_rule("login", retry_after)
        return super().post(request, *args, **kwargs)


class GoogleAuthView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        serializer = GoogleAuthSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        payload = serializer.save()
        return Response(payload, status=status.HTTP_200_OK)


class RefreshView(TokenRefreshView):
    permission_classes = [permissions.AllowAny]


class MeView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response(
            {
                "user": {"id": str(request.user.id), "email": request.user.email},
                "profile": ProfileSerializer(request.user).data,
            }
        )

    def patch(self, request):
        serializer = ProfileUpdateSerializer(request.user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(
            {
                "user": {"id": str(request.user.id), "email": request.user.email},
                "profile": ProfileSerializer(request.user).data,
            }
        )


class LogoutView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, _request):
        return Response(status=status.HTTP_204_NO_CONTENT)

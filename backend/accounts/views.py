from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from django.conf import settings
from config.rate_limits import hit_rate_limit, reject_response_for_rule

from .auth_cookies import clear_auth_cookies, set_auth_cookies
from .security import get_client_ip
from .serializers import (
    DiscordAuthSerializer,
    DiscordConnectSerializer,
    DiscordDisconnectSerializer,
    FacebookAuthSerializer,
    FacebookConnectSerializer,
    FacebookDisconnectSerializer,
    GoogleConnectSerializer,
    GoogleDisconnectSerializer,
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


def _cookie_auth_response(payload: dict, *, status_code=status.HTTP_200_OK) -> Response:
    data = dict(payload)
    access = data.pop("access", None)
    refresh = data.pop("refresh", None)
    response = Response(data, status=status_code)
    if access:
        set_auth_cookies(response, access=access, refresh=refresh)
    return response


class RegisterView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        ip = get_client_ip(request) or "unknown"
        allowed, retry_after = hit_rate_limit("register", ip)
        if not allowed:
            return reject_response_for_rule("register", retry_after)

        serializer = RegisterSerializer(data=request.data, context={"request": request})
        if not serializer.is_valid():
            errors = serializer.errors
            detail = errors.get("detail") if isinstance(errors, dict) else None
            if isinstance(detail, list) and detail:
                return Response({"detail": str(detail[0])}, status=status.HTTP_400_BAD_REQUEST)
            return Response(errors, status=status.HTTP_400_BAD_REQUEST)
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
        response = super().post(request, *args, **kwargs)
        if response.status_code >= 400:
            return response
        return _cookie_auth_response(response.data, status_code=response.status_code)


class GoogleAuthView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        serializer = GoogleAuthSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        payload = serializer.save()
        return _cookie_auth_response(payload)


class GoogleConnectView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        serializer = GoogleConnectSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        payload = serializer.save()
        return Response(payload, status=status.HTTP_200_OK)

    def delete(self, request):
        serializer = GoogleDisconnectSerializer(data={}, context={"request": request})
        serializer.is_valid(raise_exception=True)
        payload = serializer.save()
        return Response(payload, status=status.HTTP_200_OK)


class FacebookAuthView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        serializer = FacebookAuthSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        payload = serializer.save()
        return _cookie_auth_response(payload)


class FacebookConnectView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        serializer = FacebookConnectSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        payload = serializer.save()
        return Response(payload, status=status.HTTP_200_OK)

    def delete(self, request):
        serializer = FacebookDisconnectSerializer(data={}, context={"request": request})
        serializer.is_valid(raise_exception=True)
        payload = serializer.save()
        return Response(payload, status=status.HTTP_200_OK)


class DiscordAuthView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        serializer = DiscordAuthSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        payload = serializer.save()
        return _cookie_auth_response(payload)


class DiscordConnectView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        serializer = DiscordConnectSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        payload = serializer.save()
        return Response(payload, status=status.HTTP_200_OK)

    def delete(self, request):
        serializer = DiscordDisconnectSerializer(data={}, context={"request": request})
        serializer.is_valid(raise_exception=True)
        payload = serializer.save()
        return Response(payload, status=status.HTTP_200_OK)


class RefreshView(TokenRefreshView):
    permission_classes = [permissions.AllowAny]

    def post(self, request, *args, **kwargs):
        data = request.data.copy()
        if not data.get("refresh"):
            refresh_cookie = request.COOKIES.get(settings.JWT_REFRESH_COOKIE_NAME)
            if refresh_cookie:
                data["refresh"] = refresh_cookie

        serializer = self.get_serializer(data=data)
        try:
            serializer.is_valid(raise_exception=True)
        except TokenError as exc:
            raise InvalidToken(exc.args[0]) from exc

        response = _cookie_auth_response(serializer.validated_data)
        response.data = {"detail": "Session refreshed."}
        return response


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
    permission_classes = [permissions.AllowAny]

    def post(self, _request):
        response = Response(status=status.HTTP_204_NO_CONTENT)
        clear_auth_cookies(response)
        return response

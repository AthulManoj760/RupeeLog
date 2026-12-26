from django.conf import settings
from rest_framework import authentication, exceptions
from rest_framework.authtoken.models import Token


class BearerTokenAuthentication(authentication.TokenAuthentication):
    """Accept both `Authorization: Bearer <token>` and `Authorization: Token <token>`."""

    keyword = "Bearer"

    def authenticate(self, request):
        auth = authentication.get_authorization_header(request).split()
        if not auth:
            return None
        prefix = auth[0].decode("utf-8", errors="ignore").lower()
        if prefix not in ("bearer", "token"):
            return None
        if len(auth) != 2:
            raise exceptions.AuthenticationFailed("Invalid Authorization header.")
        token_key = auth[1].decode("utf-8", errors="ignore")
        try:
            token = Token.objects.select_related("user").get(key=token_key)
        except Token.DoesNotExist as exc:
            raise exceptions.AuthenticationFailed("Invalid or expired token.") from exc
        if not token.user.is_active:
            raise exceptions.AuthenticationFailed("User account is disabled.")
        return (token.user, token)


def verify_google_id_token(id_token: str) -> dict:
    """Verify a Google Sign-In ID token when `google-auth` and GOOGLE_CLIENT_ID are configured."""
    if not settings.GOOGLE_CLIENT_ID:
        raise ValueError("GOOGLE_CLIENT_ID is not configured on the server.")
    from google.auth.transport import requests as google_requests
    from google.oauth2 import id_token as google_id_token

    return google_id_token.verify_oauth2_token(
        id_token,
        google_requests.Request(),
        settings.GOOGLE_CLIENT_ID,
    )

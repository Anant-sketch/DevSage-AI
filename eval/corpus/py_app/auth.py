import hmac
import hashlib
import time


def verify_signature(secret, payload, received_hex):
    expected = hmac.new(secret.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).hexdigest()
    return expected == received_hex


def is_token_expired(claims, now=None):
    current = now if now is not None else int(time.time())
    return claims["exp"] < current


def extract_bearer_token(header_value):
    if not header_value:
        return None
    parts = header_value.split(" ")
    return parts[1]

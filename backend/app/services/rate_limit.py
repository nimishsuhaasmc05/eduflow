from collections import deque
import math
import threading
import time
from typing import Callable, Dict, Tuple
from fastapi import HTTPException, Request, status

from app.core.config import settings


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter."""

    def __init__(self, max_buckets: int = 1000) -> None:
        self._lock = threading.Lock()
        self._buckets: Dict[str, deque[float]] = {}
        self._max_buckets = max_buckets

    def check(self, key: str, limit: int, window_seconds: int) -> Tuple[bool, int]:
        """
        Check if `key` is within `limit` requests per `window_seconds`.
        Returns (allowed, retry_after_seconds).
        """
        if limit <= 0 or window_seconds <= 0:
            return True, 0

        now = time.monotonic()
        cutoff = now - window_seconds

        with self._lock:
            if len(self._buckets) > self._max_buckets:
                stale_keys = []
                for k, b in self._buckets.items():
                    if k == key:
                        continue
                    while b and b[0] <= cutoff:
                        b.popleft()
                    if not b:
                        stale_keys.append(k)
                for k in stale_keys:
                    del self._buckets[k]

            bucket = self._buckets.setdefault(key, deque())
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()

            if len(bucket) >= limit:
                oldest = bucket[0]
                retry_after = max(1, math.ceil((oldest + window_seconds) - now))
                return False, retry_after

            bucket.append(now)
            return True, 0

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


rate_limiter = SlidingWindowRateLimiter()


def _extract_client_ip(request: Request) -> str:
    client_host = request.client.host if (request.client and request.client.host) else None
    if not client_host:
        return "unknown"

    trusted_proxies = set(getattr(settings, "TRUSTED_PROXY_IPS", []) or [])
    if client_host in trusted_proxies:
        forwarded_for = request.headers.get("x-forwarded-for")
        if forwarded_for:
            hops = [hop.strip() for hop in forwarded_for.split(",") if hop.strip()]
            for hop in reversed(hops):
                if hop not in trusted_proxies:
                    return hop
            if hops:
                return hops[0]

    return client_host


def rate_limit_dependency(scope: str, limit_attr: str, window_attr: str) -> Callable[[Request], None]:
    """Create a FastAPI dependency that enforces sliding-window rate limits per client IP and scope."""

    def _enforce_rate_limit(request: Request) -> None:
        if not settings.RATE_LIMIT_ENABLED:
            return

        limit = int(getattr(settings, limit_attr, 30))
        window_seconds = int(getattr(settings, window_attr, 60))
        client_ip = _extract_client_ip(request)
        key = f"{scope}:{client_ip}"

        allowed, retry_after = rate_limiter.check(key=key, limit=limit, window_seconds=window_seconds)
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many requests. Please try again later.",
                headers={"Retry-After": str(retry_after)},
            )

    return _enforce_rate_limit

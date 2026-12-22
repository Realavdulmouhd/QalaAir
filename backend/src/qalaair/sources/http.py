"""HTTP access with bounded retries. Used by every connector."""

import xml.etree.ElementTree as ET  # noqa: S405 - parses S3 listings from fixed public buckets

import httpx
import structlog
from tenacity import (
    retry,
    retry_if_exception,
    stop_after_attempt,
    wait_exponential_jitter,
)

from qalaair.config import get_settings

log = structlog.get_logger()

S3_NS = {"s3": "http://s3.amazonaws.com/doc/2006-03-01/"}
USER_AGENT = "qalaair-ingest/0.1 (+environmental research)"


class NotFound(Exception):
    """The server refused or does not have the object. Not retried."""


def _retryable(exc: BaseException) -> bool:
    if isinstance(exc, httpx.TransportError):
        return True
    if isinstance(exc, httpx.HTTPStatusError):
        return exc.response.status_code in (408, 425, 429, 500, 502, 503, 504)
    return False


def make_client() -> httpx.Client:
    s = get_settings()
    return httpx.Client(
        timeout=s.http_timeout_s,
        headers={"User-Agent": USER_AGENT},
        follow_redirects=True,
        limits=httpx.Limits(max_connections=s.http_concurrency * 2),
    )


@retry(
    retry=retry_if_exception(_retryable),
    stop=stop_after_attempt(5),
    wait=wait_exponential_jitter(initial=1, max=30),
    reraise=True,
)
def get_bytes(client: httpx.Client, url: str) -> bytes:
    r = client.get(url)
    if r.status_code in (403, 404):  # S3 answers 403 for missing keys on some buckets
        raise NotFound(url)
    r.raise_for_status()
    return r.content


def s3_list(client: httpx.Client, base: str, prefix: str, delimiter: str | None = None):
    """Yield (key, size, last_modified) or ('prefix', CommonPrefix) from a public S3 listing."""
    token = None
    while True:
        params = {"list-type": "2", "prefix": prefix}
        if delimiter:
            params["delimiter"] = delimiter
        if token:
            params["continuation-token"] = token
        body = get_bytes(client, str(httpx.URL(base + "/", params=params)))
        root = ET.fromstring(body)  # noqa: S314 - trusted AWS endpoint, no DTDs
        for c in root.findall("s3:Contents", S3_NS):
            yield (
                c.findtext("s3:Key", namespaces=S3_NS),
                int(c.findtext("s3:Size", "0", S3_NS)),
                c.findtext("s3:LastModified", namespaces=S3_NS),
            )
        for p in root.findall("s3:CommonPrefixes", S3_NS):
            yield ("prefix", p.findtext("s3:Prefix", namespaces=S3_NS), None)
        if root.findtext("s3:IsTruncated", namespaces=S3_NS) != "true":
            return
        token = root.findtext("s3:NextContinuationToken", namespaces=S3_NS)

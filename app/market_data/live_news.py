import html
import re
import threading
import time
import urllib.request
import xml.etree.ElementTree as ET
from typing import Dict, List, Optional

_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

RSS_FEEDS: List[Dict[str, str]] = [
    {"source": "Yahoo Finance", "category": "Markets", "url": "https://feeds.finance.yahoo.com/rss/2.0/headline?s=GC=F,CL=F,EURUSD=X,GBPUSD=X,JPY=X&region=US&lang=en-US"},
    {"source": "FXStreet", "category": "Forex", "url": "https://www.fxstreet.com/rss/news"},
    {"source": "Investing.com", "category": "Commodities", "url": "https://www.investing.com/rss/news_11.rss"},
]


def _clean_text(raw: str) -> str:
    txt = html.unescape(raw or "")
    txt = re.sub(r"<[^>]+>", " ", txt)
    txt = re.sub(r"\s+", " ", txt).strip()
    return txt


class LiveNewsService:
    """
    Zero-API-key live trading news aggregator with short TTL caching.
    Reads public RSS feeds for Forex, Gold/Silver, Crude Oil, and macro markets.
    """

    def __init__(self, cache_ttl_sec: float = 180.0, http_timeout: float = 5.0):
        self.cache_ttl_sec = cache_ttl_sec
        self.http_timeout = http_timeout
        self._lock = threading.Lock()
        self._cache: List[dict] = []
        self._fetched_at: float = 0.0

    def _fetch_xml(self, url: str) -> bytes:
        req = urllib.request.Request(
            url,
            headers={"User-Agent": _USER_AGENT, "Accept": "application/rss+xml, application/xml, text/xml"},
        )
        with urllib.request.urlopen(req, timeout=self.http_timeout) as resp:
            return resp.read()

    def _parse_rss(self, xml_bytes: bytes, source: str, default_category: str) -> List[dict]:
        items: List[dict] = []
        root = ET.fromstring(xml_bytes)
        for node in root.findall(".//item")[:10]:
            title = _clean_text(node.findtext("title") or "")
            link = _clean_text(node.findtext("link") or "")
            desc = _clean_text(node.findtext("description") or "")
            pub_date = _clean_text(node.findtext("pubDate") or "")
            if not title:
                continue
            low = f"{title} {desc}".lower()
            category = default_category
            symbol = None
            if any(k in low for k in ("gold", "xau", "bullion")):
                category, symbol = "Metals", "XAU/USD"
            elif any(k in low for k in ("silver", "xag")):
                category, symbol = "Metals", "XAG/USD"
            elif any(k in low for k in ("oil", "wti", "crude", "brent", "opec")):
                category, symbol = "Energy", "USOIL"
            elif any(k in low for k in ("eur/usd", "eurusd", "euro ", "ecb")):
                category, symbol = "Forex", "EUR/USD"
            elif any(k in low for k in ("gbp/usd", "gbpusd", "pound", "sterling", "boe")):
                category, symbol = "Forex", "GBP/USD"
            elif any(k in low for k in ("usd/jpy", "usdjpy", "yen", "boj")):
                category, symbol = "Forex", "USD/JPY"
            elif any(k in low for k in ("usd/inr", "rupee", "rbi")):
                category, symbol = "Forex", "USD/INR"
            elif any(k in low for k in ("aud/usd", "aussie", "rba")):
                category, symbol = "Forex", "AUD/USD"
            elif any(k in low for k in ("usd/chf", "swiss franc", "snb")):
                category, symbol = "Forex", "USD/CHF"
            elif any(k in low for k in ("nzd/usd", "kiwi", "rbnz")):
                category, symbol = "Forex", "NZD/USD"

            items.append({
                "id": f"{source}:{abs(hash(title))}",
                "title": title,
                "summary": desc[:220] + ("..." if len(desc) > 220 else ""),
                "url": link,
                "source": source,
                "category": category,
                "symbol": symbol,
                "published_at": pub_date,
            })
        return items

    def get_headlines(self, limit: int = 16, symbol: Optional[str] = None, force: bool = False) -> List[dict]:
        now = time.monotonic()
        with self._lock:
            cached = list(self._cache)
            fresh = (now - self._fetched_at) < self.cache_ttl_sec and len(cached) > 0

        if not fresh or force:
            collected: List[dict] = []
            seen_titles = set()
            for feed in RSS_FEEDS:
                try:
                    raw = self._fetch_xml(feed["url"])
                    parsed = self._parse_rss(raw, feed["source"], feed["category"])
                    for item in parsed:
                        key = item["title"].lower()
                        if key in seen_titles:
                            continue
                        seen_titles.add(key)
                        collected.append(item)
                except Exception:
                    continue

            if collected:
                with self._lock:
                    self._cache = collected[:40]
                    self._fetched_at = now
                    cached = list(self._cache)
            elif not cached:
                # Graceful offline fallback so UI/Orb never crashes when RSS is blocked
                cached = []

        results = cached
        if symbol:
            sym_up = symbol.strip().upper()
            filtered = [x for x in results if (x.get("symbol") or "").upper() == sym_up]
            if filtered:
                results = filtered

        return results[: max(1, min(40, int(limit)))]


live_news = LiveNewsService()

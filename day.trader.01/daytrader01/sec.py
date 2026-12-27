"""Recent 8-K filings from SEC EDGAR."""

import logging
import os
import re
import time
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from html import unescape

import requests

log = logging.getLogger("daytrader01")
ATOM = "{http://www.w3.org/2005/Atom}"


def html_to_text(html: str) -> str:
    html = re.sub(r"(?is)<(script|style|ix:header)\b.*?</\1>", " ", html)
    text = unescape(re.sub(r"<[^>]+>", " ", html))
    return re.sub(r"\s+", " ", text).strip()


class Edgar:
    def __init__(self, env=os.environ):
        self.http = requests.Session()
        # SEC asks automated clients to identify themselves; set SEC_USER_AGENT if refused.
        self.http.headers["User-Agent"] = env.get("SEC_USER_AGENT") or "day.trader.01 research bot"
        self._tickers = None

    def _get(self, url, **params):
        time.sleep(0.15)  # SEC allows 10 requests a second
        r = self.http.get(url, params=params, timeout=30)
        r.raise_for_status()
        return r

    def tickers(self):
        """{CIK: [tickers]}"""
        if self._tickers is None:
            self._tickers = {}
            for row in self._get("https://www.sec.gov/files/company_tickers.json").json().values():
                self._tickers.setdefault(int(row["cik_str"]), []).append(
                    row["ticker"].replace("-", "."))
        return self._tickers

    def recent_8k(self, hours, pages=3):
        """{ticker: {id, url, items, filed}} for filings in the last `hours`."""
        cutoff = datetime.now(timezone.utc) - timedelta(hours=hours)
        out = {}
        for page in range(pages):
            feed = ET.fromstring(self._get(
                "https://www.sec.gov/cgi-bin/browse-edgar", action="getcurrent", type="8-K",
                output="atom", count=100, start=page * 100).content)
            entries = feed.findall(ATOM + "entry")
            for entry in entries:
                filed = datetime.fromisoformat(entry.findtext(ATOM + "updated"))
                cik = re.search(r"\((\d{10})\)", entry.findtext(ATOM + "title") or "")
                if filed < cutoff or not cik:
                    continue
                for ticker in self.tickers().get(int(cik.group(1)), [])[:1]:
                    out.setdefault(ticker, {
                        "id": entry.findtext(ATOM + "id").split("=")[-1],
                        "url": entry.find(ATOM + "link").get("href"),
                        "items": re.findall(r"Item \d\.\d\d: [^<\n]+",
                                            entry.findtext(ATOM + "summary") or ""),
                        "filed": filed.isoformat(),
                    })
            if len(entries) < 100:
                break
        return out

    def text(self, filing, limit=20000):
        """Press release (exhibit 99) and body of a filing, marked if cut off."""
        folder = filing["url"].rsplit("/", 1)[0]
        items = self._get(folder + "/index.json").json()["directory"]["item"]
        docs = [i["name"] for i in items
                if i["name"].lower().endswith((".htm", ".html"))
                and "index" not in i["name"].lower()
                and not re.fullmatch(r"R\d+\.html?", i["name"])]
        docs.sort(key=lambda n: (not re.search(r"ex[-_]?99", n, re.I), n))
        text = " ".join(html_to_text(self._get(f"{folder}/{n}").text) for n in docs[:2])
        return text if len(text) <= limit else text[:limit] + " [truncated]"

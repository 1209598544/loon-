#!/usr/bin/env python3
"""Sign an iOS Shortcut plist via RoutineHub HubSign.

Only the shortcut definition is sent to the signing service;
no SMS content or personal data is involved.
"""
import json
import plistlib
from urllib.request import Request, urlopen

HUBSIGN_URL = "https://hubsign.routinehub.services/sign"
HEADERS = {
    "Content-Type": "application/json",
    "User-Agent": "cherri/1.0",
    "Origin": "https://routinehub.co",
    "Referer": "https://routinehub.co/",
}


def sign(shortcut_plist, name="Untitled"):
    xml = plistlib.dumps(shortcut_plist, fmt=plistlib.FMT_XML).decode()
    payload = json.dumps({"shortcutName": name, "shortcut": xml}).encode()
    req = Request(HUBSIGN_URL, data=payload, headers=HEADERS, method="POST")
    with urlopen(req, timeout=60) as resp:
        data = resp.read()
    if data[:4] != b"AEA1":
        raise ValueError(f"Invalid signature magic: {data[:4].hex()}")
    return data

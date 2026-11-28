"""Verify candidate references against Crossref (DOIs) and HTTP (URLs); emit references.bib and reference_audit.csv.

Only metadata returned by Crossref / DataCite / the source page is written to the .bib file.
Entries that cannot be verified are listed as UNVERIFIED in the audit and excluded from the .bib.
"""
import csv
import html
import json
import re
import urllib.request
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
UA = {"User-Agent": "SHBEV-reference-audit/1.0 (mailto:aayushmaanpandab@gmail.com)"}

# key, kind, identifier, relevance (why it is cited — technical, not manuscript prose)
CANDIDATES = [
    ("sharma2026shbev", "doi", "10.5281/zenodo.21597354", "Original paper whose architecture, Eq. 1-4 and speed-threshold EMS are implemented."),
    ("energies2024hevems", "doi", "10.3390/en18010010", "Cited in original paper [2]: HEV energy-management strategy overview (rule/optimisation/learning EMS families)."),
    ("qi2025fchevems", "doi", "10.1177/09544070251388157", "Cited in original paper [3]: FCHEV energy-management review."),
    ("oluwalana2025solarev", "doi", "10.3390/en18143650", "Cited in original paper [7]: solar-powered EV review (PV as supplementary source)."),
    ("tamba2025solarcharging", "doi", "10.1007/s44291-025-00139-x", "Cited in original paper [8]: solar-powered EV charging review."),
    ("taghizad2025h2ai", "doi", "10.1016/j.apenergy.2025.126534", "Cited in original paper [12]: hydrogen FCEV AI-driven EMS review."),
    ("energies2025aibattery", "doi", "10.3390/en18051041", "Cited in original paper [13]: AI approaches for battery management."),
    ("rakhtala2024drlfuzzy", "doi", "10.1038/s41598-024-81769-1", "Cited in original paper [14]: DRL + fuzzy EMS for FC vehicles."),
    ("kun2024h2prototype", "doi", "10.3390/en17071519", "Cited in original paper [16]: hydrogen fuel-cell prototype vehicle with AI (pilot parameters context)."),
    ("tripathi2025pvcharging", "doi", "10.1002/ese3.70014", "Cited in original paper [22]: PV integration in EV charging."),
    ("energies2025socsoh", "doi", "10.3390/en18040786", "Cited in original paper [24]: Li-ion SOC/SOH estimation methods."),
    ("zhu2026btms", "doi", "10.1177/09544070251381862", "Cited in original paper [26]: battery thermal management review."),
    ("guzzella2013vps", "doi", "10.1007/978-3-642-35913-2", "Road-load (longitudinal vehicle dynamics) model and DP for HEV EMS used in implementation."),
    ("skoplaki2009pvtemp", "doi", "10.1016/j.solener.2008.10.008", "Temperature dependence of PV module efficiency (cell-temperature / power-coefficient model)."),
    ("sundstrom2009dpm", "doi", "10.1109/CCA.2009.5281131", "Generic dynamic-programming method for vehicle EMS benchmarks (DP extension)."),
    ("nasapower", "url", "https://power.larc.nasa.gov/docs/", "Source of observed hourly irradiance/temperature (NASA POWER, CERES SYN1deg + MERRA-2)."),
    ("unece_gtr15", "url", "https://unece.org/transport/standards/transport/vehicle-regulations-wp29/global-technical-regulations-gtrs", "WLTP drive cycles (UNECE GTR No. 15) used as input traces."),
    ("jrc_wltp", "url", "https://github.com/JRCSTU/wltp", "Machine-readable WLTC traces (EC JRC reference implementation, commit 18650f3)."),
    ("epa_schedules", "url", "https://www.epa.gov/vehicle-and-fuel-emissions-testing/dynamometer-drive-schedules", "EPA UDDS and HWFET driving schedules used as input traces."),
    ("h2tools_lhv", "url", "https://h2tools.org/hyarc/calculator-tools/lower-and-higher-heating-values-fuels", "Hydrogen lower heating value (119.96 MJ/kg) used in Eq. 3."),
    ("icisas2026", "url", "https://conference.curtindubai.ac.ae/icisas-2026/guidelines/", "Conference guidelines (AI-use policy, PDF submission, IEEE template)."),
]


NOTES = {
    "zhu2026btms": "Year discrepancy: original paper cites 2026; Crossref 'issued' date is 2025 (online-first). Authors to decide.",
    "unece_gtr15": " Site blocks scripted requests; verify manually in a browser.",
    "h2tools_lhv": " Site blocks scripted requests; verify the 119.96 MJ/kg LHV value and citation manually.",
}


def get(url, accept="application/json"):
    req = urllib.request.Request(url, headers={**UA, "Accept": accept})
    with urllib.request.urlopen(req, timeout=40) as r:
        return r.status, r.read().decode("utf-8", "replace")


def crossref(doi):
    try:
        _, body = get(f"https://api.crossref.org/works/{doi}")
        m = json.loads(body)["message"]
        return {
            "title": html.unescape(" ".join(m.get("title") or [""]).strip()),
            "authors": [f"{a.get('family', '')}, {a.get('given', '')}".strip(", ") if a.get("family") else a.get("name", "") for a in m.get("author", [])],
            "year": str((m.get("issued", {}).get("date-parts") or [[None]])[0][0] or ""),
            "venue": html.unescape(" ".join(m.get("container-title") or []) or m.get("publisher", "")),
            "volume": m.get("volume", ""), "issue": m.get("issue", ""), "pages": m.get("page", "") or m.get("article-number", ""),
            "type": m.get("type", ""), "publisher": m.get("publisher", ""), "source": "Crossref API",
        }
    except Exception as e:  # noqa: BLE001
        return {"error": f"Crossref: {e}"}


def datacite(doi):
    try:
        _, body = get(f"https://api.datacite.org/dois/{doi}")
        a = json.loads(body)["data"]["attributes"]
        return {
            "title": a["titles"][0]["title"], "authors": [c.get("name", "") for c in a.get("creators", [])],
            "year": str(a.get("publicationYear", "")), "venue": a.get("publisher", ""), "volume": "", "issue": "", "pages": "",
            "type": a.get("types", {}).get("resourceTypeGeneral", ""), "publisher": a.get("publisher", ""), "source": "DataCite API",
        }
    except Exception as e:  # noqa: BLE001
        return {"error": f"DataCite: {e}"}


def url_check(url):
    try:
        status, body = get(url, accept="text/html,*/*")
        t = re.search(r"<title[^>]*>(.*?)</title>", body, re.S | re.I)
        return {"status": status, "title": re.sub(r"\s+", " ", t.group(1)).strip() if t else ""}
    except Exception as e:  # noqa: BLE001
        return {"status": "error", "title": "", "error": str(e)}


def bib_escape(s):
    return s.replace("&", r"\&").replace("%", r"\%").replace("_", r"\_").replace("#", r"\#")


def main():
    today = date.today().isoformat()
    bib, audit = [], []
    for key, kind, ident, why in CANDIDATES:
        if kind == "doi":
            meta = datacite(ident) if ident.startswith("10.5281/") else crossref(ident)
            ok = "error" not in meta and meta.get("title")
            if ok:
                etype = "article" if meta["type"] in ("journal-article",) else "inproceedings" if "proceedings" in meta["type"] else "book" if meta["type"] in ("book", "monograph", "edited-book") else "misc"
                fields = {"title": "{" + bib_escape(meta["title"]) + "}", "author": bib_escape(" and ".join(meta["authors"])) or "{Anonymous}",
                          "year": meta["year"], "doi": ident}
                venue_field = {"article": "journal", "inproceedings": "booktitle"}.get(etype, "publisher")
                if meta["venue"]:
                    fields[venue_field] = bib_escape(meta["venue"])
                for f in ("volume", "pages"):
                    if meta.get(f):
                        fields[f] = str(meta[f]).replace("-", "--")
                if meta.get("issue"):
                    fields["number"] = meta["issue"]
                if etype == "misc" and key == "sharma2026shbev":
                    fields["howpublished"] = "Zenodo preprint"; fields["url"] = "https://zenodo.org/records/21597354"
                bib.append(f"@{etype}{{{key},\n" + ",\n".join(f"  {k} = {{{v}}}" if not v.startswith("{") else f"  {k} = {v}" for k, v in fields.items()) + "\n}\n")
            audit.append([key, "VERIFIED" if ok else "UNVERIFIED", ident, meta.get("title", ""), "; ".join(meta.get("authors", [])),
                          meta.get("year", ""), meta.get("venue", ""), meta.get("source", meta.get("error", "")), today, why,
                          ("" if ok else meta.get("error", "metadata not returned")) + NOTES.get(key, "")])
        else:
            r = url_check(ident)
            if key == "jrc_wltp" and r.get("status") == 200:
                r["title"] = "JRCSTU/wltp (GitHub repository)"
            ok = r["status"] == 200
            if ok:
                bib.append(f"@misc{{{key},\n  title = {{{{{bib_escape(r['title'] or key)}}}}},\n  howpublished = {{\\url{{{ident}}}}},\n  note = {{Accessed {today}}}\n}}\n")
            audit.append([key, "URL_OK" if ok else "URL_UNREACHABLE", ident, r.get("title", ""), "", "", "", f"HTTP {r['status']}", today, why,
                          "" if ok else r.get("error", "check manually (site may block scripted requests)")])
        print(audit[-1][1], key)
    (HERE / "references.bib").write_text("% Generated by verify_references.py from Crossref/DataCite/HTTP responses. Do not add entries by hand without verification.\n\n" + "\n".join(bib), encoding="utf-8")
    with open(HERE / "reference_audit.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["key", "status", "doi_or_url", "verified_title", "verified_authors", "year", "venue", "verification_source", "verified_on", "technical_relevance", "unresolved"])
        w.writerows(audit)


if __name__ == "__main__":
    main()

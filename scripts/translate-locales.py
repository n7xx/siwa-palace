"""One-time machine translation of English interface text into the extra languages.

Usage: python3 scripts/translate-locales.py [langCode...]
Run from the project root with LOVABLE_API_KEY set. Output is committed to
src/lib/locales/<code>.json; nothing runs at site runtime. Rerun after adding
English copy — existing translations are kept and only missing strings are sent.
"""
import json, os, re, sys, threading, time
import requests

API_KEY = os.environ["LOVABLE_API_KEY"]
URL = "https://ai.gateway.lovable.dev/v1/chat/completions"
MODEL = "google/gemini-3-flash-preview"

NAMES = {
  "en-GB": "British English", "nl": "Dutch", "es-AR": "Argentine Spanish", "es-MX": "Mexican Spanish",
  "pt-PT": "European Portuguese", "pt-BR": "Brazilian Portuguese", "no": "Norwegian Bokmål", "fi": "Finnish", "sv": "Swedish",
  "da": "Danish", "cs": "Czech", "hu": "Hungarian", "ro": "Romanian", "ja": "Japanese", "zh-CN": "Simplified Chinese",
  "zh-TW": "Traditional Chinese (Taiwan)", "pl": "Polish", "el": "Greek", "tr": "Turkish", "bg": "Bulgarian", "ko": "Korean",
  "lv": "Latvian", "uk": "Ukrainian", "hi": "Hindi", "id": "Indonesian", "ms": "Malay", "th": "Thai", "et": "Estonian",
  "hr": "Croatian", "lt": "Lithuanian", "sk": "Slovak", "sr": "Serbian (Latin script)", "sl": "Slovenian", "vi": "Vietnamese",
  "tl": "Filipino", "is": "Icelandic",
}

# English string sources: Dict-style tables (English column) and tuple tables (index 0 = English).
DICT_FILES = ["src/lib/i18n.tsx", "src/lib/booking/copy.ts"]
TUPLE_FILES = [
  ("src/lib/guest-copy.ts", "export const guestCopy"),
  ("src/lib/booking-listing-copy.ts", "export const listingCopy"),
  ("src/lib/interface-copy.ts", "export const interfaceText"),
  ("src/lib/site-copy.ts", "export const COPY"),
  ("src/lib/dashboard-copy.ts", "export const dashboardText"),
  ("src/lib/exchange-copy.ts", "export const copy"),
  ("src/lib/booking/calendar-copy.ts", "export const copy"),
  ("src/lib/booking/currency-copy.ts", "export const copy"),
  ("src/lib/booking/reservation-copy.ts", "export const RESERVATION_COPY"),
  ("src/lib/booking/copy.ts", "const PRODUCTION"),
]

def dict_strings(src):
    out = []
    for m in re.finditer(r'"((?:[^"\\]|\\.)+)"\s*:\s*"((?:[^"\\]|\\.)*)"', src):
        out.append(json.loads(f'"{m.group(2)}"'))
    return out

def slice_dict(src, marker):
    start = src.index(marker)
    return src[start:src.index("\n};", start)]

def tuple_strings(src):
    out = []
    starts = list(re.finditer(r'(?:(["\'])((?:[^\'"\\]|\\.)*?)\1|[A-Za-z_$][\w$]*)\s*:\s*\[', src))
    for i, m in enumerate(starts):
        body = src[m.end(): starts[i + 1].start() if i + 1 < len(starts) else len(src)]
        lit = re.search(r'(["\'])((?:[^\'"\\\n]|\\.)+?)\1', body)
        if lit:
            out.append(lit.group(2).replace("\\'", "'").replace('\\"', '"'))
    return out

def collect_strings():
    seen = set()
    for path in DICT_FILES:
        src = open(path, encoding="utf8").read()
        for s in dict_strings(slice_dict(src, "export const en: Dict")):
            seen.add(s)
    for path, marker in TUPLE_FILES:
        src = open(path, encoding="utf8").read()
        start = src.index(marker)
        end = re.search(r'\n\}[^;\n]*;', src[start:])
        if not end:
            raise ValueError(f"Could not locate catalog end: {path}")
        for s in tuple_strings(src[start:start + end.start()]):
            seen.add(s)
    return [s for s in sorted(seen) if s.strip()]

def translate(lang, items):
    system = (
        f'You translate hotel website and booking dashboard interface text from English into {NAMES[lang]}. '
        'Keep the brand names "Siwa Palace" and "Ecolodges Houses" unchanged. Translate geographic names and addresses naturally; keep postal codes and address structure. Keep placeholders like {n}, {name}, %s, '
        'currency codes (EGP, USD, EUR, GBP), card numbers, URLs and "TEST MODE" style warnings meaning-exact. '
        'Keep it concise and natural for a hotel website. '
        'Return JSON {"t": [...]} with exactly one translation per input, same order.'
    )
    for attempt in range(4):
        try:
            r = requests.post(URL, headers={"Authorization": f"Bearer {API_KEY}", "Content-Type": "application/json"},
                json={"model": MODEL, "response_format": {"type": "json_object"},
                      "messages": [{"role": "system", "content": system},
                                   {"role": "user", "content": json.dumps(items, ensure_ascii=False)}]},
                timeout=120)
            r.raise_for_status()
            t = json.loads(r.json()["choices"][0]["message"]["content"]).get("t")
            if isinstance(t, list) and len(t) == len(items):
                return t
        except Exception:
            time.sleep(2 * (attempt + 1))
    return None

def run(lang, strings):
    out_dir = "src/lib/locales"
    os.makedirs(out_dir, exist_ok=True)
    path = f"{out_dir}/{lang}.json"
    dict_ = json.load(open(path, encoding="utf8")) if os.path.exists(path) else {}
    todo = [s for s in strings if s not in dict_]
    results, lock = {}, threading.Lock()
    def worker(chunk):
        t = translate(lang, chunk)
        with lock:
            if t:
                for s, v in zip(chunk, t):
                    if isinstance(v, str) and v.strip():
                        results[s] = v
    threads = [threading.Thread(target=worker, args=(todo[i:i+120],)) for i in range(0, len(todo), 120)]
    for th in threads: th.start()
    for th in threads: th.join()
    dict_.update(results)
    with open(path, "w", encoding="utf8") as f:
        json.dump(dict_, f, ensure_ascii=False, separators=(",", ":"))
    print(lang, len(dict_), "/", len(strings), flush=True)

if __name__ == "__main__":
    strings = collect_strings()
    print(len(strings), "unique English strings")
    for lang in sys.argv[1:] or list(NAMES):
        run(lang, strings)

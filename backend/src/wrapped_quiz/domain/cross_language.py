from __future__ import annotations

import re
import unicodedata
from collections.abc import Callable
from difflib import SequenceMatcher
from typing import Literal

BilingualMatchKind = Literal["cross_language", "alias"]
AliasSide = Literal["en", "no"]

_NORDIC_TRANSLATION = str.maketrans(
    {
        "ø": "o",
        "Ø": "o",
        "æ": "ae",
        "Æ": "ae",
        "å": "a",
        "Å": "a",
        "ö": "o",
        "Ö": "o",
        "ä": "a",
        "Ä": "a",
        "ü": "u",
        "Ü": "u",
        "ß": "ss",
    }
)

_TIME_12H_RE = re.compile(
    r"\b(1[0-2]|0?[1-9])(?:[:.]([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)\b",
    re.IGNORECASE,
)
_TIME_24H_RE = re.compile(
    r"\b(?:(kl\.?\s*))?([01]?\d|2[0-3])[:.]([0-5]\d)\b",
    re.IGNORECASE,
)
_TIME_KL_HOUR_RE = re.compile(r"\bkl\.?\s*([01]?\d|2[0-3])\b", re.IGNORECASE)
_TIME_TOKEN_RE = re.compile(r"^t\d{4}$")
_LOCATION_SPLIT_RE = re.compile(r"\s*[,/]\s*")


def norm_bilingual(text: str) -> str:
    """Normalize text while preserving Nordic letters (ø->o, æ->ae, å->a)."""
    mapped = text.translate(_NORDIC_TRANSLATION)
    folded = "".join(
        ch for ch in unicodedata.normalize("NFKD", mapped) if not unicodedata.combining(ch)
    )
    return re.sub(r"[^a-z0-9]+", " ", folded.lower()).strip()


# Layer A: Curated bilingual alias groups as (english_variants, norwegian_variants).
_SOUND_STATUS_GROUPS: tuple[tuple[tuple[str, ...], tuple[str, ...]], ...] = (
    (("Single",), ("Singel",)),
    (("Married",), ("Gift",)),
    (("Love Triangle",), ("Trekantdrama", "Kjærlighetstrekant")),
    (("Open Relationship",), ("Åpent forhold",)),
    (("Long-Distance Relationship", "Long Distance Relationship"), ("Avstandsforhold",)),
    (("It's Complicated", "Its Complicated"), ("Det er komplisert",)),
)

_LISTENING_PLACE_GROUPS: tuple[tuple[tuple[str, ...], tuple[str, ...]], ...] = (
    (
        (
            "The back of a scooter at 12:51am",
            "The back of a scooter at 12:51 am",
            "Back of a scooter at 12:51am",
            "On the back of a scooter at 12:51am",
        ),
        ("Bakpå en scooter kl. 00.51", "Bakpå en scooter kl 00:51"),
    ),
    (
        ("The last video store on earth", "Last video store on earth"),
        (
            "Siste videobutikk på jorden",
            "Den siste videobutikken på jorden",
            "Last videobutikk på jorden",
        ),
    ),
    (
        (
            "An open field with no service",
            "An open field with no reception",
            "An open field without service",
            "An open field with no signal",
            "Open field with no service",
        ),
        ("Et åpent jorde uten dekning", "Åpent jorde uten dekning"),
    ),
    (
        (
            "A boat between islands",
            "A boat between some islands",
            "Boat between some islands",
            "A boat drifting between islands",
        ),
        ("En båt mellom noen øyer", "Båt mellom noen øyer"),
    ),
    (
        (
            "A rooftop party",
            "A party on the rooftop",
            "A party on the roof terrace",
            "Rooftop party",
        ),
        ("En fest på takterrassen", "Fest på takterrassen"),
    ),
    (
        (
            "A concert with bass you can feel in your bones",
            "A concert with bone-rattling bass",
            "A concert with bass that shakes your bones",
            "A concert with bass shaking your bones",
        ),
        ("En konsert med bass som rister i marg og bein",),
    ),
    (
        (
            "A subway platform at midnight",
            "Subway platform at midnight",
            "A metro platform at midnight",
            "A tube platform at midnight",
        ),
        ("En T-baneplattform ved midnatt", "T-baneplattform ved midnatt"),
    ),
    (
        (
            "A dance floor in glorious chaos",
            "A dancefloor of glorious chaos",
            "A dance floor of glorious chaos",
            "A dancefloor in glorious chaos",
            "A gloriously chaotic dance floor",
        ),
        ("Et dansegulv med herlig kaos", "Dansegulv med herlig kaos"),
    ),
    (
        (
            "A street market after dark",
            "A night market after dark",
            "Street market after dark",
        ),
        ("Et gatemarked etter mørkets frembrudd", "Gatemarked etter mørkets frembrudd"),
    ),
    (
        (
            "An attic where something moved right behind you",
            "An attic where something unknown moved right behind you",
            "An attic with something moving right behind you",
        ),
        (
            "Et loft med noe ukjent som bevegde seg rett bak deg",
            "Et loft der noe bevegde seg rett bak deg",
        ),
    ),
    (
        ("The passenger seat", "Passenger seat", "In the passenger seat"),
        ("Passasjersetet", "I passasjersetet"),
    ),
    (
        ("A cafe in the rain", "A rainy cafe", "A coffee shop in the rain"),
        ("En kafé i regnet", "En kafe i regnet"),
    ),
    (
        ("A record store", "A vinyl shop"),
        ("En platebutikk", "En platesjappe"),
    ),
    (
        ("An empty beach at sunrise",),
        ("En tom strand ved soloppgang",),
    ),
    (
        ("A late-night diner", "A late night diner"),
        ("En nattåpen diner", "En diner sent på kvelden"),
    ),
)

_GENRE_GROUPS: tuple[tuple[tuple[str, ...], tuple[str, ...]], ...] = (
    (("Norwegian Pop",), ("Norsk pop",)),
    (("Norwegian Rap",), ("Norsk rap",)),
    (("Norwegian Rock",), ("Norsk rock",)),
    (
        ("Norwegian Hip Hop", "Norwegian Hip-Hop"),
        ("Norsk hip-hop", "Norsk hiphop", "Norsk hip hop"),
    ),
    (("Norwegian Indie",), ("Norsk indie",)),
    (("Norwegian Country",), ("Norsk country",)),
    (("Norwegian Metal",), ("Norsk metall", "Norsk metal")),
    (("Classical", "Classical Music"), ("Klassisk", "Klassisk musikk")),
    (("Electronic", "Electronic Music"), ("Elektronisk", "Elektronisk musikk")),
    (("Soundtrack", "Film Score", "Movie Soundtrack"), ("Filmmusikk",)),
    (("Christmas", "Christmas Music", "Holiday Music"), ("Julemusikk",)),
    (("Children's Music", "Kids Music"), ("Barnemusikk",)),
    (("Metal",), ("Metall",)),
    (("Heavy Metal",), ("Tungmetall", "Tungrock")),
    (("Black Metal",), ("Svartmetall",)),
    (("Death Metal",), ("Dødsmetall",)),
    (("Alternative Rock",), ("Alternativ rock",)),
    (("Alternative", "Alternative Music"), ("Alternativ", "Alternativ musikk")),
    (("Indie Rock",), ("Indierock",)),
    (("Indie Pop",), ("Indiepop",)),
    (("Pop Rock",), ("Poprock",)),
    (("Hard Rock",), ("Hardrock",)),
    (("Punk Rock",), ("Punkrock", "Pønkrock")),
    (("Punk",), ("Pønk",)),
    (("Hip Hop", "Hip-Hop"), ("Hiphop",)),
    (("R&B", "RnB", "R'n'B"), ()),
    (("Audiobook", "Audiobooks"), ("Lydbok", "Lydbøker")),
    (("World Music",), ("Verdensmusikk",)),
    (("Dance", "Dance Music"), ("Dansemusikk",)),
    (("Electronica",), ("Elektronika",)),
    (("Folk", "Folk Music"), ("Folkemusikk",)),
    (("K-Pop", "Kpop", "Korean Pop"), ("Koreansk pop",)),
    (("J-Pop", "Jpop", "Japanese Pop"), ("Japansk pop",)),
)

_GENRE_PREFIX_NO_TO_EN: dict[str, str] = {
    "norsk": "norwegian",
    "norske": "norwegian",
    "svensk": "swedish",
    "dansk": "danish",
    "tysk": "german",
    "fransk": "french",
    "spansk": "spanish",
    "britisk": "british",
    "amerikansk": "american",
    "elektronisk": "electronic",
    "alternativ": "alternative",
    "akustisk": "acoustic",
    "klassisk": "classical",
}

_GENRE_TOKEN_NO_TO_EN: dict[str, str] = {
    "metall": "metal",
    "musikk": "music",
    "hiphop": "hip hop",
    "indierock": "indie rock",
    "indiepop": "indie pop",
    "poprock": "pop rock",
    "hardrock": "hard rock",
    "punkrock": "punk rock",
    "ponkrock": "punk rock",
    "ponk": "punk",
    "svartmetall": "black metal",
    "dodsmetall": "death metal",
    "tungmetall": "heavy metal",
    "filmmusikk": "soundtrack",
    "julemusikk": "christmas",
    "barnemusikk": "childrens music",
    "dansemusikk": "dance",
    "verdensmusikk": "world music",
    "folkemusikk": "folk",
    "lydbok": "audiobook",
    "lydboker": "audiobook",
    "elektronika": "electronica",
}

_COUNTRY_NO_TO_EN: dict[str, str] = {
    "norge": "norway",
    "noreg": "norway",
    "sverige": "sweden",
    "danmark": "denmark",
    "island": "iceland",
    "faeroyene": "faroe islands",
    "tyskland": "germany",
    "storbritannia": "united kingdom",
    "frankrike": "france",
    "spania": "spain",
    "italia": "italy",
    "nederland": "netherlands",
    "belgia": "belgium",
    "sveits": "switzerland",
    "osterrike": "austria",
    "polen": "poland",
    "tsjekkia": "czech republic",
    "hellas": "greece",
    "tyrkia": "turkey",
    "russland": "russia",
    "ukraina": "ukraine",
    "irland": "ireland",
    "nord irland": "northern ireland",
    "skottland": "scotland",
    "kina": "china",
    "sor korea": "south korea",
    "nord korea": "north korea",
    "brasil": "brazil",
    "meksiko": "mexico",
    "kroatia": "croatia",
    "ungarn": "hungary",
    "de forente stater": "united states",
    "forente stater": "united states",
    "kanada": "canada",
    "ny zealand": "new zealand",
    "estland": "estonia",
    "litauen": "lithuania",
    "hviterussland": "belarus",
    "bosnia og hercegovina": "bosnia and herzegovina",
    "nord makedonia": "north macedonia",
    "kypros": "cyprus",
    "marokko": "morocco",
    "sor afrika": "south africa",
    "etiopia": "ethiopia",
    "filippinene": "philippines",
    "de forente arabiske emirater": "united arab emirates",
    "luksemburg": "luxembourg",
    "libanon": "lebanon",
    "kuba": "cuba",
}

_COUNTRY_EN_ALIASES: dict[str, str] = {
    "uk": "united kingdom",
    "u k": "united kingdom",
    "great britain": "united kingdom",
    "britain": "united kingdom",
    "usa": "united states",
    "u s a": "united states",
    "us": "united states",
    "united states of america": "united states",
    "czechia": "czech republic",
    "turkiye": "turkey",
    "uae": "united arab emirates",
    "holland": "netherlands",
}

_CITY_NO_TO_EN: dict[str, str] = {
    "kobenhavn": "copenhagen",
    "goteborg": "gothenburg",
    "munchen": "munich",
    "wien": "vienna",
    "praha": "prague",
    "brussel": "brussels",
    "roma": "rome",
    "athen": "athens",
    "warszawa": "warsaw",
    "firenze": "florence",
    "venezia": "venice",
    "lisboa": "lisbon",
    "moskva": "moscow",
    "kairo": "cairo",
    "kappstaden": "cape town",
    "geneve": "geneva",
    "milano": "milan",
    "napoli": "naples",
    "torino": "turin",
    "sevilla": "seville",
    "koln": "cologne",
    "nurnberg": "nuremberg",
    "antwerpen": "antwerp",
    "gent": "ghent",
    "brugge": "bruges",
    "helsingfors": "helsinki",
    "beograd": "belgrade",
    "bukarest": "bucharest",
    "peking": "beijing",
    "havanna": "havana",
    "sankt petersburg": "saint petersburg",
}

_CITY_EN_ALIASES: dict[str, str] = {
    "nyc": "new york",
    "new york city": "new york",
    "st petersburg": "saint petersburg",
    "kiev": "kyiv",
}

_KNOWN_COUNTRIES: frozenset[str] = frozenset(
    set(_COUNTRY_NO_TO_EN.values())
    | set(_COUNTRY_EN_ALIASES.values())
    | {
        "finland",
        "england",
        "wales",
        "portugal",
        "australia",
        "japan",
        "india",
        "argentina",
        "chile",
        "colombia",
        "peru",
        "thailand",
        "vietnam",
        "israel",
        "egypt",
        "kenya",
        "latvia",
        "romania",
        "bulgaria",
        "serbia",
        "slovenia",
        "slovakia",
        "albania",
        "indonesia",
        "saudi arabia",
    }
)

_LOCATION_NO_TO_EN: dict[str, str] = {**_COUNTRY_NO_TO_EN, **_CITY_NO_TO_EN}
_LOCATION_EN_ALIASES: dict[str, str] = {**_COUNTRY_EN_ALIASES, **_CITY_EN_ALIASES}

# Layer B: Bilingual content-word glossary & stopwords for unseen phrases.
_SHARED_STOPWORDS: frozenset[str] = frozenset({"i", "for"})

_EN_STOPWORDS: frozenset[str] = frozenset(
    {
        "a",
        "an",
        "the",
        "of",
        "at",
        "in",
        "on",
        "with",
        "without",
        "to",
        "by",
        "from",
        "where",
        "that",
        "you",
        "your",
        "can",
        "into",
        "some",
        "and",
        "or",
        "is",
        "are",
    }
)

_NO_STOPWORDS: frozenset[str] = frozenset(
    {
        "en",
        "et",
        "ei",
        "den",
        "det",
        "de",
        "pa",
        "med",
        "uten",
        "ved",
        "etter",
        "mellom",
        "noen",
        "som",
        "seg",
        "deg",
        "og",
        "eller",
        "av",
        "til",
        "fra",
        "der",
        "noe",
        "rett",
        "er",
        "kl",
    }
)

# Norwegian words that become English homographs once ø/æ/å are folded.
_NO_DIACRITIC_CONTENT_TO_EN: dict[str, tuple[str, ...]] = {
    "båt": ("boat",),
    "høst": ("autumn",),
    "vår": ("spring",),
    "år": ("year",),
}

_NO_CONTENT_TO_EN: dict[str, tuple[str, ...]] = {
    "bakpa": ("back",),
    "bak": ("behind",),
    "baksete": ("backseat",),
    "baksetet": ("backseat",),
    "siste": ("last",),
    "videobutikk": ("video", "store"),
    "videobutikken": ("video", "store"),
    "jorden": ("earth",),
    "jorda": ("earth",),
    "apent": ("open",),
    "apen": ("open",),
    "jorde": ("field",),
    "dekning": ("service",),
    "baten": ("boat",),
    "oyer": ("islands",),
    "oy": ("island",),
    "fest": ("party",),
    "takterrassen": ("rooftop",),
    "takterrasse": ("rooftop",),
    "taket": ("rooftop",),
    "konsert": ("concert",),
    "rister": ("shakes",),
    "marg": ("bones",),
    "bein": ("bones",),
    "baneplattform": ("subway", "platform"),
    "tbaneplattform": ("subway", "platform"),
    "tbane": ("subway",),
    "plattform": ("platform",),
    "midnatt": ("midnight",),
    "dansegulv": ("dance", "floor"),
    "dansegulvet": ("dance", "floor"),
    "herlig": ("glorious",),
    "kaos": ("chaos",),
    "gatemarked": ("street", "market"),
    "nattmarked": ("night", "market"),
    "morkets": ("dark",),
    "frembrudd": ("dark",),
    "morket": ("dark",),
    "loftet": ("attic",),
    "ukjent": ("unknown",),
    "bevegde": ("moved",),
    "passasjersetet": ("passenger", "seat"),
    "passasjersete": ("passenger", "seat"),
    "nattbuss": ("night", "bus"),
    "natt": ("night",),
    "natten": ("night",),
    "nattapen": ("late", "night"),
    "kveld": ("evening",),
    "kvelden": ("night",),
    "tomt": ("empty",),
    "bibliotek": ("library",),
    "bokhandel": ("bookstore",),
    "kafe": ("cafe",),
    "regn": ("rain",),
    "regnet": ("rain",),
    "strand": ("beach",),
    "stranden": ("beach",),
    "soloppgang": ("sunrise",),
    "solnedgang": ("sunset",),
    "soverom": ("bedroom",),
    "soverommet": ("bedroom",),
    "hodetelefoner": ("headphones",),
    "platebutikk": ("record", "store"),
    "platesjappe": ("record", "store"),
    "balkong": ("balcony",),
    "balkongen": ("balcony",),
    "biltur": ("road", "trip"),
    "hjem": ("home",),
    "vei": ("road",),
    "skog": ("forest",),
    "skogen": ("forest",),
    "fjell": ("mountain",),
    "fjellet": ("mountain",),
    "tog": ("train",),
    "toget": ("train",),
    "togstasjon": ("train", "station"),
    "buss": ("bus",),
    "bussen": ("bus",),
    "bil": ("car",),
    "bilen": ("car",),
    "sykkel": ("bike",),
    "flyplass": ("airport",),
    "byen": ("city",),
    "gaten": ("street",),
    "hus": ("house",),
    "huset": ("house",),
    "rommet": ("room",),
    "kjokken": ("kitchen",),
    "kjokkenet": ("kitchen",),
    "stue": ("living", "room"),
    "stuen": ("living", "room"),
    "sommer": ("summer",),
    "sommeren": ("summer",),
    "vinter": ("winter",),
    "vinteren": ("winter",),
    "hosten": ("autumn",),
    "varen": ("spring",),
    "aret": ("year",),
    "sjoen": ("sea",),
    "havet": ("ocean",),
    "himmel": ("sky",),
    "himmelen": ("sky",),
    "stjerner": ("stars",),
    "stjernene": ("stars",),
    "musikk": ("music",),
    "lyd": ("sound",),
    "stillhet": ("silence",),
    "stille": ("quiet",),
    "drom": ("dream",),
    "drommer": ("dreams",),
    "reise": ("journey",),
    "eventyr": ("adventure",),
    "kjaerlighet": ("love",),
    "hjerte": ("heart",),
    "lys": ("light",),
    "lyset": ("light",),
    "skygge": ("shadow",),
    "skygger": ("shadows",),
    "bok": ("book",),
    "historie": ("story",),
    "kapittel": ("chapter",),
    "verden": ("world",),
    "livet": ("life",),
    "tid": ("time",),
    "tiden": ("time",),
    "norsk": ("norwegian",),
    "norske": ("norwegian",),
}

_EN_COMPOUND_SYNONYMS: dict[str, tuple[str, ...]] = {
    "dancefloor": ("dance", "floor"),
    "loft": ("attic",),
    "reception": ("service",),
    "signal": ("service",),
    "metro": ("subway",),
    "tube": ("subway",),
    "roof": ("rooftop",),
    "after": ("after",),
    "moving": ("moved",),
    "shaking": ("shakes",),
    "rattling": ("shakes",),
    "chaotic": ("chaos",),
    "gloriously": ("glorious",),
    "feel": ("shakes",),
    "rainy": ("rain",),
    "coffee": ("cafe",),
    "vinyl": ("record",),
    "fall": ("autumn",),
    "sea": ("sea",),
    "ocean": ("ocean",),
}

_LAYER_B_FIELDS: frozenset[str] = frozenset({"listening_place", "year_as_book", "top_genres"})


class _AliasIndex:
    def __init__(
        self, groups: tuple[tuple[tuple[str, ...], tuple[str, ...]], ...]
    ) -> None:
        self.exact: dict[str, tuple[int, AliasSide]] = {}
        self.entries: list[tuple[str, int, AliasSide]] = []
        for idx, (en_list, no_list) in enumerate(groups):
            for phrase in en_list:
                nk = norm_bilingual(phrase)
                if nk:
                    self.exact[nk] = (idx, "en")
                    self.entries.append((nk, idx, "en"))
            for phrase in no_list:
                nk = norm_bilingual(phrase)
                if nk:
                    self.exact[nk] = (idx, "no")
                    self.entries.append((nk, idx, "no"))

    def lookup_exact(self, raw: str) -> tuple[int, AliasSide] | None:
        return self.exact.get(norm_bilingual(raw))

    def lookup(
        self, raw: str, near_dup_fn: Callable[[str, str], bool]
    ) -> tuple[int, AliasSide] | None:
        nk = norm_bilingual(raw)
        if not nk:
            return None
        hit = self.exact.get(nk)
        if hit is not None:
            return hit

        best_ratio = 0.0
        best_hit: tuple[int, AliasSide] | None = None
        for alias_nk, idx, side in self.entries:
            if near_dup_fn(nk, alias_nk):
                ratio = SequenceMatcher(None, nk, alias_nk).ratio()
                if ratio > best_ratio:
                    best_ratio = ratio
                    best_hit = (idx, side)
        return best_hit


_ALIAS_INDEXES: dict[str, _AliasIndex] = {
    "sound_status": _AliasIndex(_SOUND_STATUS_GROUPS),
    "listening_place": _AliasIndex(_LISTENING_PLACE_GROUPS),
    "top_genres": _AliasIndex(_GENRE_GROUPS),
}


def _normalize_times(text: str) -> tuple[str, bool]:
    """Normalize 12h English and 24h Norwegian time expressions to tHHMM tokens."""
    used_no_time = False

    def _repl_12h(m: re.Match[str]) -> str:
        hour = int(m.group(1))
        minute = int(m.group(2) or "0")
        meridiem = m.group(3).lower().replace(".", "")
        hour = (hour % 12) + (12 if meridiem == "pm" else 0)
        return f" t{hour:02d}{minute:02d} "

    def _repl_24h(m: re.Match[str]) -> str:
        nonlocal used_no_time
        if m.group(1) or "." in m.group(0):
            used_no_time = True
        hour = int(m.group(2))
        minute = int(m.group(3))
        return f" t{hour:02d}{minute:02d} "

    def _repl_kl_hour(m: re.Match[str]) -> str:
        nonlocal used_no_time
        used_no_time = True
        hour = int(m.group(1))
        return f" t{hour:02d}00 "

    out = _TIME_12H_RE.sub(_repl_12h, text)
    out = _TIME_24H_RE.sub(_repl_24h, out)
    out = _TIME_KL_HOUR_RE.sub(_repl_kl_hour, out)
    return out, used_no_time


def _canonicalize_genre(raw: str) -> tuple[str, bool]:
    """Normalize Norwegian genre prefixes/roots to canonical English form."""
    tokens = norm_bilingual(raw).split()
    if not tokens:
        return "", False
    used_no = False
    out: list[str] = []
    for idx, tok in enumerate(tokens):
        if idx == 0 and tok in _GENRE_PREFIX_NO_TO_EN:
            out.append(_GENRE_PREFIX_NO_TO_EN[tok])
            used_no = True
        elif tok in _GENRE_TOKEN_NO_TO_EN:
            out.append(_GENRE_TOKEN_NO_TO_EN[tok])
            used_no = True
        else:
            out.append(tok)
    return " ".join(out), used_no


def _canonicalize_location(raw: str) -> tuple[tuple[str, ...], bool]:
    """Canonicalize comma/slash-separated location segments to English."""
    raw_parts = [p.strip() for p in _LOCATION_SPLIT_RE.split(raw.strip()) if p.strip()]
    if not raw_parts:
        return (), False
    canon_parts: list[str] = []
    used_no = False
    for part in raw_parts:
        nk = norm_bilingual(part)
        if not nk:
            continue
        if nk in _LOCATION_NO_TO_EN:
            canon_parts.append(_LOCATION_NO_TO_EN[nk])
            used_no = True
        elif nk in _LOCATION_EN_ALIASES:
            canon_parts.append(_LOCATION_EN_ALIASES[nk])
        else:
            canon_parts.append(nk)
    return tuple(canon_parts), used_no


def _match_location_parts(
    parts_a: tuple[str, ...],
    used_no_a: bool,
    parts_b: tuple[str, ...],
    used_no_b: bool,
) -> BilingualMatchKind | None:
    if not parts_a or not parts_b:
        return None

    matched = False
    if parts_a == parts_b:
        matched = True
    elif len(parts_a) == 2 and len(parts_b) == 1:
        matched = parts_a[0] == parts_b[0] and parts_b[0] not in _KNOWN_COUNTRIES
    elif len(parts_b) == 2 and len(parts_a) == 1:
        matched = parts_b[0] == parts_a[0] and parts_a[0] not in _KNOWN_COUNTRIES

    if not matched:
        return None
    return "cross_language" if used_no_a != used_no_b else "alias"


def _extract_bilingual_tokens(raw: str, *, normalize_time: bool) -> tuple[set[str], set[str], bool]:
    text = raw
    used_no = False
    if normalize_time:
        text, used_no_time = _normalize_times(text)
        used_no = used_no or used_no_time

    content: set[str] = set()
    times: set[str] = set()

    for raw_word in re.findall(r"[a-zA-ZæøåÆØÅäöüÄÖÜß0-9]+", text):
        low = raw_word.lower()
        if low in _NO_DIACRITIC_CONTENT_TO_EN:
            content.update(_NO_DIACRITIC_CONTENT_TO_EN[low])
            used_no = True
            continue
        tok = norm_bilingual(raw_word)
        if not tok:
            continue
        if _TIME_TOKEN_RE.match(tok):
            times.add(tok)
            content.add(tok)
            continue
        if tok in _SHARED_STOPWORDS or tok in _EN_STOPWORDS:
            continue
        if tok in _NO_CONTENT_TO_EN:
            content.update(_NO_CONTENT_TO_EN[tok])
            used_no = True
            continue
        if tok in _NO_STOPWORDS:
            used_no = True
            continue
        if tok in _EN_COMPOUND_SYNONYMS:
            content.update(_EN_COMPOUND_SYNONYMS[tok])
        elif len(tok) >= 2:
            content.add(tok)

    return content, times, used_no


def _match_layer_b_tokens(
    tokens_a: set[str],
    times_a: set[str],
    has_no_a: bool,
    tokens_b: set[str],
    times_b: set[str],
    has_no_b: bool,
) -> BilingualMatchKind | None:
    # Layer B only bridges across languages (one Norwegian side, one English side).
    if has_no_a == has_no_b:
        return None
    if not tokens_a or not tokens_b:
        return None
    # Never merge entries that specify different clock times.
    if times_a and times_b and times_a != times_b:
        return None

    shared = len(tokens_a & tokens_b)
    if shared < 2:
        return None
    union = len(tokens_a | tokens_b)
    jaccard = shared / union
    dice = (2 * shared) / (len(tokens_a) + len(tokens_b))
    if jaccard >= 0.55 or (shared >= 3 and dice >= 0.65):
        return "cross_language"
    return None


class BilingualFieldMatcher:
    """Memoizes per-value lookups so pairwise checks stay O(N * M) instead of O(N^2 * M)."""

    def __init__(self, field_name: str, near_dup_fn: Callable[[str, str], bool]) -> None:
        self._field_name = field_name
        self._near_dup_fn = near_dup_fn
        self._index = _ALIAS_INDEXES.get(field_name)
        self._normalize_time = field_name in {"listening_place", "year_as_book"}
        self._alias_cache: dict[str, tuple[int, AliasSide] | None] = {}
        self._exact_cache: dict[str, tuple[int, AliasSide] | None] = {}
        self._genre_cache: dict[str, tuple[str, bool]] = {}
        self._location_cache: dict[str, tuple[tuple[str, ...], bool]] = {}
        self._tokens_cache: dict[str, tuple[set[str], set[str], bool]] = {}

    def _lookup_alias(self, raw: str) -> tuple[int, AliasSide] | None:
        assert self._index is not None
        if raw not in self._alias_cache:
            self._alias_cache[raw] = self._index.lookup(raw, self._near_dup_fn)
        return self._alias_cache[raw]

    def _lookup_exact(self, raw: str) -> tuple[int, AliasSide] | None:
        assert self._index is not None
        if raw not in self._exact_cache:
            self._exact_cache[raw] = self._index.lookup_exact(raw)
        return self._exact_cache[raw]

    def _canonical_genre(self, raw: str) -> tuple[str, bool]:
        if raw not in self._genre_cache:
            self._genre_cache[raw] = _canonicalize_genre(raw)
        return self._genre_cache[raw]

    def _canonical_location(self, raw: str) -> tuple[tuple[str, ...], bool]:
        if raw not in self._location_cache:
            self._location_cache[raw] = _canonicalize_location(raw)
        return self._location_cache[raw]

    def _bilingual_tokens(self, raw: str) -> tuple[set[str], set[str], bool]:
        if raw not in self._tokens_cache:
            self._tokens_cache[raw] = _extract_bilingual_tokens(
                raw, normalize_time=self._normalize_time
            )
        return self._tokens_cache[raw]

    def are_distinct(self, raw_a: str, raw_b: str) -> bool:
        if self._index is not None:
            hit_a = self._lookup_exact(raw_a)
            hit_b = self._lookup_exact(raw_b)
            if hit_a is not None and hit_b is not None and hit_a[0] != hit_b[0]:
                return True

        if self._field_name == "audio_twin_location":
            parts_a, _ = self._canonical_location(raw_a)
            parts_b, _ = self._canonical_location(raw_b)
            if len(parts_a) == 2 and len(parts_b) == 2:
                city_same = parts_a[0] == parts_b[0] or self._near_dup_fn(parts_a[0], parts_b[0])
                country_same = parts_a[1] == parts_b[1] or self._near_dup_fn(
                    parts_a[1], parts_b[1]
                )
                if not (city_same and country_same):
                    return True
            elif (
                len(parts_a) == 1
                and len(parts_b) == 1
                and parts_a[0] != parts_b[0]
                and parts_a[0] in _KNOWN_COUNTRIES
                and parts_b[0] in _KNOWN_COUNTRIES
            ):
                return True

        return False

    def match(self, raw_a: str, raw_b: str) -> BilingualMatchKind | None:
        if self._field_name == "audio_twin_location":
            parts_a, used_no_a = self._canonical_location(raw_a)
            parts_b, used_no_b = self._canonical_location(raw_b)
            return _match_location_parts(parts_a, used_no_a, parts_b, used_no_b)

        if self._index is not None:
            hit_a = self._lookup_alias(raw_a)
            hit_b = self._lookup_alias(raw_b)
            if hit_a is not None and hit_b is not None:
                if hit_a[0] == hit_b[0]:
                    return "cross_language" if hit_a[1] != hit_b[1] else "alias"
                # If both matched distinct groups exactly, don't fall through to Layer B.
                if self._lookup_exact(raw_a) is not None and self._lookup_exact(raw_b) is not None:
                    return None

        if self._field_name == "top_genres":
            canon_a, used_no_a = self._canonical_genre(raw_a)
            canon_b, used_no_b = self._canonical_genre(raw_b)
            if canon_a and canon_a == canon_b:
                return "cross_language" if used_no_a != used_no_b else "alias"

        if self._field_name not in _LAYER_B_FIELDS:
            return None
        tokens_a, times_a, has_no_a = self._bilingual_tokens(raw_a)
        tokens_b, times_b, has_no_b = self._bilingual_tokens(raw_b)
        return _match_layer_b_tokens(tokens_a, times_a, has_no_a, tokens_b, times_b, has_no_b)


def are_distinct_known_values(
    field_name: str, raw_a: str, raw_b: str, near_dup_fn: Callable[[str, str], bool]
) -> bool:
    """Prevent same-language fuzzy matching from collapsing distinct known concepts."""
    return BilingualFieldMatcher(field_name, near_dup_fn).are_distinct(raw_a, raw_b)


def match_bilingual_or_alias(
    field_name: str,
    raw_a: str,
    raw_b: str,
    near_dup_fn: Callable[[str, str], bool],
) -> BilingualMatchKind | None:
    """Return 'cross_language', 'alias', or None for two raw field values."""
    return BilingualFieldMatcher(field_name, near_dup_fn).match(raw_a, raw_b)

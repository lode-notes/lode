"""Build Lode's compact lexicon from the upstream 2025 WN-LMF release."""

import gzip
import hashlib
import json
from pathlib import Path
import sys
import unicodedata
import xml.etree.ElementTree as ET


SOURCE_SHA256 = "9ca6d1dcb75f822fdd66617f7d9da48142ace38dd544d6ad5e2feca1674ad3fe"
PUNCTUATION = str.maketrans({"’": "'", "‐": "-", "‑": "-"})
DESTINATION = Path(__file__).resolve().parents[1] / (
    "src/plugins/word-lookup/english-wordnet-2025.json.gz"
)


def normalize(text):
    return " ".join(unicodedata.normalize("NFKC", text).translate(PUNCTUATION).lower().split())


def pack(source):
    if hashlib.sha256(source.read_bytes()).hexdigest() != SOURCE_SHA256:
        raise ValueError("Expected the original Open English WordNet 2025 XML gzip archive.")
    with gzip.open(source, "rb") as input_file:
        lexicon = ET.parse(input_file).getroot().find("Lexicon")

    senses = []
    offsets = {}
    for synset in lexicon.findall("Synset"):
        offsets[synset.attrib["id"]] = len(senses)
        gloss = " ".join(" ".join(text.itertext()).strip() for text in synset.findall("Definition"))
        senses.append([synset.attrib["partOfSpeech"], gloss, []])

    terms = {}
    for entry in lexicon.findall("LexicalEntry"):
        lemma = entry.find("Lemma").attrib["writtenForm"]
        indices = [offsets[sense.attrib["synset"]] for sense in entry.findall("Sense")]
        for index in indices:
            senses[index][2].append(lemma)
        for form in [lemma, *(item.attrib["writtenForm"] for item in entry.findall("Form"))]:
            term = normalize(form)
            indexed = terms.setdefault(term, [])
            indexed.extend(index for index in indices if index not in indexed)

    # Retain definitions, synonym groups and inflected forms. Omit the semantic
    # graph, corpus annotations and examples, which the lookup UI does not use.
    data = json.dumps({"terms": terms, "senses": senses}, ensure_ascii=False, separators=(",", ":"))
    with DESTINATION.open("wb") as output:
        with gzip.GzipFile(filename="", mode="wb", fileobj=output, mtime=0) as compressed:
            compressed.write(data.encode("utf-8"))
    print(f"{len(terms):,} lookup forms, {len(senses):,} senses, {DESTINATION.stat().st_size:,} bytes")


if __name__ == "__main__":
    pack(Path(sys.argv[1]))

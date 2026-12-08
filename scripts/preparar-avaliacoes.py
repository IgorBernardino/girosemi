"""Build the private Giro lookup from Auto Avaliar's Excel reports."""

import argparse
from collections import defaultdict
from datetime import datetime
import gzip
import hashlib
import hmac
import json
from pathlib import Path
import re
import secrets
import unicodedata

from openpyxl import load_workbook


def clean(value):
    return " ".join(str(value).split()) if value is not None else ""


def column(value):
    return "".join(c for c in unicodedata.normalize("NFD", clean(value).casefold()) if not unicodedata.combining(c))


def plate_key(value):
    plate = re.sub(r"[\s-]", "", clean(value).upper())
    if not re.fullmatch(r"[A-Z]{3}[0-9][A-Z0-9][0-9]{2}", plate):
        return ""
    return plate[:4] + plate[4].translate(str.maketrans("0123456789", "ABCDEFGHIJ")) + plate[5:]


def timestamp(value):
    if isinstance(value, datetime):
        return value
    for fmt in ("%d/%m/%Y %H:%M:%S", "%d/%m/%Y", "%Y-%m-%d %H:%M:%S"):
        try:
            return datetime.strptime(clean(value), fmt)
        except ValueError:
            continue
    return None


def amount(value):
    text = clean(value).replace("R$", "").strip()
    if "," in text:
        text = text.replace(".", "").replace(",", ".")
    if not re.fullmatch(r"[0-9]+(?:\.[0-9]+)?", text):
        return None
    result = float(text)
    return result if result <= 1_000_000_000 else None


def rows(file):
    names = {
        "id": "id avaliacao", "plate": "placa da avaliacao", "date": "data de avaliacao",
        "created": "data de criacao", "brand": "marca", "model": "modelo", "version": "versao",
        "year": "ano modelo", "km": "km", "fipe": "fipe", "fipeCode": "codigo fipe",
        "appraisal": "valor avaliado", "expenses": "gasto previsto", "store": "lojas", "status": "status",
    }
    book = load_workbook(file, read_only=True, data_only=True)
    try:
        data = book.active.values
        fields = {column(value): index for index, value in enumerate(next(data)) if value is not None}
        missing = set(names.values()) - fields.keys()
        if missing:
            raise ValueError(f"{file.name}: colunas ausentes: {', '.join(sorted(missing))}")
        indices = {key: fields[label] for key, label in names.items()}
        for values in data:
            yield {key: values[index] if index < len(values) else None for key, index in indices.items()}
    finally:
        book.close()


def build(reports, key):
    def lookup_key(value):
        return hmac.new(key, value.encode("ascii"), hashlib.sha256).hexdigest()[:24]

    by_plate = defaultdict(dict)
    tails = defaultdict(set)
    dates = set()
    for report in reports:
        for row in rows(report):
            plate = plate_key(row["plate"])
            identifier = clean(row["id"])
            when = timestamp(row["date"]) or timestamp(row["created"])
            if not plate or not re.fullmatch(r"[0-9]{1,15}", identifier) or not when:
                continue
            record = {k: clean(row[k])[:150] for k in ("brand", "model", "version", "store", "status")}
            if not record["model"]:
                continue
            when_date = when.date().isoformat()
            dates.add(when_date)
            year = clean(row["year"])
            code = clean(row["fipeCode"])
            km = amount(row["km"])
            record.update(
                id=identifier, date=when_date, year=year if re.fullmatch(r"[0-9]{4}", year) else "",
                km=int(km) if km is not None and km.is_integer() else None,
                fipe=amount(row["fipe"]), fipeCode=code if re.fullmatch(r"[0-9]{6}-[0-9]", code) else "",
                appraisal=amount(row["appraisal"]), expenses=amount(row["expenses"]),
            )
            digest = lookup_key(plate)
            tails[lookup_key("suffix:" + plate[-4:])].add(digest)
            current = by_plate[digest].get(identifier)
            if current is None or when >= current[0]:
                by_plate[digest][identifier] = (when, record)
    if not dates:
        raise ValueError("Nenhuma avaliação com placa válida nos relatórios.")
    index = {}
    for digest, candidates in by_plate.items():
        order = sorted(candidates.values(), key=lambda item: (item[0], int(item[1]["id"])), reverse=True)
        index[digest] = [record for _, record in order[:5]]
    return {
        "firstDate": min(dates), "lastDate": max(dates), "index": index,
        "tails": {digest: sorted(plates) for digest, plates in tails.items()},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="Pasta com os relatórios .xlsx")
    parser.add_argument("output", type=Path, help="Caminho do índice privado .json.gz")
    args = parser.parse_args()
    reports = sorted(args.directory.glob("*.xlsx"))
    key = secrets.token_bytes(32)
    result = build(reports, key)
    with gzip.open(args.output, "wt", encoding="utf-8", compresslevel=9) as data:
        json.dump(result, data, ensure_ascii=False, separators=(",", ":"))
    args.output.with_suffix(".key").write_text(key.hex(), encoding="ascii")
    print(f"{len(reports)} relatórios · {len(result['index'])} placas · {result['firstDate']} a {result['lastDate']}")


if __name__ == "__main__":
    main()

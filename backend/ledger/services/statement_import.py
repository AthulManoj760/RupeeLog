import csv
import hashlib
import io
import re
from datetime import datetime

from django.db import IntegrityError

from ledger.models import Account, Transaction, User

from .categorizer import suggest_category
from .money import inr_to_paise

DATE_FORMATS = (
    "%Y-%m-%d",
    "%d-%m-%Y",
    "%d/%m/%Y",
    "%d/%m/%y",
    "%d %b %Y",
    "%d %B %Y",
    "%m/%d/%Y",
)


def parse_date(raw: str):
    cleaned = (raw or "").strip()
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(cleaned, fmt).date()
        except ValueError:
            continue
    return None


def make_fingerprint(occurred_on, kind: str, amount_paise: int, merchant: str, account_id: int) -> str:
    payload = f"{occurred_on.isoformat()}|{kind}|{amount_paise}|{merchant.strip().lower()}|{account_id}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def parse_csv_rows(content: str) -> list[dict]:
    """Parse flexible bank CSV formats (date, description/narration/merchant, amount or debit/credit)."""
    reader = csv.DictReader(io.StringIO(content))
    rows: list[dict] = []
    for raw_row in reader:
        norm = {str(k).strip().lower(): (v or "").strip() for k, v in raw_row.items() if k}
        date_val = norm.get("date") or norm.get("txn date") or norm.get("transaction date") or norm.get("value date") or ""
        desc = (
            norm.get("description")
            or norm.get("narration")
            or norm.get("merchant")
            or norm.get("particulars")
            or norm.get("remarks")
            or ""
        )
        occurred_on = parse_date(date_val)
        if not occurred_on or not desc:
            continue

        amount_paise = 0
        kind = "expense"
        if norm.get("debit") or norm.get("withdrawal") or norm.get("credit") or norm.get("deposit"):
            debit_raw = norm.get("debit") or norm.get("withdrawal") or ""
            credit_raw = norm.get("credit") or norm.get("deposit") or ""
            try:
                if credit_raw and inr_to_paise(credit_raw) > 0:
                    amount_paise = inr_to_paise(credit_raw)
                    kind = "income"
                elif debit_raw and inr_to_paise(debit_raw) > 0:
                    amount_paise = inr_to_paise(debit_raw)
                    kind = "expense"
            except ValueError:
                continue
        else:
            amt_raw = norm.get("amount") or ""
            if not amt_raw:
                continue
            try:
                signed = inr_to_paise(amt_raw)
            except ValueError:
                continue
            if signed == 0:
                continue
            kind = norm.get("type", "").lower() or ("income" if signed > 0 else "expense")
            if kind not in ("income", "expense"):
                kind = "expense"
            amount_paise = abs(signed)

        if amount_paise > 0:
            rows.append({
                "occurred_on": occurred_on,
                "merchant": desc[:120],
                "kind": kind,
                "amount_paise": amount_paise,
            })
    return rows


def parse_pdf_rows(pdf_bytes: bytes) -> list[dict]:
    """Extract statement lines from a PDF bank statement using PyMuPDF."""
    import fitz  # PyMuPDF

    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    full_text = "\n".join(page.get_text("text") for page in doc)
    doc.close()

    rows: list[dict] = []
    line_pattern = re.compile(
        r"(\d{2}[/-]\d{2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2})\s+(.+?)\s+([+-]?\s*(?:\d{1,3}(?:,\d{2,3})*|\d+)\.\d{2})(?:\s+(CR|DR|credit|debit))?$",
        re.I,
    )
    for line in full_text.splitlines():
        m = line_pattern.search(line.strip())
        if not m:
            continue
        occurred_on = parse_date(m.group(1))
        if not occurred_on:
            continue
        desc = m.group(2).strip()[:120]
        try:
            signed = inr_to_paise(m.group(3))
        except ValueError:
            continue
        if signed == 0:
            continue
        tag = (m.group(4) or "").lower()
        if tag in ("cr", "credit") or signed > 0 and tag == "":
            kind = "income" if tag in ("cr", "credit") else ("expense" if "upi" in desc.lower() or "pos" in desc.lower() else "income")
        else:
            kind = "expense"
        if tag in ("dr", "debit") or signed < 0:
            kind = "expense"
        rows.append({
            "occurred_on": occurred_on,
            "merchant": desc,
            "kind": kind,
            "amount_paise": abs(signed),
        })
    return rows


def import_rows_for_user(user: User, account: Account, rows: list[dict], source: str) -> dict:
    """Persist parsed statement rows with SHA-256 fingerprint duplicate detection."""
    imported = 0
    duplicates = 0
    items = []
    for row in rows:
        fp = make_fingerprint(row["occurred_on"], row["kind"], row["amount_paise"], row["merchant"], account.id)
        if Transaction.objects.filter(user=user, external_fingerprint=fp).exists():
            duplicates += 1
            continue
        cat = suggest_category(user, row["merchant"], kind=row["kind"])
        try:
            txn = Transaction.objects.create(
                user=user,
                account=account,
                category=cat,
                kind=row["kind"],
                amount_paise=row["amount_paise"],
                merchant=row["merchant"],
                note=f"Imported from {source.upper()}",
                occurred_on=row["occurred_on"],
                source=source,
                external_fingerprint=fp,
            )
            imported += 1
            items.append(txn.id)
        except IntegrityError:
            duplicates += 1
    return {
        "total_parsed": len(rows),
        "imported": imported,
        "duplicates_skipped": duplicates,
        "transaction_ids": items,
    }

import re

from django.utils import timezone

from ledger.models import User

from .categorizer import suggest_category
from .money import inr_to_paise
from .statement_import import parse_date


def parse_receipt_text(user: User, text: str) -> dict:
    """Parse OCR text extracted from a receipt or UPI screenshot."""
    lines = [ln.strip() for ln in (text or "").splitlines() if ln.strip()]
    joined = "\n".join(lines)

    # Extract amount (prefer "Total", "Paid", "Amount" lines first)
    amount_paise = None
    priority_re = re.compile(r"(?:total|grand\s*total|paid|amount|debited)[^\d₹]{0,12}₹?\s*(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)", re.I)
    m = priority_re.search(joined)
    if m:
        amount_paise = inr_to_paise(m.group(1))
    else:
        any_amt = re.findall(r"₹\s*(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)", joined)
        if any_amt:
            parsed = [inr_to_paise(a) for a in any_amt]
            amount_paise = max(parsed) if parsed else None

    # Extract UPI reference if present
    upi_ref_match = re.search(r"(?:upi\s*ref(?:erence)?|utr|ref\s*no)[:\s#-]*(\d{10,16})", joined, re.I)
    upi_ref = upi_ref_match.group(1) if upi_ref_match else ""

    # Extract merchant ("Paid to X" for UPI screenshots, else first clean header line)
    merchant = ""
    paid_to = re.search(r"paid\s+to\s+([A-Za-z0-9 &.'_-]{2,60})", joined, re.I)
    if paid_to:
        merchant = paid_to.group(1).strip()
    elif lines:
        merchant = next((ln[:80] for ln in lines if not re.match(r"^[₹\d\s.,:/-]+$", ln)), lines[0][:80])

    # Extract date
    occurred_on = timezone.localdate()
    date_match = re.search(r"(\d{2}[/-]\d{2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})", joined)
    if date_match:
        parsed_date = parse_date(date_match.group(1))
        if parsed_date:
            occurred_on = parsed_date

    category = suggest_category(user, merchant, kind="expense")
    return {
        "amount_paise": amount_paise,
        "merchant": merchant,
        "occurred_on": occurred_on.isoformat(),
        "upi_ref": upi_ref,
        "category_id": category.id if category else None,
        "category_name": category.name if category else None,
        "raw_text": joined[:2000],
    }


def run_ocr_on_image(image_bytes: bytes) -> str:
    """Run local Tesseract OCR when pytesseract is installed; otherwise raise clear error."""
    import io

    from PIL import Image
    import pytesseract

    image = Image.open(io.BytesIO(image_bytes))
    return pytesseract.image_to_string(image)

import re
from datetime import timedelta

from django.utils import timezone

from ledger.models import Account, User

from .categorizer import suggest_category
from .money import inr_to_paise

INCOME_HINTS = {"salary", "stipend", "refund", "cashback", "freelance", "received", "credited", "income"}
DEFAULT_ACCOUNT_ALIASES = {
    "gpay": ("wallet", "bank"),
    "phonepe": ("wallet", "bank"),
    "paytm": ("wallet", "bank"),
    "upi": ("bank", "wallet"),
    "cash": ("cash",),
    "wallet": ("wallet",),
    "bank": ("bank",),
    "hdfc": ("bank",),
    "sbi": ("bank",),
    "icici": ("bank",),
    "axis": ("bank",),
    "card": ("credit", "bank"),
}


def parse_quick_add(user: User, raw_text: str) -> dict:
    """Parse natural quick-add input like 'chai 20 gpay' or '+50000 salary sbi'."""
    text = (raw_text or "").strip()
    if not text:
        raise ValueError("Please enter a description and amount, e.g. 'chai 20 gpay'.")

    # Detect explicit sign or income keyword
    lower = text.lower()
    is_income = text.lstrip().startswith("+") or any(re.search(rf"\b{h}\b", lower) for h in INCOME_HINTS)
    kind = "income" if is_income else "expense"

    # Extract amount (supports ₹, commas, decimals)
    amt_match = re.search(r"[+-]?\s*₹?\s*(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)", text)
    if not amt_match:
        raise ValueError("Could not find an amount in your entry. Try 'chai 20 gpay'.")
    amount_paise = inr_to_paise(amt_match.group(1))
    if amount_paise <= 0:
        raise ValueError("Amount must be greater than zero.")

    # Remaining text after removing amount token
    remainder = (text[: amt_match.start()] + " " + text[amt_match.end() :]).strip()

    # Date hints
    occurred_on = timezone.localdate()
    if re.search(r"\byesterday\b", remainder, flags=re.I):
        occurred_on = occurred_on - timedelta(days=1)
        remainder = re.sub(r"\byesterday\b", "", remainder, flags=re.I).strip()
    elif re.search(r"\btoday\b", remainder, flags=re.I):
        remainder = re.sub(r"\btoday\b", "", remainder, flags=re.I).strip()

    # Match account by explicit name or alias
    accounts = list(Account.objects.filter(user=user))
    matched_account: Account | None = None
    tokens = remainder.split()
    kept_tokens: list[str] = []

    for token in tokens:
        t_low = token.lower().strip(",.")
        if matched_account is None:
            for acc in accounts:
                alias_list = [a.strip().lower() for a in acc.aliases.split(",") if a.strip()]
                if t_low == acc.name.lower() or t_low in alias_list:
                    matched_account = acc
                    break
            if matched_account is None and t_low in DEFAULT_ACCOUNT_ALIASES:
                for kind_hint in DEFAULT_ACCOUNT_ALIASES[t_low]:
                    found = next((a for a in accounts if a.kind == kind_hint), None)
                    if found:
                        matched_account = found
                        break
            if matched_account is not None:
                continue
        kept_tokens.append(token)

    if matched_account is None:
        matched_account = next((a for a in accounts if a.is_default), accounts[0] if accounts else None)

    merchant = " ".join(kept_tokens).strip(" -+,")
    if not merchant:
        merchant = "Income" if kind == "income" else "Expense"
    merchant = merchant[:1].upper() + merchant[1:]

    category = suggest_category(user, merchant, kind=kind)

    return {
        "raw": text,
        "kind": kind,
        "amount_paise": amount_paise,
        "merchant": merchant,
        "note": "",
        "occurred_on": occurred_on.isoformat(),
        "account_id": matched_account.id if matched_account else None,
        "account_name": matched_account.name if matched_account else None,
        "category_id": category.id if category else None,
        "category_name": category.name if category else None,
    }

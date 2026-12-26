from decimal import Decimal, InvalidOperation, ROUND_HALF_UP


def inr_to_paise(value: str | int | Decimal) -> int:
    """Convert an INR amount (string, int, or Decimal) to integer paise without float math."""
    if isinstance(value, bool):
        raise ValueError("Invalid monetary value.")
    if isinstance(value, float):
        # Convert via str to avoid binary float artifacts if a caller accidentally passes float.
        raw = str(value)
    else:
        raw = str(value).strip()
    raw = raw.replace("₹", "").replace(",", "").replace(" ", "")
    if not raw:
        raise ValueError("Amount is required.")
    try:
        dec = Decimal(raw)
    except InvalidOperation as exc:
        raise ValueError(f"Invalid amount: {value}") from exc
    if not dec.is_finite():
        raise ValueError("Amount must be finite.")
    paise = (dec * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    return int(paise)


def paise_to_inr_str(paise: int) -> str:
    """Format integer paise as exact decimal INR string (e.g. 12345 -> '123.45')."""
    sign = "-" if paise < 0 else ""
    abs_p = abs(int(paise))
    rupees, rem = divmod(abs_p, 100)
    return f"{sign}{rupees}.{rem:02d}"


def format_inr(paise: int, show_paise: bool | None = None) -> str:
    """Format integer paise using Indian numbering (e.g. ₹1,23,456)."""
    sign = "-" if paise < 0 else ""
    abs_p = abs(int(paise))
    rupees, rem = divmod(abs_p, 100)
    s = str(rupees)
    if len(s) > 3:
        head = s[:-3]
        tail = s[-3:]
        parts = []
        while len(head) > 2:
            parts.insert(0, head[-2:])
            head = head[:-2]
        if head:
            parts.insert(0, head)
        formatted = ",".join(parts) + "," + tail
    else:
        formatted = s
    include_paise = (rem != 0) if show_paise is None else show_paise
    if include_paise:
        return f"{sign}₹{formatted}.{rem:02d}"
    return f"{sign}₹{formatted}"

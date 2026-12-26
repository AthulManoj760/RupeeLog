from urllib.parse import quote

from ledger.models import Group

from .money import paise_to_inr_str


def compute_equal_shares(total_paise: int, member_ids: list[int]) -> dict[str, int]:
    """Divide total_paise equally across member_ids, distributing remainder paise deterministically."""
    if not member_ids:
        raise ValueError("At least one member is required.")
    if total_paise <= 0:
        raise ValueError("Total must be greater than zero.")
    base, remainder = divmod(total_paise, len(member_ids))
    shares: dict[str, int] = {}
    for idx, mid in enumerate(member_ids):
        shares[str(mid)] = base + (1 if idx < remainder else 0)
    return shares


def build_upi_link(upi_id: str, payee_name: str, amount_paise: int, note: str = "RupeeLog settlement") -> str:
    """Build an NPCI-compliant upi://pay deep link for QR or one-tap settlement."""
    if not upi_id:
        return ""
    am = paise_to_inr_str(amount_paise)
    return f"upi://pay?pa={quote(upi_id)}&pn={quote(payee_name)}&am={am}&cu=INR&tn={quote(note)}"


def simplify_group_balances(group: Group) -> dict:
    """Compute net balances and minimum-transfer simplified 'who owes whom' list in integer paise."""
    members = {m.id: m for m in group.members.all()}
    net: dict[int, int] = {mid: 0 for mid in members}

    for split in group.splits.all():
        net[split.paid_by_id] = net.get(split.paid_by_id, 0) + int(split.total_paise)
        for mid_str, share_p in (split.shares_json or {}).items():
            mid = int(mid_str)
            net[mid] = net.get(mid, 0) - int(share_p)

    for settlement in group.settlements.all():
        net[settlement.from_member_id] = net.get(settlement.from_member_id, 0) + int(settlement.amount_paise)
        net[settlement.to_member_id] = net.get(settlement.to_member_id, 0) - int(settlement.amount_paise)

    creditors = sorted([[mid, bal] for mid, bal in net.items() if bal > 0], key=lambda x: -x[1])
    debtors = sorted([[mid, -bal] for mid, bal in net.items() if bal < 0], key=lambda x: -x[1])

    transfers = []
    i = j = 0
    while i < len(debtors) and j < len(creditors):
        d_id, d_amt = debtors[i]
        c_id, c_amt = creditors[j]
        pay = min(d_amt, c_amt)
        if pay > 0:
            d_member = members.get(d_id)
            c_member = members.get(c_id)
            transfers.append({
                "from_member_id": d_id,
                "from_name": d_member.name if d_member else f"Member {d_id}",
                "to_member_id": c_id,
                "to_name": c_member.name if c_member else f"Member {c_id}",
                "to_upi_id": c_member.upi_id if c_member else "",
                "amount_paise": pay,
                "upi_link": build_upi_link(
                    c_member.upi_id if c_member else "",
                    c_member.name if c_member else "Member",
                    pay,
                    f"RupeeLog {group.name}",
                ),
            })
        debtors[i][1] -= pay
        creditors[j][1] -= pay
        if debtors[i][1] == 0:
            i += 1
        if creditors[j][1] == 0:
            j += 1

    balances = [
        {
            "member_id": mid,
            "name": m.name,
            "upi_id": m.upi_id,
            "net_paise": net.get(mid, 0),
        }
        for mid, m in members.items()
    ]
    return {"balances": balances, "simplified": transfers}

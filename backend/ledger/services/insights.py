import calendar
import re
from datetime import date

from django.db.models import Sum
from django.utils import timezone

from ledger.models import Account, Budget, Category, RecurringRule, Transaction, User

from .money import format_inr

MONTH_NAMES = {
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}


def compute_account_balances(user: User) -> list[dict]:
    """Compute exact integer-paise balance per account from opening balance + ledger entries."""
    accounts = list(Account.objects.filter(user=user))
    results = []
    for acc in accounts:
        inc = (
            Transaction.objects.filter(user=user, account=acc, kind=Transaction.Kind.INCOME)
            .aggregate(total=Sum("amount_paise"))["total"]
            or 0
        )
        exp = (
            Transaction.objects.filter(user=user, account=acc, kind=Transaction.Kind.EXPENSE)
            .aggregate(total=Sum("amount_paise"))["total"]
            or 0
        )
        tr_out = (
            Transaction.objects.filter(user=user, account=acc, kind=Transaction.Kind.TRANSFER)
            .aggregate(total=Sum("amount_paise"))["total"]
            or 0
        )
        tr_in = (
            Transaction.objects.filter(user=user, to_account=acc, kind=Transaction.Kind.TRANSFER)
            .aggregate(total=Sum("amount_paise"))["total"]
            or 0
        )
        current = int(acc.opening_balance_paise) + int(inc) - int(exp) - int(tr_out) + int(tr_in)
        results.append({
            "id": acc.id,
            "name": acc.name,
            "kind": acc.kind,
            "institution": acc.institution,
            "last4": acc.last4,
            "opening_balance_paise": int(acc.opening_balance_paise),
            "current_balance_paise": current,
            "is_default": acc.is_default,
            "aliases": acc.aliases,
        })
    return results


def _month_bounds(year: int, month: int) -> tuple[date, date]:
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, 1), date(year, month, last_day)


def compute_budget_status_and_safe_to_spend(user: User, today: date | None = None) -> dict:
    """Compute monthly/category budget alerts (80%/100%) and safe-to-spend today in paise."""
    today = today or timezone.localdate()
    month_key = f"{today.year:04d}-{today.month:02d}"
    start, end = _month_bounds(today.year, today.month)
    days_left = max(1, (end - today).days + 1)

    txns = Transaction.objects.filter(user=user, occurred_on__range=(start, end))
    month_income = int(txns.filter(kind="income").aggregate(t=Sum("amount_paise"))["t"] or 0)
    month_expense = int(txns.filter(kind="expense").aggregate(t=Sum("amount_paise"))["t"] or 0)

    budgets = list(Budget.objects.filter(user=user, month=month_key).select_related("category"))
    overall_budget = next((b for b in budgets if b.category_id is None), None)
    overall_limit = int(overall_budget.limit_paise) if overall_budget else month_income

    alerts = []
    budget_items = []
    for b in budgets:
        if b.category_id is None:
            spent = month_expense
            label = "Monthly Total"
        else:
            spent = int(txns.filter(kind="expense", category_id=b.category_id).aggregate(t=Sum("amount_paise"))["t"] or 0)
            label = b.category.name if b.category else "Category"
        limit_p = int(b.limit_paise)
        pct = (spent * 100) // limit_p if limit_p > 0 else 0
        level = "ok"
        if pct >= 100:
            level = "critical"
            alerts.append({"level": "100", "label": label, "message": f"{label} reached {pct}% of budget ({format_inr(spent)} / {format_inr(limit_p)})."})
        elif pct >= 80:
            level = "warning"
            alerts.append({"level": "80", "label": label, "message": f"{label} is at {pct}% of budget ({format_inr(spent)} / {format_inr(limit_p)})."})
        budget_items.append({
            "id": b.id,
            "month": b.month,
            "category_id": b.category_id,
            "category_name": label,
            "limit_paise": limit_p,
            "spent_paise": spent,
            "percent": pct,
            "level": level,
        })

    # Upcoming unpaid bills from active recurring rules due within this month
    upcoming_bills = int(
        RecurringRule.objects.filter(
            user=user,
            active=True,
            kind=RecurringRule.Kind.EXPENSE,
            next_run_on__range=(today, end),
        ).aggregate(t=Sum("amount_paise"))["t"]
        or 0
    )

    money_left = overall_limit - month_expense
    safe_pool = money_left - upcoming_bills
    safe_per_day = safe_pool // days_left if days_left > 0 else safe_pool

    return {
        "month": month_key,
        "days_left": days_left,
        "month_income_paise": month_income,
        "month_expense_paise": month_expense,
        "overall_limit_paise": overall_limit,
        "money_left_paise": money_left,
        "upcoming_bills_paise": upcoming_bills,
        "safe_to_spend_today_paise": safe_per_day,
        "budgets": budget_items,
        "alerts": alerts,
    }


def compute_monthly_summary(user: User, today: date | None = None) -> dict:
    """Compare current month spending against previous month using integer paise math."""
    today = today or timezone.localdate()
    cur_start, cur_end = _month_bounds(today.year, today.month)
    prev_year, prev_month = (today.year - 1, 12) if today.month == 1 else (today.year, today.month - 1)
    prev_start, prev_end = _month_bounds(prev_year, prev_month)

    cur_txns = Transaction.objects.filter(user=user, kind="expense", occurred_on__range=(cur_start, cur_end)).select_related("category")
    prev_txns = Transaction.objects.filter(user=user, kind="expense", occurred_on__range=(prev_start, prev_end)).select_related("category")

    def group_cat(qs):
        totals: dict[str, int] = {}
        for t in qs:
            name = t.category.name if t.category else "Uncategorised"
            totals[name] = totals.get(name, 0) + int(t.amount_paise)
        return totals

    cur_cats = group_cat(cur_txns)
    prev_cats = group_cat(prev_txns)
    all_cats = sorted(set(cur_cats) | set(prev_cats), key=lambda c: -cur_cats.get(c, 0))

    highlights = []
    comparisons = []
    for cat in all_cats:
        c_amt = cur_cats.get(cat, 0)
        p_amt = prev_cats.get(cat, 0)
        if p_amt > 0:
            delta_pct = round(((c_amt - p_amt) * 100) / p_amt)
        else:
            delta_pct = 100 if c_amt > 0 else 0
        comparisons.append({
            "category": cat,
            "current_paise": c_amt,
            "previous_paise": p_amt,
            "delta_pct": delta_pct,
        })
        if c_amt > 0 and p_amt > 0 and abs(delta_pct) >= 10:
            direction = "up" if delta_pct > 0 else "down"
            highlights.append(f"{cat} is {direction} {abs(delta_pct)}% on last month ({format_inr(c_amt)} vs {format_inr(p_amt)}).")

    cur_total = sum(cur_cats.values())
    prev_total = sum(prev_cats.values())
    if not highlights and cur_total > 0:
        highlights.append(f"Total spending this month is {format_inr(cur_total)}.")

    return {
        "month": f"{today.year:04d}-{today.month:02d}",
        "previous_month": f"{prev_year:04d}-{prev_month:02d}",
        "current_total_paise": cur_total,
        "previous_total_paise": prev_total,
        "comparisons": comparisons,
        "highlights": highlights,
    }


def answer_ledger_question(user: User, question: str) -> dict:
    """Build a structured filter from natural language, then run deterministic integer-paise math."""
    q = (question or "").strip()
    lower = q.lower()
    today = timezone.localdate()

    # Determine kind
    kind = "income" if any(w in lower for w in ("earn", "income", "received", "salary")) else "expense"

    # Determine month/year filter
    month = None
    year = today.year
    year_m = re.search(r"\b(20\d{2})\b", lower)
    if year_m:
        year = int(year_m.group(1))
    for name, num in MONTH_NAMES.items():
        if re.search(rf"\b{name}\b", lower):
            month = num
            break
    if month is None and "last month" in lower:
        year, month = (today.year - 1, 12) if today.month == 1 else (today.year, today.month - 1)
    elif month is None and "this month" in lower:
        month = today.month

    # Determine category filter
    matched_category: Category | None = None
    for cat in Category.objects.filter(user=user, kind=kind):
        if re.search(rf"\b{re.escape(cat.name.lower())}\b", lower):
            matched_category = cat
            break

    # Build queryset (strictly scoped to user!)
    qs = Transaction.objects.filter(user=user, kind=kind)
    filters: dict = {"kind": kind}
    if month is not None:
        start, end = _month_bounds(year, month)
        qs = qs.filter(occurred_on__range=(start, end))
        filters["month"] = f"{year:04d}-{month:02d}"
    elif year_m:
        qs = qs.filter(occurred_on__year=year)
        filters["year"] = year
    if matched_category:
        qs = qs.filter(category=matched_category)
        filters["category"] = matched_category.name

    # Deterministic integer-paise aggregation
    total_paise = int(qs.aggregate(t=Sum("amount_paise"))["t"] or 0)
    count = qs.count()

    period_text = f"in {calendar.month_name[month]} {year}" if month else (f"in {year}" if year_m else "overall")
    cat_text = f" on {matched_category.name}" if matched_category else ""
    verb = "earned" if kind == "income" else "spent"
    answer = f"You {verb} {format_inr(total_paise)}{cat_text} {period_text} across {count} transaction{'s' if count != 1 else ''}."

    return {
        "question": q,
        "filter": filters,
        "total_paise": total_paise,
        "count": count,
        "answer": answer,
    }

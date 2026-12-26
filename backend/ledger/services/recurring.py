import calendar
from datetime import date, timedelta

from django.db import IntegrityError
from django.utils import timezone

from ledger.models import RecurringRule, Transaction


def advance_date(current: date, frequency: str) -> date:
    if frequency == RecurringRule.Frequency.DAILY:
        return current + timedelta(days=1)
    if frequency == RecurringRule.Frequency.WEEKLY:
        return current + timedelta(days=7)
    if frequency == RecurringRule.Frequency.YEARLY:
        day = min(current.day, calendar.monthrange(current.year + 1, current.month)[1])
        return date(current.year + 1, current.month, day)
    # Monthly
    next_year, next_month = (current.year + 1, 1) if current.month == 12 else (current.year, current.month + 1)
    day = min(current.day, calendar.monthrange(next_year, next_month)[1])
    return date(next_year, next_month, day)


def materialize_due_recurring_rules(as_of: date | None = None, user=None) -> int:
    """Create ledger entries for due RecurringRules idempotently using client_id keys."""
    today = as_of or timezone.localdate()
    qs = RecurringRule.objects.filter(active=True, next_run_on__lte=today).select_related("user", "account", "category")
    if user is not None:
        qs = qs.filter(user=user)
    created = 0
    for rule in qs:
        while rule.next_run_on <= today:
            client_id = f"rec-{rule.id}-{rule.next_run_on.isoformat()}"
            try:
                Transaction.objects.create(
                    user=rule.user,
                    account=rule.account,
                    category=rule.category,
                    kind=rule.kind,
                    amount_paise=rule.amount_paise,
                    merchant=rule.merchant,
                    note=rule.note or f"Recurring ({rule.frequency})",
                    occurred_on=rule.next_run_on,
                    source=Transaction.Source.RECURRING,
                    client_id=client_id,
                    recurring_rule=rule,
                )
                created += 1
            except IntegrityError:
                pass
            rule.next_run_on = advance_date(rule.next_run_on, rule.frequency)
        rule.save(update_fields=["next_run_on"])
    return created

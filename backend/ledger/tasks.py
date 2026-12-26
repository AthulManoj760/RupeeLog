try:
    from celery import shared_task
except ImportError:
    def shared_task(fn):
        fn.delay = fn
        return fn

from ledger.models import User
from ledger.services.insights import compute_monthly_summary
from ledger.services.recurring import materialize_due_recurring_rules


@shared_task
def run_recurring_rules():
    """Hourly Celery Beat task to generate due recurring transactions."""
    return {"created": materialize_due_recurring_rules()}


@shared_task
def generate_monthly_summaries():
    """Monthly Celery Beat task to precompute summaries for all active users."""
    count = 0
    for user in User.objects.filter(is_active=True):
        compute_monthly_summary(user)
        count += 1
    return {"processed_users": count}

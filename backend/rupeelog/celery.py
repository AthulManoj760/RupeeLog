import os

from celery import Celery
from celery.schedules import crontab

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "rupeelog.settings")

app = Celery("rupeelog")
app.config_from_object("django.conf:settings", namespace="CELERY")
app.autodiscover_tasks()

app.conf.beat_schedule = {
    "run-due-recurring-rules-hourly": {
        "task": "ledger.tasks.run_recurring_rules",
        "schedule": crontab(minute=0),
    },
    "generate-monthly-summaries": {
        "task": "ledger.tasks.generate_monthly_summaries",
        "schedule": crontab(day_of_month=1, hour=2, minute=0),
    },
}

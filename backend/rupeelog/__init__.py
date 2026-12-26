try:
    from .celery import app as celery_app
except ImportError:  # Celery is optional in lightweight local environments
    celery_app = None

__all__ = ("celery_app",)

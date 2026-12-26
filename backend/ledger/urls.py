from django.urls import include, path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register("accounts", views.AccountViewSet, basename="account")
router.register("categories", views.CategoryViewSet, basename="category")
router.register("category-rules", views.CategoryRuleViewSet, basename="category-rule")
router.register("transactions", views.TransactionViewSet, basename="transaction")
router.register("budgets", views.BudgetViewSet, basename="budget")
router.register("savings-goals", views.SavingsGoalViewSet, basename="savings-goal")
router.register("recurring-rules", views.RecurringRuleViewSet, basename="recurring-rule")
router.register("groups", views.GroupViewSet, basename="group")
router.register("splits", views.SplitViewSet, basename="split")
router.register("settlements", views.SettlementViewSet, basename="settlement")
router.register("debts", views.LedgerDebtViewSet, basename="debt")

urlpatterns = [
    path("auth/register/", views.register_view, name="auth-register"),
    path("auth/login/", views.login_view, name="auth-login"),
    path("auth/google/", views.google_login_view, name="auth-google"),
    path("me/", views.me_view, name="me"),
    path("export/", views.export_data_view, name="export-data"),
    path("bootstrap/", views.bootstrap_view, name="bootstrap"),
    path("dashboard/", views.dashboard_view, name="dashboard"),
    path("quick-add/", views.quick_add_view, name="quick-add"),
    path("import/", views.import_statement_view, name="import-statement"),
    path("scan-receipt/", views.scan_receipt_view, name="scan-receipt"),
    path("insights/ask/", views.ask_insights_view, name="insights-ask"),
    path("sync/", views.sync_offline_view, name="sync-offline"),
    path("", include(router.urls)),
]

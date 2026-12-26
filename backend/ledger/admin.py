from django.contrib import admin

from .models import (
    Account,
    Budget,
    Category,
    CategoryRule,
    Group,
    GroupMember,
    LedgerDebt,
    RecurringRule,
    SavingsGoal,
    Settlement,
    Split,
    Transaction,
    User,
)

for model in (
    User,
    Account,
    Category,
    CategoryRule,
    RecurringRule,
    Transaction,
    Budget,
    SavingsGoal,
    Group,
    GroupMember,
    Split,
    Settlement,
    LedgerDebt,
):
    admin.site.register(model)

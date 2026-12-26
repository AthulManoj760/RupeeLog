from django.contrib.auth.models import AbstractBaseUser, BaseUserManager, PermissionsMixin
from django.db import models
from django.utils import timezone


class UserManager(BaseUserManager):
    def create_user(self, email: str, password: str | None = None, **extra_fields):
        if not email:
            raise ValueError("Email is required.")
        email = self.normalize_email(email).lower()
        user = self.model(email=email, **extra_fields)
        if password:
            user.set_password(password)
        else:
            user.set_unusable_password()
        user.save(using=self._db)
        return user

    def create_superuser(self, email: str, password: str | None = None, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        return self.create_user(email, password, **extra_fields)


class User(AbstractBaseUser, PermissionsMixin):
    """Custom email-based user table (`users`)."""

    email = models.EmailField(unique=True)
    display_name = models.CharField(max_length=120, blank=True, default="")
    upi_id = models.CharField(max_length=120, blank=True, default="")
    google_sub = models.CharField(max_length=255, blank=True, default="", db_index=True)
    pin_hash = models.CharField(max_length=128, blank=True, default="")
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    created_at = models.DateTimeField(default=timezone.now)

    objects = UserManager()

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS: list[str] = []

    class Meta:
        db_table = "users"

    def __str__(self) -> str:
        return self.display_name or self.email


class Account(models.Model):
    """Bank, cash, wallet, or credit account with opening balance in integer paise."""

    class Kind(models.TextChoices):
        BANK = "bank", "Bank"
        CASH = "cash", "Cash"
        WALLET = "wallet", "Wallet"
        CREDIT = "credit", "Credit"

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="accounts")
    name = models.CharField(max_length=80)
    kind = models.CharField(max_length=16, choices=Kind.choices, default=Kind.BANK)
    institution = models.CharField(max_length=80, blank=True, default="")
    last4 = models.CharField(max_length=4, blank=True, default="")
    opening_balance_paise = models.BigIntegerField(default=0)
    is_default = models.BooleanField(default=False)
    aliases = models.CharField(
        max_length=200,
        blank=True,
        default="",
        help_text="Comma-separated quick-add aliases, e.g. gpay,upi,hdfc",
    )
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "accounts"
        ordering = ["-is_default", "name"]
        constraints = [
            models.UniqueConstraint(fields=["user", "name"], name="uniq_account_per_user"),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.kind})"


class Category(models.Model):
    """User-scoped or default transaction category (`categories`)."""

    class Kind(models.TextChoices):
        EXPENSE = "expense", "Expense"
        INCOME = "income", "Income"

    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="categories",
        null=True,
        blank=True,
    )
    name = models.CharField(max_length=60)
    kind = models.CharField(max_length=16, choices=Kind.choices, default=Kind.EXPENSE)
    icon = models.CharField(max_length=32, blank=True, default="tag")
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "categories"
        ordering = ["kind", "name"]
        constraints = [
            models.UniqueConstraint(fields=["user", "name", "kind"], name="uniq_category_per_user_kind"),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.kind})"


class CategoryRule(models.Model):
    """Rules-first auto-categorisation that learns from user corrections."""

    class Source(models.TextChoices):
        RULE = "rule", "Built-in Rule"
        CORRECTION = "correction", "User Correction"

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="category_rules")
    keyword = models.CharField(max_length=120)
    category = models.ForeignKey(Category, on_delete=models.CASCADE, related_name="rules")
    source = models.CharField(max_length=16, choices=Source.choices, default=Source.CORRECTION)
    hits = models.PositiveIntegerField(default=1)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "category_rules"
        ordering = ["-source", "-hits", "keyword"]
        constraints = [
            models.UniqueConstraint(fields=["user", "keyword"], name="uniq_rule_keyword_per_user"),
        ]

    def __str__(self) -> str:
        return f"{self.keyword} -> {self.category.name}"


class RecurringRule(models.Model):
    """Recurring transaction template for rent, recharges, and subscriptions."""

    class Frequency(models.TextChoices):
        DAILY = "daily", "Daily"
        WEEKLY = "weekly", "Weekly"
        MONTHLY = "monthly", "Monthly"
        YEARLY = "yearly", "Yearly"

    class Kind(models.TextChoices):
        EXPENSE = "expense", "Expense"
        INCOME = "income", "Income"

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="recurring_rules")
    account = models.ForeignKey(Account, on_delete=models.CASCADE, related_name="recurring_rules")
    category = models.ForeignKey(Category, on_delete=models.SET_NULL, null=True, blank=True, related_name="recurring_rules")
    kind = models.CharField(max_length=16, choices=Kind.choices, default=Kind.EXPENSE)
    amount_paise = models.BigIntegerField()
    merchant = models.CharField(max_length=120)
    note = models.CharField(max_length=255, blank=True, default="")
    frequency = models.CharField(max_length=16, choices=Frequency.choices, default=Frequency.MONTHLY)
    next_run_on = models.DateField()
    active = models.BooleanField(default=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "recurring_rules"
        ordering = ["next_run_on", "merchant"]

    def __str__(self) -> str:
        return f"{self.merchant} ({self.frequency})"


class Transaction(models.Model):
    """Core ledger entry. All amounts are positive integer paise."""

    class Kind(models.TextChoices):
        EXPENSE = "expense", "Expense"
        INCOME = "income", "Income"
        TRANSFER = "transfer", "Transfer"

    class Source(models.TextChoices):
        MANUAL = "manual", "Manual"
        QUICK_ADD = "quick_add", "Quick Add"
        CSV = "csv", "CSV Import"
        PDF = "pdf", "PDF Import"
        OCR = "ocr", "Receipt / UPI Scan"
        RECURRING = "recurring", "Recurring Rule"

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="transactions")
    account = models.ForeignKey(Account, on_delete=models.CASCADE, related_name="transactions")
    to_account = models.ForeignKey(
        Account,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="incoming_transfers",
    )
    category = models.ForeignKey(Category, on_delete=models.SET_NULL, null=True, blank=True, related_name="transactions")
    kind = models.CharField(max_length=16, choices=Kind.choices, default=Kind.EXPENSE)
    amount_paise = models.BigIntegerField()
    merchant = models.CharField(max_length=120, blank=True, default="")
    note = models.CharField(max_length=255, blank=True, default="")
    occurred_on = models.DateField(default=timezone.localdate)
    source = models.CharField(max_length=16, choices=Source.choices, default=Source.MANUAL)
    external_fingerprint = models.CharField(max_length=64, blank=True, default="", db_index=True)
    client_id = models.CharField(max_length=80, blank=True, default="", db_index=True)
    recurring_rule = models.ForeignKey(
        RecurringRule,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="generated_transactions",
    )
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "transactions"
        ordering = ["-occurred_on", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(amount_paise__gt=0), name="txn_amount_paise_gt_zero"),
            models.UniqueConstraint(
                fields=["user", "external_fingerprint"],
                condition=~models.Q(external_fingerprint=""),
                name="uniq_txn_fingerprint_per_user",
            ),
            models.UniqueConstraint(
                fields=["user", "client_id"],
                condition=~models.Q(client_id=""),
                name="uniq_txn_client_id_per_user",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.kind} {self.amount_paise}p {self.merchant or self.note}"


class Budget(models.Model):
    """Monthly overall or category-specific budget limit (`budgets`)."""

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="budgets")
    month = models.CharField(max_length=7, help_text="YYYY-MM")
    category = models.ForeignKey(
        Category,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="budgets",
        help_text="Null means overall monthly budget.",
    )
    limit_paise = models.BigIntegerField()
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "budgets"
        ordering = ["-month", "category__name"]
        constraints = [
            models.CheckConstraint(condition=models.Q(limit_paise__gt=0), name="budget_limit_gt_zero"),
            models.UniqueConstraint(
                fields=["user", "month", "category"],
                name="uniq_budget_per_user_month_category",
            ),
        ]


class SavingsGoal(models.Model):
    """Savings goal tracker with target and saved amounts in paise."""

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="savings_goals")
    name = models.CharField(max_length=100)
    target_paise = models.BigIntegerField()
    saved_paise = models.BigIntegerField(default=0)
    target_date = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "savings_goals"
        ordering = ["target_date", "name"]


class Group(models.Model):
    """Expense splitting group (`groups`)."""

    owner = models.ForeignKey(User, on_delete=models.CASCADE, related_name="owned_groups")
    name = models.CharField(max_length=100)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "groups"
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return self.name


class GroupMember(models.Model):
    """Member of a split group (`group_members`)."""

    group = models.ForeignKey(Group, on_delete=models.CASCADE, related_name="members")
    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="group_memberships")
    name = models.CharField(max_length=80)
    upi_id = models.CharField(max_length=120, blank=True, default="")
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "group_members"
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(fields=["group", "name"], name="uniq_member_name_per_group"),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.group.name})"


class Split(models.Model):
    """Shared expense within a group (`splits`)."""

    class SplitType(models.TextChoices):
        EQUAL = "equal", "Equal"
        CUSTOM = "custom", "Custom"

    group = models.ForeignKey(Group, on_delete=models.CASCADE, related_name="splits")
    description = models.CharField(max_length=160)
    total_paise = models.BigIntegerField()
    paid_by = models.ForeignKey(GroupMember, on_delete=models.CASCADE, related_name="paid_splits")
    split_type = models.CharField(max_length=16, choices=SplitType.choices, default=SplitType.EQUAL)
    shares_json = models.JSONField(
        default=dict,
        help_text="Map of group_member.id (string) -> share_paise (int). Sums exactly to total_paise.",
    )
    occurred_on = models.DateField(default=timezone.localdate)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "splits"
        ordering = ["-occurred_on", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(total_paise__gt=0), name="split_total_gt_zero"),
        ]


class Settlement(models.Model):
    """Settlement payment between two members of a group (`settlements`)."""

    group = models.ForeignKey(Group, on_delete=models.CASCADE, related_name="settlements")
    from_member = models.ForeignKey(GroupMember, on_delete=models.CASCADE, related_name="outgoing_settlements")
    to_member = models.ForeignKey(GroupMember, on_delete=models.CASCADE, related_name="incoming_settlements")
    amount_paise = models.BigIntegerField()
    upi_ref = models.CharField(max_length=120, blank=True, default="")
    settled_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "settlements"
        ordering = ["-settled_at"]
        constraints = [
            models.CheckConstraint(condition=models.Q(amount_paise__gt=0), name="settlement_amount_gt_zero"),
        ]


class LedgerDebt(models.Model):
    """Standalone lent / borrowed personal ledger."""

    class Direction(models.TextChoices):
        LENT = "lent", "Lent"
        BORROWED = "borrowed", "Borrowed"

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="ledger_debts")
    person_name = models.CharField(max_length=100)
    direction = models.CharField(max_length=16, choices=Direction.choices)
    amount_paise = models.BigIntegerField()
    note = models.CharField(max_length=255, blank=True, default="")
    upi_id = models.CharField(max_length=120, blank=True, default="")
    due_on = models.DateField(null=True, blank=True)
    settled = models.BooleanField(default=False)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "ledger_debts"
        ordering = ["settled", "due_on", "-created_at"]
        constraints = [
            models.CheckConstraint(condition=models.Q(amount_paise__gt=0), name="debt_amount_gt_zero"),
        ]

import csv
import io

from django.contrib.auth import authenticate
from django.db import IntegrityError
from django.http import HttpResponse
from rest_framework import permissions, status, viewsets
from rest_framework.authtoken.models import Token
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.response import Response

from .authentication import verify_google_id_token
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
from .serializers import (
    AccountSerializer,
    BudgetSerializer,
    CategoryRuleSerializer,
    CategorySerializer,
    GroupMemberSerializer,
    GroupSerializer,
    LedgerDebtSerializer,
    RecurringRuleSerializer,
    SavingsGoalSerializer,
    SettlementSerializer,
    SplitSerializer,
    TransactionSerializer,
    UserSerializer,
)
from .services.categorizer import learn_correction, seed_default_categories
from .services.insights import (
    answer_ledger_question,
    compute_account_balances,
    compute_budget_status_and_safe_to_spend,
    compute_monthly_summary,
)
from .services.money import paise_to_inr_str
from .services.quick_add import parse_quick_add
from .services.receipt_ocr import parse_receipt_text, run_ocr_on_image
from .services.recurring import materialize_due_recurring_rules
from .services.splits import simplify_group_balances
from .services.statement_import import import_rows_for_user, parse_csv_rows, parse_pdf_rows


def _bootstrap_new_user(user: User):
    """Seed default accounts and categories on registration."""
    seed_default_categories(user)
    if not Account.objects.filter(user=user).exists():
        Account.objects.create(
            user=user,
            name="Primary Bank",
            kind=Account.Kind.BANK,
            opening_balance_paise=0,
            is_default=True,
            aliases="bank,upi,gpay,phonepe",
        )
        Account.objects.create(
            user=user,
            name="Cash Wallet",
            kind=Account.Kind.CASH,
            opening_balance_paise=0,
            aliases="cash",
        )
        Account.objects.create(
            user=user,
            name="UPI Wallet",
            kind=Account.Kind.WALLET,
            opening_balance_paise=0,
            aliases="wallet,paytm",
        )


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
def register_view(request):
    email = (request.data.get("email") or "").strip().lower()
    password = request.data.get("password") or ""
    display_name = (request.data.get("display_name") or "").strip()
    if not email or len(password) < 6:
        return Response({"detail": "Valid email and password (min 6 chars) are required."}, status=400)
    if User.objects.filter(email=email).exists():
        return Response({"detail": "An account with this email already exists."}, status=400)
    user = User.objects.create_user(email=email, password=password, display_name=display_name or email.split("@")[0])
    _bootstrap_new_user(user)
    token, _ = Token.objects.get_or_create(user=user)
    return Response({"token": token.key, "user": UserSerializer(user).data}, status=201)


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
def login_view(request):
    email = (request.data.get("email") or "").strip().lower()
    password = request.data.get("password") or ""
    user = authenticate(request, username=email, password=password)
    if user is None:
        return Response({"detail": "Invalid email or password."}, status=401)
    token, _ = Token.objects.get_or_create(user=user)
    return Response({"token": token.key, "user": UserSerializer(user).data})


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
def google_login_view(request):
    id_token = request.data.get("id_token") or ""
    if not id_token:
        return Response({"detail": "id_token is required."}, status=400)
    try:
        info = verify_google_id_token(id_token)
    except Exception as exc:
        return Response({"detail": f"Google verification failed: {exc}"}, status=401)
    email = info["email"].lower()
    user, created = User.objects.get_or_create(
        email=email,
        defaults={
            "display_name": info.get("name") or email.split("@")[0],
            "google_sub": info.get("sub", ""),
        },
    )
    if created:
        _bootstrap_new_user(user)
    token, _ = Token.objects.get_or_create(user=user)
    return Response({"token": token.key, "user": UserSerializer(user).data})


@api_view(["GET", "PATCH", "DELETE"])
def me_view(request):
    """Read profile, update display name/UPI ID, or permanently delete account & all data."""
    if request.method == "DELETE":
        request.user.delete()
        return Response({"deleted": True}, status=200)
    if request.method == "PATCH":
        serializer = UserSerializer(request.user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)
    return Response(UserSerializer(request.user).data)


@api_view(["GET"])
def export_data_view(request):
    """Export all user-owned ledger data as JSON or CSV."""
    fmt = (request.query_params.get("fmt") or request.query_params.get("type") or "json").lower()
    txns = Transaction.objects.filter(user=request.user).select_related("account", "category").order_by("-occurred_on")

    if fmt == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["Date", "Kind", "Merchant", "Note", "Category", "Account", "AmountINR", "Source"])
        for t in txns:
            writer.writerow([
                t.occurred_on.isoformat(),
                t.kind,
                t.merchant,
                t.note,
                t.category.name if t.category else "",
                t.account.name,
                paise_to_inr_str(t.amount_paise),
                t.source,
            ])
        resp = HttpResponse(buf.getvalue(), content_type="text/csv")
        resp["Content-Disposition"] = 'attachment; filename="rupeelog-export.csv"'
        return resp

    return Response({
        "user": UserSerializer(request.user).data,
        "accounts": AccountSerializer(Account.objects.filter(user=request.user), many=True).data,
        "categories": CategorySerializer(Category.objects.filter(user=request.user), many=True).data,
        "transactions": TransactionSerializer(txns, many=True).data,
        "budgets": BudgetSerializer(Budget.objects.filter(user=request.user), many=True).data,
        "savings_goals": SavingsGoalSerializer(SavingsGoal.objects.filter(user=request.user), many=True).data,
        "recurring_rules": RecurringRuleSerializer(RecurringRule.objects.filter(user=request.user), many=True).data,
        "ledger_debts": LedgerDebtSerializer(LedgerDebt.objects.filter(user=request.user), many=True).data,
    })


@api_view(["GET"])
def bootstrap_view(request):
    """Hydrate the full authenticated user workspace in one user-scoped request."""
    user = request.user
    groups_data = []
    for grp in Group.objects.filter(owner=user).prefetch_related("members", "splits__paid_by", "settlements__from_member", "settlements__to_member"):
        groups_data.append({
            "id": grp.id,
            "name": grp.name,
            "members": GroupMemberSerializer(grp.members.all(), many=True).data,
            "splits": SplitSerializer(grp.splits.all(), many=True).data,
            "settlements": SettlementSerializer(grp.settlements.all(), many=True).data,
            "created_at": grp.created_at,
        })

    return Response({
        "user": UserSerializer(user).data,
        "accounts": AccountSerializer(Account.objects.filter(user=user), many=True).data,
        "categories": CategorySerializer(Category.objects.filter(user=user), many=True).data,
        "category_rules": CategoryRuleSerializer(CategoryRule.objects.filter(user=user).select_related("category"), many=True).data,
        "transactions": TransactionSerializer(
            Transaction.objects.filter(user=user).select_related("account", "category").order_by("-occurred_on", "-id"),
            many=True,
        ).data,
        "budgets": BudgetSerializer(Budget.objects.filter(user=user).select_related("category"), many=True).data,
        "savings_goals": SavingsGoalSerializer(SavingsGoal.objects.filter(user=user), many=True).data,
        "recurring_rules": RecurringRuleSerializer(RecurringRule.objects.filter(user=user).select_related("account", "category"), many=True).data,
        "groups": groups_data,
        "debts": LedgerDebtSerializer(LedgerDebt.objects.filter(user=user), many=True).data,
    })


@api_view(["GET"])
def dashboard_view(request):
    """Single-call mobile Home payload: account balances, safe-to-spend, budget alerts, monthly summary."""
    accounts = compute_account_balances(request.user)
    net_worth_paise = sum(a["current_balance_paise"] for a in accounts)
    budget_status = compute_budget_status_and_safe_to_spend(request.user)
    summary = compute_monthly_summary(request.user)
    return Response({
        "net_worth_paise": net_worth_paise,
        "accounts": accounts,
        "planning": budget_status,
        "summary": summary,
    })


@api_view(["POST"])
def quick_add_view(request):
    """Parse natural quick-add text ('chai 20 gpay'); optionally save when `commit=true`."""
    raw = request.data.get("text") or ""
    commit = bool(request.data.get("commit", False))
    try:
        parsed = parse_quick_add(request.user, raw)
    except ValueError as exc:
        return Response({"detail": str(exc)}, status=400)

    if commit and parsed["account_id"]:
        txn = Transaction.objects.create(
            user=request.user,
            account_id=parsed["account_id"],
            category_id=parsed["category_id"],
            kind=parsed["kind"],
            amount_paise=parsed["amount_paise"],
            merchant=parsed["merchant"],
            note=parsed["note"],
            occurred_on=parsed["occurred_on"],
            source=Transaction.Source.QUICK_ADD,
        )
        return Response({"parsed": parsed, "transaction": TransactionSerializer(txn).data}, status=201)
    return Response({"parsed": parsed})


@api_view(["POST"])
def import_statement_view(request):
    """Import bank statement CSV or PDF with SHA-256 fingerprint duplicate detection."""
    account_id = request.data.get("account_id")
    upload = request.FILES.get("file")
    if not account_id or not upload:
        return Response({"detail": "Both account_id and file are required."}, status=400)
    try:
        account = Account.objects.get(id=account_id, user=request.user)
    except Account.DoesNotExist:
        return Response({"detail": "Account not found."}, status=404)

    filename = upload.name.lower()
    raw_bytes = upload.read()
    try:
        if filename.endswith(".pdf"):
            rows = parse_pdf_rows(raw_bytes)
            source = Transaction.Source.PDF
        else:
            text = raw_bytes.decode("utf-8", errors="replace")
            rows = parse_csv_rows(text)
            source = Transaction.Source.CSV
    except Exception as exc:
        return Response({"detail": f"Failed to parse statement: {exc}"}, status=400)

    result = import_rows_for_user(request.user, account, rows, source=source)
    return Response(result, status=201)


@api_view(["POST"])
def scan_receipt_view(request):
    """Parse receipt or UPI screenshot (accepts uploaded image OR pre-extracted OCR text)."""
    text = request.data.get("text") or ""
    upload = request.FILES.get("file")
    if upload and not text:
        try:
            text = run_ocr_on_image(upload.read())
        except Exception as exc:
            return Response(
                {"detail": f"OCR engine unavailable locally ({exc}). Send extracted text or install Tesseract."},
                status=422,
            )
    if not text.strip():
        return Response({"detail": "Provide a receipt image or extracted text."}, status=400)
    parsed = parse_receipt_text(request.user, text)
    return Response(parsed)


@api_view(["POST"])
def ask_insights_view(request):
    """Natural-language question -> structured filter -> deterministic integer-paise math."""
    question = request.data.get("question") or ""
    if not question.strip():
        return Response({"detail": "Question is required."}, status=400)
    return Response(answer_ledger_question(request.user, question))


@api_view(["POST"])
def sync_offline_view(request):
    """Idempotent batch sync for offline-queued transactions using `client_id`."""
    entries = request.data.get("transactions") or []
    synced = []
    skipped = []
    failed = []
    for entry in entries:
        client_id = str(entry.get("client_id") or "").strip()
        if client_id and Transaction.objects.filter(user=request.user, client_id=client_id).exists():
            skipped.append(client_id)
            continue
        serializer = TransactionSerializer(data=entry, context={"request": request})
        if serializer.is_valid():
            try:
                txn = serializer.save(user=request.user)
                synced.append(TransactionSerializer(txn).data)
            except IntegrityError:
                skipped.append(client_id)
        else:
            failed.append({"client_id": client_id, "errors": serializer.errors})
    return Response({"synced": synced, "skipped": skipped, "failed": failed})


class AccountViewSet(viewsets.ModelViewSet):
    serializer_class = AccountSerializer

    def get_queryset(self):
        return Account.objects.filter(user=self.request.user)

    def perform_create(self, serializer):
        is_default = serializer.validated_data.get("is_default", False)
        if is_default:
            Account.objects.filter(user=self.request.user).update(is_default=False)
        serializer.save(user=self.request.user)

    @action(detail=False, methods=["get"])
    def balances(self, request):
        return Response(compute_account_balances(request.user))


class CategoryViewSet(viewsets.ModelViewSet):
    serializer_class = CategorySerializer

    def get_queryset(self):
        return Category.objects.filter(user=self.request.user)

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)


class CategoryRuleViewSet(viewsets.ModelViewSet):
    serializer_class = CategoryRuleSerializer

    def get_queryset(self):
        return CategoryRule.objects.filter(user=self.request.user).select_related("category")

    def perform_create(self, serializer):
        serializer.save(user=self.request.user, source=CategoryRule.Source.CORRECTION)


class TransactionViewSet(viewsets.ModelViewSet):
    serializer_class = TransactionSerializer

    def get_queryset(self):
        qs = Transaction.objects.filter(user=self.request.user).select_related("account", "category")
        month = self.request.query_params.get("month")
        kind = self.request.query_params.get("kind")
        account_id = self.request.query_params.get("account")
        category_id = self.request.query_params.get("category")
        q = self.request.query_params.get("q")
        if month and len(month) == 7:
            year, mon = month.split("-")
            qs = qs.filter(occurred_on__year=int(year), occurred_on__month=int(mon))
        if kind:
            qs = qs.filter(kind=kind)
        if account_id:
            qs = qs.filter(account_id=account_id)
        if category_id:
            qs = qs.filter(category_id=category_id)
        if q:
            qs = qs.filter(merchant__icontains=q)
        return qs

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    def perform_update(self, serializer):
        old_cat_id = serializer.instance.category_id
        txn = serializer.save()
        # Learn from manual category correction
        if txn.category and txn.category_id != old_cat_id and (txn.merchant or txn.note):
            learn_correction(self.request.user, txn.merchant or txn.note, txn.category)


class BudgetViewSet(viewsets.ModelViewSet):
    serializer_class = BudgetSerializer

    def get_queryset(self):
        return Budget.objects.filter(user=self.request.user).select_related("category")

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    @action(detail=False, methods=["get"])
    def status(self, request):
        return Response(compute_budget_status_and_safe_to_spend(request.user))


class SavingsGoalViewSet(viewsets.ModelViewSet):
    serializer_class = SavingsGoalSerializer

    def get_queryset(self):
        return SavingsGoal.objects.filter(user=self.request.user)

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)


class RecurringRuleViewSet(viewsets.ModelViewSet):
    serializer_class = RecurringRuleSerializer

    def get_queryset(self):
        return RecurringRule.objects.filter(user=self.request.user).select_related("account", "category")

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    @action(detail=False, methods=["post"])
    def run_due(self, request):
        created = materialize_due_recurring_rules(user=request.user)
        return Response({"created": created})


class GroupViewSet(viewsets.ModelViewSet):
    serializer_class = GroupSerializer

    def get_queryset(self):
        return Group.objects.filter(owner=self.request.user).prefetch_related("members")

    def perform_create(self, serializer):
        group = serializer.save(owner=self.request.user)
        GroupMember.objects.get_or_create(
            group=group,
            name=self.request.user.display_name or "You",
            defaults={"user": self.request.user, "upi_id": self.request.user.upi_id},
        )

    @action(detail=True, methods=["post"])
    def members(self, request, pk=None):
        group = self.get_object()
        serializer = GroupMemberSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        member = serializer.save(group=group)
        return Response(GroupMemberSerializer(member).data, status=201)

    @action(detail=True, methods=["get"])
    def balances(self, request, pk=None):
        group = self.get_object()
        return Response(simplify_group_balances(group))


class SplitViewSet(viewsets.ModelViewSet):
    serializer_class = SplitSerializer

    def get_queryset(self):
        return Split.objects.filter(group__owner=self.request.user).select_related("group", "paid_by")

    def perform_create(self, serializer):
        group = serializer.validated_data["group"]
        if group.owner_id != self.request.user.id:
            raise PermissionError("You do not own this group.")
        serializer.save()


class SettlementViewSet(viewsets.ModelViewSet):
    serializer_class = SettlementSerializer

    def get_queryset(self):
        return Settlement.objects.filter(group__owner=self.request.user).select_related("from_member", "to_member")

    def perform_create(self, serializer):
        group = serializer.validated_data["group"]
        if group.owner_id != self.request.user.id:
            raise PermissionError("You do not own this group.")
        serializer.save()


class LedgerDebtViewSet(viewsets.ModelViewSet):
    serializer_class = LedgerDebtSerializer

    def get_queryset(self):
        return LedgerDebt.objects.filter(user=self.request.user)

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

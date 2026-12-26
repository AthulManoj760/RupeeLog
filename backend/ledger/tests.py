import io
from datetime import date

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from rest_framework.test import APIClient

from ledger.models import Account, Budget, Category, Group, GroupMember, RecurringRule, Split, Transaction, User
from ledger.services.insights import (
    answer_ledger_question,
    compute_account_balances,
    compute_budget_status_and_safe_to_spend,
    compute_monthly_summary,
)
from ledger.services.money import format_inr, inr_to_paise
from ledger.services.quick_add import parse_quick_add
from ledger.services.receipt_ocr import parse_receipt_text
from ledger.services.recurring import materialize_due_recurring_rules
from ledger.services.splits import compute_equal_shares, simplify_group_balances
from ledger.services.statement_import import import_rows_for_user, parse_csv_rows


class MoneyUtilsTests(TestCase):
    def test_exact_paise_conversion(self):
        self.assertEqual(inr_to_paise("0.10") + inr_to_paise("0.20"), 30)
        self.assertEqual(inr_to_paise("₹1,23,456.78"), 12345678)
        self.assertEqual(format_inr(12345600), "₹1,23,456")
        self.assertEqual(format_inr(12345678), "₹1,23,456.78")
        self.assertEqual(format_inr(-13000), "-₹130")


class LedgerWorkflowTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        resp = self.client.post(
            "/api/v1/auth/register/",
            {"email": "athul@example.com", "password": "password123", "display_name": "Athul"},
            format="json",
        )
        self.assertEqual(resp.status_code, 201)
        self.token = resp.data["token"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.token}")
        self.user = User.objects.get(email="athul@example.com")
        self.bank = Account.objects.get(user=self.user, name="Primary Bank")
        self.bank.opening_balance_paise = 500000  # ₹5,000
        self.bank.save()
        self.food = Category.objects.get(user=self.user, name="Food", kind="expense")
        self.travel = Category.objects.get(user=self.user, name="Travel", kind="expense")

    def test_opening_balance_prevents_false_debt(self):
        Transaction.objects.create(
            user=self.user,
            account=self.bank,
            category=self.food,
            kind="expense",
            amount_paise=13000,  # ₹130
            merchant="Canteen",
            occurred_on=date(2026, 6, 15),
        )
        balances = compute_account_balances(self.user)
        bank_bal = next(b for b in balances if b["id"] == self.bank.id)
        self.assertEqual(bank_bal["current_balance_paise"], 487000)  # ₹4,870, not -₹130

    def test_quick_add_and_learning(self):
        parsed = parse_quick_add(self.user, "chai 20 gpay")
        self.assertEqual(parsed["amount_paise"], 2000)
        self.assertEqual(parsed["category_name"], "Food")
        self.assertEqual(parsed["account_name"], "Primary Bank")

        # Create & recategorise so the rule learns
        txn = Transaction.objects.create(
            user=self.user,
            account=self.bank,
            category=self.food,
            kind="expense",
            amount_paise=25000,
            merchant="Zepto Fresh",
            occurred_on=date(2026, 6, 10),
        )
        patch = self.client.patch(f"/api/v1/transactions/{txn.id}/", {"category": self.travel.id}, format="json")
        self.assertEqual(patch.status_code, 200)
        learned = parse_quick_add(self.user, "zepto 120 gpay")
        self.assertEqual(learned["category_name"], "Travel")

    def test_csv_import_duplicate_detection(self):
        csv_data = "date,description,amount\n2026-06-01,Swiggy Order,-240.00\n2026-06-02,Uber Ride,-180.00\n"
        rows = parse_csv_rows(csv_data)
        first = import_rows_for_user(self.user, self.bank, rows, source="csv")
        second = import_rows_for_user(self.user, self.bank, rows, source="csv")
        self.assertEqual(first["imported"], 2)
        self.assertEqual(second["imported"], 0)
        self.assertEqual(second["duplicates_skipped"], 2)

        upload = SimpleUploadedFile("stmt.csv", csv_data.encode("utf-8"), content_type="text/csv")
        api_resp = self.client.post("/api/v1/import/", {"account_id": self.bank.id, "file": upload})
        self.assertEqual(api_resp.status_code, 201)
        self.assertEqual(api_resp.data["duplicates_skipped"], 2)

    def test_receipt_ocr_text_parsing(self):
        sample = "Paid to Blue Tokai Coffee\nAmount: ₹345.00\nUPI Ref: 416512345678\n12 Jun 2026"
        parsed = parse_receipt_text(self.user, sample)
        self.assertEqual(parsed["amount_paise"], 34500)
        self.assertEqual(parsed["upi_ref"], "416512345678")
        self.assertEqual(parsed["occurred_on"], "2026-06-12")
        self.assertEqual(parsed["category_name"], "Food")

    def test_split_remainder_and_simplification(self):
        shares = compute_equal_shares(10000, [1, 2, 3])
        self.assertEqual(sum(shares.values()), 10000)

        group = Group.objects.create(owner=self.user, name="Goa Trip")
        a = GroupMember.objects.create(group=group, name="Athul", upi_id="athul@upi")
        b = GroupMember.objects.create(group=group, name="Riya", upi_id="riya@upi")
        c = GroupMember.objects.create(group=group, name="Kabir", upi_id="kabir@upi")
        Split.objects.create(
            group=group,
            description="Dinner",
            total_paise=30000,
            paid_by=a,
            split_type="equal",
            shares_json=compute_equal_shares(30000, [a.id, b.id, c.id]),
        )
        result = simplify_group_balances(group)
        self.assertEqual(len(result["simplified"]), 2)
        self.assertTrue(all(t["upi_link"].startswith("upi://pay?") for t in result["simplified"]))

    def test_budgets_safe_to_spend_and_insights(self):
        Budget.objects.create(user=self.user, month="2026-06", category=None, limit_paise=1000000)  # ₹10,000
        Budget.objects.create(user=self.user, month="2026-06", category=self.food, limit_paise=200000)  # ₹2,000
        Transaction.objects.create(
            user=self.user,
            account=self.bank,
            category=self.food,
            kind="expense",
            amount_paise=130000,  # ₹1,300
            merchant="Mess",
            occurred_on=date(2026, 6, 10),
        )
        Transaction.objects.create(
            user=self.user,
            account=self.bank,
            category=self.food,
            kind="expense",
            amount_paise=100000,  # ₹1,000 in May
            merchant="Mess",
            occurred_on=date(2026, 5, 10),
        )
        Transaction.objects.create(
            user=self.user,
            account=self.bank,
            category=self.travel,
            kind="expense",
            amount_paise=45000,  # ₹450
            merchant="Metro",
            occurred_on=date(2026, 6, 12),
        )
        RecurringRule.objects.create(
            user=self.user,
            account=self.bank,
            category=self.travel,
            kind="expense",
            amount_paise=20000,
            merchant="Jio Recharge",
            frequency="monthly",
            next_run_on=date(2026, 6, 25),
        )
        plan = compute_budget_status_and_safe_to_spend(self.user, today=date(2026, 6, 21))
        self.assertEqual(plan["days_left"], 10)
        self.assertEqual(plan["upcoming_bills_paise"], 20000)
        self.assertEqual(plan["safe_to_spend_today_paise"], (1000000 - 175000 - 20000) // 10)

        summary = compute_monthly_summary(self.user, today=date(2026, 6, 21))
        self.assertTrue(any("Food is up 30%" in h for h in summary["highlights"]))

        qa = answer_ledger_question(self.user, "How much did I spend on travel in June 2026?")
        self.assertEqual(qa["total_paise"], 45000)
        self.assertIn("₹450", qa["answer"])

    def test_recurring_materialization_idempotent(self):
        RecurringRule.objects.create(
            user=self.user,
            account=self.bank,
            category=self.food,
            kind="expense",
            amount_paise=300000,
            merchant="Hostel Mess",
            frequency="monthly",
            next_run_on=date(2026, 6, 1),
        )
        c1 = materialize_due_recurring_rules(as_of=date(2026, 6, 15), user=self.user)
        c2 = materialize_due_recurring_rules(as_of=date(2026, 6, 15), user=self.user)
        self.assertEqual(c1, 1)
        self.assertEqual(c2, 0)

    def test_user_isolation_and_sync_and_export_and_delete(self):
        other = APIClient()
        r = other.post(
            "/api/v1/auth/register/",
            {"email": "other@example.com", "password": "password123"},
            format="json",
        )
        other.credentials(HTTP_AUTHORIZATION=f"Bearer {r.data['token']}")

        # User A creates transaction
        txn_resp = self.client.post(
            "/api/v1/sync/",
            {
                "transactions": [
                    {
                        "account": self.bank.id,
                        "category": self.food.id,
                        "kind": "expense",
                        "amount_paise": 5000,
                        "merchant": "Idli",
                        "occurred_on": "2026-06-20",
                        "client_id": "offline-uuid-1",
                    }
                ]
            },
            format="json",
        )
        self.assertEqual(len(txn_resp.data["synced"]), 1)
        # Re-syncing same client_id is skipped idempotently
        dup_resp = self.client.post(
            "/api/v1/sync/",
            {
                "transactions": [
                    {
                        "account": self.bank.id,
                        "category": self.food.id,
                        "kind": "expense",
                        "amount_paise": 5000,
                        "merchant": "Idli",
                        "occurred_on": "2026-06-20",
                        "client_id": "offline-uuid-1",
                    }
                ]
            },
            format="json",
        )
        self.assertEqual(len(dup_resp.data["synced"]), 0)

        # User B sees zero transactions and isolated bootstrap
        self.assertEqual(other.get("/api/v1/transactions/").data, [])
        boot_a = self.client.get("/api/v1/bootstrap/")
        boot_b = other.get("/api/v1/bootstrap/")
        self.assertEqual(boot_a.status_code, 200)
        self.assertEqual(len(boot_a.data["transactions"]), 1)
        self.assertEqual(len(boot_b.data["transactions"]), 0)

        # Invalid sync entry is reported in `failed` rather than silently skipped
        bad_sync = self.client.post(
            "/api/v1/sync/",
            {"transactions": [{"client_id": "bad-1", "amount_paise": -5, "account": self.bank.id}]},
            format="json",
        )
        self.assertEqual(len(bad_sync.data["failed"]), 1)
        self.assertEqual(bad_sync.data["failed"][0]["client_id"], "bad-1")

        # Export CSV
        csv_resp = self.client.get("/api/v1/export/?fmt=csv")
        self.assertEqual(csv_resp.status_code, 200)
        self.assertIn("Idli", csv_resp.content.decode("utf-8"))

        # Account deletion
        del_resp = other.delete("/api/v1/me/")
        self.assertEqual(del_resp.status_code, 200)
        self.assertFalse(User.objects.filter(email="other@example.com").exists())

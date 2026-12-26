from rest_framework import serializers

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
from .services.splits import compute_equal_shares


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "email", "display_name", "upi_id", "created_at"]
        read_only_fields = ["id", "email", "created_at"]


class AccountSerializer(serializers.ModelSerializer):
    class Meta:
        model = Account
        fields = [
            "id",
            "name",
            "kind",
            "institution",
            "last4",
            "opening_balance_paise",
            "is_default",
            "aliases",
            "created_at",
        ]
        read_only_fields = ["id", "created_at"]


class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ["id", "name", "kind", "icon"]
        read_only_fields = ["id"]


class CategoryRuleSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True)

    class Meta:
        model = CategoryRule
        fields = ["id", "keyword", "category", "category_name", "source", "hits", "updated_at"]
        read_only_fields = ["id", "source", "hits", "updated_at"]


class TransactionSerializer(serializers.ModelSerializer):
    account_name = serializers.CharField(source="account.name", read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True, default="Uncategorised")

    class Meta:
        model = Transaction
        fields = [
            "id",
            "account",
            "account_name",
            "to_account",
            "category",
            "category_name",
            "kind",
            "amount_paise",
            "merchant",
            "note",
            "occurred_on",
            "source",
            "client_id",
            "recurring_rule",
            "created_at",
        ]
        read_only_fields = ["id", "created_at"]

    def validate_amount_paise(self, value):
        if value <= 0:
            raise serializers.ValidationError("Amount must be greater than zero.")
        return value

    def validate(self, attrs):
        request = self.context["request"]
        account = attrs.get("account") or (self.instance.account if self.instance else None)
        if account and account.user_id != request.user.id:
            raise serializers.ValidationError({"account": "Invalid account."})
        to_account = attrs.get("to_account")
        if to_account and to_account.user_id != request.user.id:
            raise serializers.ValidationError({"to_account": "Invalid destination account."})
        category = attrs.get("category")
        if category and category.user_id not in (None, request.user.id):
            raise serializers.ValidationError({"category": "Invalid category."})
        return attrs


class BudgetSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True, default="Monthly Total")

    class Meta:
        model = Budget
        fields = ["id", "month", "category", "category_name", "limit_paise", "created_at"]
        read_only_fields = ["id", "created_at"]

    def validate_limit_paise(self, value):
        if value <= 0:
            raise serializers.ValidationError("Budget limit must be greater than zero.")
        return value


class SavingsGoalSerializer(serializers.ModelSerializer):
    class Meta:
        model = SavingsGoal
        fields = ["id", "name", "target_paise", "saved_paise", "target_date", "created_at"]
        read_only_fields = ["id", "created_at"]


class RecurringRuleSerializer(serializers.ModelSerializer):
    account_name = serializers.CharField(source="account.name", read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True, default="Uncategorised")

    class Meta:
        model = RecurringRule
        fields = [
            "id",
            "account",
            "account_name",
            "category",
            "category_name",
            "kind",
            "amount_paise",
            "merchant",
            "note",
            "frequency",
            "next_run_on",
            "active",
        ]
        read_only_fields = ["id"]


class GroupMemberSerializer(serializers.ModelSerializer):
    class Meta:
        model = GroupMember
        fields = ["id", "name", "upi_id", "user"]
        read_only_fields = ["id"]


class SplitSerializer(serializers.ModelSerializer):
    paid_by_name = serializers.CharField(source="paid_by.name", read_only=True)

    class Meta:
        model = Split
        fields = [
            "id",
            "group",
            "description",
            "total_paise",
            "paid_by",
            "paid_by_name",
            "split_type",
            "shares_json",
            "occurred_on",
        ]
        read_only_fields = ["id"]

    def validate(self, attrs):
        group = attrs.get("group")
        paid_by = attrs.get("paid_by")
        total = attrs.get("total_paise", 0)
        split_type = attrs.get("split_type", Split.SplitType.EQUAL)
        shares = attrs.get("shares_json") or {}

        if paid_by and group and paid_by.group_id != group.id:
            raise serializers.ValidationError({"paid_by": "Payer must belong to the group."})

        if split_type == Split.SplitType.EQUAL and group:
            member_ids = [int(k) for k in shares.keys()] if shares else list(group.members.values_list("id", flat=True))
            attrs["shares_json"] = compute_equal_shares(total, member_ids)
        elif split_type == Split.SplitType.CUSTOM:
            if not shares:
                raise serializers.ValidationError({"shares_json": "Custom shares are required."})
            share_sum = sum(int(v) for v in shares.values())
            if share_sum != int(total):
                raise serializers.ValidationError({"shares_json": f"Shares sum ({share_sum}) must equal total ({total})."})
        return attrs


class SettlementSerializer(serializers.ModelSerializer):
    from_name = serializers.CharField(source="from_member.name", read_only=True)
    to_name = serializers.CharField(source="to_member.name", read_only=True)

    class Meta:
        model = Settlement
        fields = [
            "id",
            "group",
            "from_member",
            "from_name",
            "to_member",
            "to_name",
            "amount_paise",
            "upi_ref",
            "settled_at",
        ]
        read_only_fields = ["id", "settled_at"]


class GroupSerializer(serializers.ModelSerializer):
    members = GroupMemberSerializer(many=True, read_only=True)

    class Meta:
        model = Group
        fields = ["id", "name", "members", "created_at"]
        read_only_fields = ["id", "created_at"]


class LedgerDebtSerializer(serializers.ModelSerializer):
    class Meta:
        model = LedgerDebt
        fields = ["id", "person_name", "direction", "amount_paise", "note", "upi_id", "due_on", "settled", "created_at"]
        read_only_fields = ["id", "created_at"]

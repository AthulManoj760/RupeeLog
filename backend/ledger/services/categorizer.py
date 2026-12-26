import re

from django.conf import settings
from django.db.models import F

from ledger.models import Category, CategoryRule, User

DEFAULT_EXPENSE_CATEGORIES = [
    ("Food", "utensils"),
    ("Travel", "car"),
    ("Bills", "zap"),
    ("Rent", "home"),
    ("Shopping", "bag"),
    ("Health", "heart"),
    ("Entertainment", "film"),
    ("Education", "book"),
    ("Others", "tag"),
]

DEFAULT_INCOME_CATEGORIES = [
    ("Salary", "briefcase"),
    ("Freelance", "laptop"),
    ("Refund", "rotate-ccw"),
    ("Other Income", "plus"),
]

BUILTIN_RULES: dict[str, tuple[str, str]] = {
    # keyword -> (category_name, kind)
    "chai": ("Food", "expense"),
    "tea": ("Food", "expense"),
    "coffee": ("Food", "expense"),
    "starbucks": ("Food", "expense"),
    "swiggy": ("Food", "expense"),
    "zomato": ("Food", "expense"),
    "blinkit": ("Food", "expense"),
    "zepto": ("Food", "expense"),
    "diner": ("Food", "expense"),
    "lunch": ("Food", "expense"),
    "dinner": ("Food", "expense"),
    "breakfast": ("Food", "expense"),
    "grocer": ("Food", "expense"),
    "bakery": ("Food", "expense"),
    "pizza": ("Food", "expense"),
    "burger": ("Food", "expense"),
    "kfc": ("Food", "expense"),
    "mcdonald": ("Food", "expense"),
    "restaurant": ("Food", "expense"),
    "uber": ("Travel", "expense"),
    "ola": ("Travel", "expense"),
    "rapido": ("Travel", "expense"),
    "metro": ("Travel", "expense"),
    "auto": ("Travel", "expense"),
    "bus": ("Travel", "expense"),
    "train": ("Travel", "expense"),
    "irctc": ("Travel", "expense"),
    "flight": ("Travel", "expense"),
    "petrol": ("Travel", "expense"),
    "fuel": ("Travel", "expense"),
    "cab": ("Travel", "expense"),
    "rent": ("Rent", "expense"),
    "landlord": ("Rent", "expense"),
    "hostel": ("Rent", "expense"),
    "pg": ("Rent", "expense"),
    "electricity": ("Bills", "expense"),
    "wifi": ("Bills", "expense"),
    "broadband": ("Bills", "expense"),
    "recharge": ("Bills", "expense"),
    "jio": ("Bills", "expense"),
    "airtel": ("Bills", "expense"),
    "vi": ("Bills", "expense"),
    "gas": ("Bills", "expense"),
    "netflix": ("Entertainment", "expense"),
    "spotify": ("Entertainment", "expense"),
    "hotstar": ("Entertainment", "expense"),
    "movie": ("Entertainment", "expense"),
    "amazon": ("Shopping", "expense"),
    "flipkart": ("Shopping", "expense"),
    "myntra": ("Shopping", "expense"),
    "ajio": ("Shopping", "expense"),
    "clothes": ("Shopping", "expense"),
    "shoes": ("Shopping", "expense"),
    "pharmacy": ("Health", "expense"),
    "apollo": ("Health", "expense"),
    "doctor": ("Health", "expense"),
    "medicine": ("Health", "expense"),
    "course": ("Education", "expense"),
    "udemy": ("Education", "expense"),
    "book": ("Education", "expense"),
    "tuition": ("Education", "expense"),
    "salary": ("Salary", "income"),
    "stipend": ("Salary", "income"),
    "freelance": ("Freelance", "income"),
    "refund": ("Refund", "income"),
    "cashback": ("Refund", "income"),
}


def seed_default_categories(user: User) -> None:
    for name, icon in DEFAULT_EXPENSE_CATEGORIES:
        Category.objects.get_or_create(user=user, name=name, kind=Category.Kind.EXPENSE, defaults={"icon": icon})
    for name, icon in DEFAULT_INCOME_CATEGORIES:
        Category.objects.get_or_create(user=user, name=name, kind=Category.Kind.INCOME, defaults={"icon": icon})


def extract_keyword(text: str) -> str:
    tokens = [t for t in re.findall(r"[a-zA-Z]+", text.lower()) if len(t) >= 2]
    stop = {"the", "and", "for", "with", "via", "upi", "pay", "paid", "from", "to", "at", "on"}
    for t in tokens:
        if t not in stop:
            return t
    return tokens[0] if tokens else ""


def classify_with_hf(text: str, candidate_labels: list[str]) -> str | None:
    """Optional HuggingFace Inference API zero-shot fallback classifier."""
    if not settings.ENABLE_HF_CLASSIFIER or not settings.HF_API_TOKEN or not candidate_labels:
        return None
    try:
        import requests

        url = f"https://api-inference.huggingface.co/models/{settings.HF_MODEL_NAME}"
        resp = requests.post(
            url,
            headers={"Authorization": f"Bearer {settings.HF_API_TOKEN}"},
            json={"inputs": text, "parameters": {"candidate_labels": candidate_labels}},
            timeout=5,
        )
        if resp.status_code != 200:
            return None
        data = resp.json()
        labels = data.get("labels") or []
        scores = data.get("scores") or []
        if labels and scores and scores[0] >= 0.45:
            return labels[0]
    except Exception:
        return None
    return None


def suggest_category(user: User, text: str, kind: str = "expense") -> Category | None:
    """Rules-first classifier: (1) user corrections, (2) built-in rules, (3) optional HuggingFace."""
    seed_default_categories(user)
    lower = (text or "").lower()
    if not lower.strip():
        return Category.objects.filter(user=user, kind=kind, name__in=["Others", "Other Income"]).first()

    # 1. Learned user corrections (highest priority)
    user_rules = CategoryRule.objects.filter(user=user, category__kind=kind).select_related("category")
    for rule in user_rules:
        if rule.keyword and re.search(rf"\b{re.escape(rule.keyword)}\b", lower):
            return rule.category

    # 2. Built-in keyword rules
    for keyword, (cat_name, rule_kind) in BUILTIN_RULES.items():
        if rule_kind == kind and re.search(rf"\b{re.escape(keyword)}\b", lower):
            cat = Category.objects.filter(user=user, name=cat_name, kind=kind).first()
            if cat:
                return cat

    # 3. Optional HuggingFace small/zero-shot classifier fallback
    candidates = list(Category.objects.filter(user=user, kind=kind).values_list("name", flat=True))
    predicted = classify_with_hf(text, candidates)
    if predicted:
        cat = Category.objects.filter(user=user, name=predicted, kind=kind).first()
        if cat:
            return cat

    fallback_name = "Others" if kind == "expense" else "Other Income"
    return Category.objects.filter(user=user, name=fallback_name, kind=kind).first()


def learn_correction(user: User, merchant_or_note: str, category: Category) -> CategoryRule | None:
    """Persist a user's manual category correction so future entries auto-categorise."""
    keyword = extract_keyword(merchant_or_note)
    if not keyword:
        return None
    rule, created = CategoryRule.objects.get_or_create(
        user=user,
        keyword=keyword,
        defaults={
            "category": category,
            "source": CategoryRule.Source.CORRECTION,
            "hits": 1,
        },
    )
    if not created:
        if rule.category_id == category.id:
            CategoryRule.objects.filter(pk=rule.pk).update(hits=F("hits") + 1)
            rule.refresh_from_db()
        else:
            rule.category = category
            rule.source = CategoryRule.Source.CORRECTION
            rule.hits = 1
            rule.save(update_fields=["category", "source", "hits", "updated_at"])
    return rule

from decimal import Decimal
from django.contrib.auth.models import AbstractUser
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import CheckConstraint, Q


class Business(models.Model):
    name = models.CharField(max_length=200)
    gstin = models.CharField(max_length=20, blank=True, default="")
    owner = models.ForeignKey(
        "User",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="owned_businesses",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "businesses"

    def __str__(self) -> str:
        return self.name


class User(AbstractUser):
    ROLE_OWNER = "OWNER"
    ROLE_MANAGER = "MANAGER"
    ROLE_STAFF = "STAFF"
    ROLE_CHOICES = [
        (ROLE_OWNER, "Owner"),
        (ROLE_MANAGER, "Manager"),
        (ROLE_STAFF, "Staff"),
    ]

    business = models.ForeignKey(
        Business,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="users",
    )
    role = models.CharField(max_length=16, choices=ROLE_CHOICES, default=ROLE_OWNER)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "users"

    def __str__(self) -> str:
        return f"{self.username} ({self.role})"


class Category(models.Model):
    business = models.ForeignKey(
        Business, on_delete=models.CASCADE, related_name="categories"
    )
    name = models.CharField(max_length=120)
    description = models.TextField(blank=True, default="")

    class Meta:
        db_table = "categories"
        unique_together = (("business", "name"),)

    def __str__(self) -> str:
        return self.name


class Product(models.Model):
    STATUS_ACTIVE = "active"
    STATUS_ARCHIVED = "archived"
    STATUS_CHOICES = [
        (STATUS_ACTIVE, "Active"),
        (STATUS_ARCHIVED, "Archived"),
    ]

    business = models.ForeignKey(
        Business, on_delete=models.CASCADE, related_name="products"
    )
    category = models.ForeignKey(
        Category,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="products",
    )
    name = models.CharField(max_length=200)
    sku = models.CharField(max_length=64)
    barcode = models.CharField(max_length=64, blank=True, default="")
    purchase_price = models.DecimalField(
        max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal("0.00"))]
    )
    selling_price = models.DecimalField(
        max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal("0.00"))]
    )
    unit = models.CharField(max_length=32, default="pcs")
    image_url = models.URLField(blank=True, default="")
    status = models.CharField(
        max_length=16, choices=STATUS_CHOICES, default=STATUS_ACTIVE
    )

    class Meta:
        db_table = "products"
        constraints = [
            models.UniqueConstraint(
                fields=["business", "sku"], name="uniq_product_business_sku"
            )
        ]
        indexes = [models.Index(fields=["sku"], name="idx_products_sku")]

    def __str__(self) -> str:
        return f"{self.name} ({self.sku})"


class StockItem(models.Model):
    business = models.ForeignKey(
        Business, on_delete=models.CASCADE, related_name="stock_items"
    )
    product = models.ForeignKey(
        Product, on_delete=models.CASCADE, related_name="stock_items"
    )
    warehouse_id = models.CharField(max_length=32, default="WH-MAIN")
    quantity = models.IntegerField(default=0, validators=[MinValueValidator(0)])
    low_stock_threshold = models.IntegerField(
        default=10, validators=[MinValueValidator(0)]
    )

    class Meta:
        db_table = "stock_items"
        constraints = [
            models.UniqueConstraint(
                fields=["business", "product", "warehouse_id"],
                name="uniq_stock_business_prod_wh",
            ),
            CheckConstraint(condition=Q(quantity__gte=0), name="chk_stock_qty_non_negative"),
        ]
        indexes = [
            models.Index(
                fields=["product", "warehouse_id"], name="idx_stock_prod_wh"
            )
        ]

    @property
    def is_low_stock(self) -> bool:
        return self.low_stock_threshold > 0 and self.quantity <= self.low_stock_threshold


class StockMovement(models.Model):
    TYPE_PURCHASE_IN = "purchase_in"
    TYPE_STOCK_IN = "stock_in"
    TYPE_SALE_OUT = "sale_out"
    TYPE_STOCK_OUT = "stock_out"
    TYPE_ADJUSTMENT = "adjustment"
    TYPE_CHOICES = [
        (TYPE_PURCHASE_IN, "Purchase In"),
        (TYPE_STOCK_IN, "Stock In"),
        (TYPE_SALE_OUT, "Sale Out"),
        (TYPE_STOCK_OUT, "Stock Out"),
        (TYPE_ADJUSTMENT, "Adjustment"),
    ]

    business = models.ForeignKey(
        Business, on_delete=models.CASCADE, related_name="stock_movements"
    )
    product = models.ForeignKey(
        Product, on_delete=models.CASCADE, related_name="stock_movements"
    )
    warehouse_id = models.CharField(max_length=32, default="WH-MAIN")
    type = models.CharField(max_length=20, choices=TYPE_CHOICES)
    quantity_change = models.IntegerField()
    reason = models.CharField(max_length=255, blank=True, default="")
    reference = models.CharField(max_length=120, blank=True, default="")
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="stock_movements",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "stock_movements"
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(
                fields=["product", "created_at"], name="idx_movements_prod_created"
            )
        ]

    def save(self, *args, **kwargs):
        if self.pk is not None:
            raise ValueError("StockMovement records are append-only and immutable.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("StockMovement records are append-only and cannot be deleted.")


class Customer(models.Model):
    business = models.ForeignKey(
        Business, on_delete=models.CASCADE, related_name="customers"
    )
    name = models.CharField(max_length=160)
    phone = models.CharField(max_length=32, blank=True, default="")
    email = models.EmailField(blank=True, default="")
    address = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "customers"


class Supplier(models.Model):
    business = models.ForeignKey(
        Business, on_delete=models.CASCADE, related_name="suppliers"
    )
    name = models.CharField(max_length=160)
    phone = models.CharField(max_length=32, blank=True, default="")
    email = models.EmailField(blank=True, default="")
    payment_terms = models.CharField(max_length=120, blank=True, default="Net 15")

    class Meta:
        db_table = "suppliers"


class Sale(models.Model):
    STATUS_PAID = "PAID"
    STATUS_CREDIT = "CREDIT"
    STATUS_CHOICES = [
        (STATUS_PAID, "Paid"),
        (STATUS_CREDIT, "Credit / Udhaar"),
    ]

    business = models.ForeignKey(
        Business, on_delete=models.CASCADE, related_name="sales"
    )
    invoice_no = models.CharField(max_length=64)
    customer = models.ForeignKey(
        Customer,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="sales",
    )
    created_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name="sales"
    )
    subtotal = models.DecimalField(max_digits=12, decimal_places=2)
    discount = models.DecimalField(
        max_digits=12, decimal_places=2, default=Decimal("0.00")
    )
    tax = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    total = models.DecimalField(max_digits=12, decimal_places=2)
    payment_mode = models.CharField(max_length=32, default="UPI")
    status = models.CharField(
        max_length=16, choices=STATUS_CHOICES, default=STATUS_PAID
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "sales"
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["business", "invoice_no"], name="uniq_sale_business_invoice"
            )
        ]


class SaleItem(models.Model):
    sale = models.ForeignKey(Sale, on_delete=models.CASCADE, related_name="items")
    product = models.ForeignKey(
        Product, on_delete=models.PROTECT, related_name="sale_items"
    )
    quantity = models.IntegerField(validators=[MinValueValidator(1)])
    unit_price = models.DecimalField(max_digits=12, decimal_places=2)
    line_total = models.DecimalField(max_digits=12, decimal_places=2)

    class Meta:
        db_table = "sale_items"


class Purchase(models.Model):
    STATUS_DRAFT = "DRAFT"
    STATUS_CONFIRMED = "CONFIRMED"
    STATUS_CHOICES = [
        (STATUS_DRAFT, "Draft"),
        (STATUS_CONFIRMED, "Confirmed"),
    ]

    business = models.ForeignKey(
        Business, on_delete=models.CASCADE, related_name="purchases"
    )
    supplier = models.ForeignKey(
        Supplier,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="purchases",
    )
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="purchases",
    )
    reference_no = models.CharField(max_length=64)
    total = models.DecimalField(
        max_digits=12, decimal_places=2, default=Decimal("0.00")
    )
    status = models.CharField(
        max_length=16, choices=STATUS_CHOICES, default=STATUS_DRAFT
    )
    received_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "purchases"
        ordering = ["-id"]


class PurchaseItem(models.Model):
    purchase = models.ForeignKey(
        Purchase, on_delete=models.CASCADE, related_name="items"
    )
    product = models.ForeignKey(
        Product, on_delete=models.PROTECT, related_name="purchase_items"
    )
    quantity = models.IntegerField(validators=[MinValueValidator(1)])
    unit_cost = models.DecimalField(max_digits=12, decimal_places=2)

    class Meta:
        db_table = "purchase_items"


class DemandForecast(models.Model):
    business = models.ForeignKey(
        Business, on_delete=models.CASCADE, related_name="demand_forecasts"
    )
    product = models.ForeignKey(
        Product, on_delete=models.CASCADE, related_name="demand_forecasts"
    )
    horizon_days = models.IntegerField(default=7)
    predicted_demand = models.FloatField()
    error_metric = models.FloatField(help_text="Mean Absolute Error (MAE)")
    confidence_level = models.CharField(max_length=32, default="Medium")
    reorder_qty = models.IntegerField(default=0)
    generated_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "demand_forecasts"
        ordering = ["-generated_at", "-id"]

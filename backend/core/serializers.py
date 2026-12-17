from rest_framework import serializers

from core.models import (
    Business,
    Category,
    Customer,
    Product,
    Purchase,
    PurchaseItem,
    Sale,
    SaleItem,
    StockItem,
    StockMovement,
    Supplier,
    User,
)


class BusinessSerializer(serializers.ModelSerializer):
    class Meta:
        model = Business
        fields = ["id", "name", "gstin", "created_at"]


class UserSerializer(serializers.ModelSerializer):
    business = BusinessSerializer(read_only=True)

    class Meta:
        model = User
        fields = ["id", "username", "email", "role", "is_active", "business", "created_at"]


class RegisterBusinessSerializer(serializers.Serializer):
    business_name = serializers.CharField(max_length=200)
    gstin = serializers.CharField(max_length=20, required=False, allow_blank=True, default="")
    username = serializers.CharField(max_length=150)
    email = serializers.EmailField(required=False, allow_blank=True, default="")
    password = serializers.CharField(write_only=True, min_length=6)


class CreateStaffSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150)
    email = serializers.EmailField(required=False, allow_blank=True, default="")
    password = serializers.CharField(write_only=True, min_length=6)
    role = serializers.ChoiceField(choices=[User.ROLE_MANAGER, User.ROLE_STAFF])


class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ["id", "name", "description"]


class ProductSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True)
    current_stock = serializers.SerializerMethodField()
    low_stock_threshold = serializers.SerializerMethodField()
    initial_stock = serializers.IntegerField(write_only=True, required=False, min_value=0, default=0)
    threshold = serializers.IntegerField(write_only=True, required=False, min_value=0, default=10)

    class Meta:
        model = Product
        fields = [
            "id",
            "category",
            "category_name",
            "name",
            "sku",
            "barcode",
            "purchase_price",
            "selling_price",
            "unit",
            "image_url",
            "status",
            "current_stock",
            "low_stock_threshold",
            "initial_stock",
            "threshold",
        ]

    def get_current_stock(self, obj: Product) -> int:
        stock = obj.stock_items.filter(warehouse_id="WH-MAIN").first()
        return stock.quantity if stock else 0

    def get_low_stock_threshold(self, obj: Product) -> int:
        stock = obj.stock_items.filter(warehouse_id="WH-MAIN").first()
        return stock.low_stock_threshold if stock else 10

    def to_representation(self, instance):
        data = super().to_representation(instance)
        request = self.context.get("request")
        # STAFF cannot view purchase_price / profit margins
        if request and getattr(request.user, "role", None) == User.ROLE_STAFF:
            data.pop("purchase_price", None)
        return data


class StockItemSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source="product.name", read_only=True)
    sku = serializers.CharField(source="product.sku", read_only=True)
    unit = serializers.CharField(source="product.unit", read_only=True)
    selling_price = serializers.DecimalField(
        source="product.selling_price", max_digits=12, decimal_places=2, read_only=True
    )
    is_low_stock = serializers.BooleanField(read_only=True)

    class Meta:
        model = StockItem
        fields = [
            "id",
            "product",
            "product_name",
            "sku",
            "unit",
            "selling_price",
            "warehouse_id",
            "quantity",
            "low_stock_threshold",
            "is_low_stock",
        ]


class StockMovementSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source="product.name", read_only=True)
    sku = serializers.CharField(source="product.sku", read_only=True)
    created_by_username = serializers.CharField(
        source="created_by.username", read_only=True
    )

    class Meta:
        model = StockMovement
        fields = [
            "id",
            "product",
            "product_name",
            "sku",
            "warehouse_id",
            "type",
            "quantity_change",
            "reason",
            "reference",
            "created_by_username",
            "created_at",
        ]


class StockAdjustSerializer(serializers.Serializer):
    product_id = serializers.IntegerField()
    type = serializers.ChoiceField(
        choices=[
            StockMovement.TYPE_STOCK_IN,
            StockMovement.TYPE_STOCK_OUT,
            StockMovement.TYPE_ADJUSTMENT,
        ]
    )
    quantity_change = serializers.IntegerField()
    reason = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    reference = serializers.CharField(max_length=120, required=False, allow_blank=True, default="")
    low_stock_threshold = serializers.IntegerField(required=False, min_value=0)


class CustomerSerializer(serializers.ModelSerializer):
    class Meta:
        model = Customer
        fields = ["id", "name", "phone", "email", "address", "created_at"]


class SupplierSerializer(serializers.ModelSerializer):
    class Meta:
        model = Supplier
        fields = ["id", "name", "phone", "email", "payment_terms"]


class SaleItemSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source="product.name", read_only=True)
    sku = serializers.CharField(source="product.sku", read_only=True)

    class Meta:
        model = SaleItem
        fields = ["id", "product", "product_name", "sku", "quantity", "unit_price", "line_total"]


class SaleSerializer(serializers.ModelSerializer):
    items = SaleItemSerializer(many=True, read_only=True)
    customer_name = serializers.CharField(source="customer.name", read_only=True)
    created_by_username = serializers.CharField(
        source="created_by.username", read_only=True
    )

    class Meta:
        model = Sale
        fields = [
            "id",
            "invoice_no",
            "customer",
            "customer_name",
            "created_by_username",
            "subtotal",
            "discount",
            "tax",
            "total",
            "payment_mode",
            "status",
            "created_at",
            "items",
        ]


class SaleCreateItemSerializer(serializers.Serializer):
    product_id = serializers.IntegerField()
    quantity = serializers.IntegerField(min_value=1)
    unit_price = serializers.DecimalField(
        max_digits=12, decimal_places=2, required=False
    )


class SaleCreateSerializer(serializers.Serializer):
    customer_id = serializers.IntegerField(required=False, allow_null=True)
    discount = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, default=0)
    tax_rate_percent = serializers.DecimalField(
        max_digits=5, decimal_places=2, required=False, default=18
    )
    payment_mode = serializers.CharField(max_length=32, required=False, default="UPI")
    status = serializers.ChoiceField(
        choices=[Sale.STATUS_PAID, Sale.STATUS_CREDIT],
        required=False,
        default=Sale.STATUS_PAID,
    )
    items = SaleCreateItemSerializer(many=True)


class PurchaseItemSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source="product.name", read_only=True)

    class Meta:
        model = PurchaseItem
        fields = ["id", "product", "product_name", "quantity", "unit_cost"]


class PurchaseSerializer(serializers.ModelSerializer):
    items = PurchaseItemSerializer(many=True, read_only=True)
    supplier_name = serializers.CharField(source="supplier.name", read_only=True)

    class Meta:
        model = Purchase
        fields = [
            "id",
            "supplier",
            "supplier_name",
            "reference_no",
            "total",
            "status",
            "received_at",
            "created_at",
            "items",
        ]


class PurchaseCreateItemSerializer(serializers.Serializer):
    product_id = serializers.IntegerField()
    quantity = serializers.IntegerField(min_value=1)
    unit_cost = serializers.DecimalField(max_digits=12, decimal_places=2, required=False)


class PurchaseCreateSerializer(serializers.Serializer):
    supplier_id = serializers.IntegerField(required=False, allow_null=True)
    reference_no = serializers.CharField(max_length=64, required=False, allow_blank=True, default="")
    items = PurchaseCreateItemSerializer(many=True)

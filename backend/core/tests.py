from decimal import Decimal

from django.test import TestCase
from rest_framework.test import APIClient

from core.models import Business, Product, Sale, StockItem, StockMovement, User


class BiznexInvariantsTestSuite(TestCase):
    def setUp(self):
        self.client = APIClient()

        # Tenant A
        self.biz_a = Business.objects.create(name="Shop A")
        self.owner_a = User.objects.create_user(
            username="owner_a", password="Password123!", business=self.biz_a, role=User.ROLE_OWNER
        )
        self.staff_a = User.objects.create_user(
            username="staff_a", password="Password123!", business=self.biz_a, role=User.ROLE_STAFF
        )
        self.prod_a1 = Product.objects.create(
            business=self.biz_a,
            name="Rice 25kg",
            sku="A-RICE",
            purchase_price=Decimal("1000.00"),
            selling_price=Decimal("1200.00"),
        )
        self.prod_a2 = Product.objects.create(
            business=self.biz_a,
            name="Oil 1L",
            sku="A-OIL",
            purchase_price=Decimal("100.00"),
            selling_price=Decimal("140.00"),
        )
        StockItem.objects.create(
            business=self.biz_a, product=self.prod_a1, quantity=5, low_stock_threshold=2
        )
        StockItem.objects.create(
            business=self.biz_a, product=self.prod_a2, quantity=1, low_stock_threshold=2
        )

        # Tenant B
        self.biz_b = Business.objects.create(name="Shop B")
        self.owner_b = User.objects.create_user(
            username="owner_b", password="Password123!", business=self.biz_b, role=User.ROLE_OWNER
        )
        self.prod_b = Product.objects.create(
            business=self.biz_b,
            name="Secret Product B",
            sku="B-SEC",
            purchase_price=Decimal("50.00"),
            selling_price=Decimal("80.00"),
        )

    def test_negative_stock_is_rejected(self):
        self.client.force_authenticate(user=self.owner_a)
        res = self.client.post(
            "/api/v1/inventory/adjust",
            {
                "product_id": self.prod_a1.id,
                "type": "stock_out",
                "quantity_change": 10,
                "reason": "Damage",
            },
            format="json",
        )
        self.assertEqual(res.status_code, 400)
        self.assertEqual(StockItem.objects.get(product=self.prod_a1).quantity, 5)
        self.assertEqual(StockMovement.objects.filter(product=self.prod_a1).count(), 0)

    def test_failed_sale_rolls_back_invoice_and_stock_atomically(self):
        """Line 1 has enough stock (2 <= 5), Line 2 exceeds stock (3 > 1). Entire sale must roll back."""
        self.client.force_authenticate(user=self.staff_a)
        res = self.client.post(
            "/api/v1/sales",
            {
                "items": [
                    {"product_id": self.prod_a1.id, "quantity": 2},
                    {"product_id": self.prod_a2.id, "quantity": 3},
                ]
            },
            format="json",
        )
        self.assertEqual(res.status_code, 400)
        self.assertEqual(Sale.objects.count(), 0)
        self.assertEqual(StockItem.objects.get(product=self.prod_a1).quantity, 5)
        self.assertEqual(StockItem.objects.get(product=self.prod_a2).quantity, 1)
        self.assertEqual(StockMovement.objects.count(), 0)

    def test_cross_tenant_business_id_isolation(self):
        self.client.force_authenticate(user=self.owner_a)
        list_res = self.client.get("/api/v1/products")
        self.assertEqual(list_res.status_code, 200)
        skus = [p["sku"] for p in list_res.data["products"]]
        self.assertNotIn("B-SEC", skus)

        detail_res = self.client.get(f"/api/v1/products/{self.prod_b.id}")
        self.assertEqual(detail_res.status_code, 404)

    def test_staff_blocked_from_owner_profit_and_staff_endpoints(self):
        self.client.force_authenticate(user=self.staff_a)

        # Profit summary blocked
        rep_res = self.client.get("/api/v1/reports/summary?range=monthly")
        self.assertEqual(rep_res.status_code, 403)

        # AI Assistant blocked for STAFF
        ai_res = self.client.post(
            "/api/v1/ai/assistant", {"question": "What is our profit?"}, format="json"
        )
        self.assertEqual(ai_res.status_code, 403)

        # Staff management blocked
        staff_res = self.client.get("/api/v1/staff")
        self.assertEqual(staff_res.status_code, 403)

        # Product list hides purchase_price for STAFF
        prod_res = self.client.get("/api/v1/products")
        self.assertEqual(prod_res.status_code, 200)
        self.assertNotIn("purchase_price", prod_res.data["products"][0])

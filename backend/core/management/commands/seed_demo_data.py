from datetime import timedelta
from decimal import Decimal
import random

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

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


class Command(BaseCommand):
    help = "Seed realistic Indian retail demo shop with 15 products and 30 days of sales history"

    @transaction.atomic
    def handle(self, *args, **options):
        if Business.objects.filter(name="Shree Ganesh Kirana & Mart").exists():
            self.stdout.write(self.style.WARNING("Demo data already exists. Skipping."))
            return

        rng = random.Random(42)

        business = Business.objects.create(
            name="Shree Ganesh Kirana & Mart",
            gstin="29ABCDE1234F1Z5",
        )
        owner = User.objects.create_user(
            username="owner_demo",
            email="owner@biznex.local",
            password="Password123!",
            business=business,
            role=User.ROLE_OWNER,
        )
        business.owner = owner
        business.save(update_fields=["owner"])

        User.objects.create_user(
            username="manager_demo",
            email="manager@biznex.local",
            password="Password123!",
            business=business,
            role=User.ROLE_MANAGER,
        )
        staff = User.objects.create_user(
            username="staff_demo",
            email="staff@biznex.local",
            password="Password123!",
            business=business,
            role=User.ROLE_STAFF,
        )

        cat_names = ["Staples & Grains", "Snacks & Beverages", "Dairy & Oil", "Personal Care", "Household"]
        categories = {
            name: Category.objects.create(business=business, name=name, description=f"{name} essentials")
            for name in cat_names
        }

        catalog = [
            ("Sona Masoori Rice 25kg", "RICE-25KG", "Staples & Grains", "1150.00", "1320.00", "bag", 18, 10),
            ("Aashirvaad Atta 10kg", "ATTA-10KG", "Staples & Grains", "380.00", "445.00", "bag", 8, 12),
            ("Toor Dal Premium 1kg", "DAL-1KG", "Staples & Grains", "138.00", "168.00", "kg", 35, 15),
            ("Fortune Sunflower Oil 1L", "OIL-1L", "Dairy & Oil", "118.00", "142.00", "pouch", 9, 15),
            ("Nandini Ghee 500ml", "GHEE-500", "Dairy & Oil", "295.00", "345.00", "jar", 14, 8),
            ("Parle-G Gold Pack", "PARLE-G", "Snacks & Beverages", "8.00", "10.00", "pack", 90, 30),
            ("Bru Instant Coffee 200g", "BRU-200", "Snacks & Beverages", "210.00", "255.00", "pack", 22, 10),
            ("Red Label Tea 500g", "TEA-500", "Snacks & Beverages", "240.00", "285.00", "pack", 6, 10),
            ("Maggi 2-Min Noodles 12pk", "MAGGI-12", "Snacks & Beverages", "135.00", "168.00", "pack", 28, 12),
            ("Amul Butter 500g", "BUTTER-500", "Dairy & Oil", "245.00", "285.00", "pack", 12, 10),
            ("Surf Excel Quick Wash 1kg", "SURF-1KG", "Household", "185.00", "225.00", "pack", 24, 10),
            ("Vim Dishwash Gel 750ml", "VIM-750", "Household", "155.00", "189.00", "bottle", 19, 8),
            ("Colgate Strong Teeth 200g", "COLG-200", "Personal Care", "102.00", "128.00", "tube", 26, 10),
            ("Mysore Sandal Soap 3pk", "SOAP-MS3", "Personal Care", "190.00", "235.00", "pack", 7, 10),
            # Dead-stock item (0 sales in 30 days)
            ("Brass Puja Lamp Deluxe", "PUJA-LAMP", "Household", "420.00", "599.00", "pcs", 15, 5),
        ]

        products = []
        for idx, (name, sku, cat, buy, sell, unit, qty, thresh) in enumerate(catalog, start=1):
            p = Product.objects.create(
                business=business,
                category=categories[cat],
                name=name,
                sku=sku,
                barcode=f"89010000{idx:04d}",
                purchase_price=Decimal(buy),
                selling_price=Decimal(sell),
                unit=unit,
                status=Product.STATUS_ACTIVE,
            )
            StockItem.objects.create(
                business=business,
                product=p,
                warehouse_id="WH-MAIN",
                quantity=qty,
                low_stock_threshold=thresh,
            )
            StockMovement.objects.create(
                business=business,
                product=p,
                warehouse_id="WH-MAIN",
                type=StockMovement.TYPE_STOCK_IN,
                quantity_change=qty,
                reason="Initial demo seed",
                reference="SEED-OPENING",
                created_by=owner,
            )
            products.append(p)

        customers = [
            Customer.objects.create(
                business=business,
                name="Ramesh Kulkarni",
                phone="9845011223",
                email="ramesh@example.com",
                address="Vidyanagar, Hubli",
            ),
            Customer.objects.create(
                business=business,
                name="Lakshmi Patil",
                phone="9845099887",
                email="lakshmi@example.com",
                address="Keshwapur, Hubli",
            ),
            Customer.objects.create(
                business=business,
                name="Anand Deshpande",
                phone="9845077665",
                email="anand@example.com",
                address="Sattur, Dharwad",
            ),
        ]

        suppliers = [
            Supplier.objects.create(
                business=business,
                name="Hubli Agro Wholesale",
                phone="919845012345",
                email="orders@hubliagro.in",
                payment_terms="Net 15",
            ),
            Supplier.objects.create(
                business=business,
                name="Karnataka FMCG Distributors",
                phone="919845054321",
                email="supply@karfmcg.in",
                payment_terms="Net 7",
            ),
        ]

        # Draft PO ready to confirm in demo
        po = Purchase.objects.create(
            business=business,
            supplier=suppliers[0],
            created_by=owner,
            reference_no="PO-DEMO-1001",
            status=Purchase.STATUS_DRAFT,
            total=Decimal("8200.00"),
        )
        PurchaseItem.objects.create(
            purchase=po, product=products[1], quantity=15, unit_cost=Decimal("380.00")
        )
        PurchaseItem.objects.create(
            purchase=po, product=products[7], quantity=10, unit_cost=Decimal("250.00")
        )

        # 30 days of historical sales (skipping the last product so it shows up as Dead Stock)
        now = timezone.now()
        active_sellers = products[:-1]
        inv_counter = 1000
        for day_offset in range(29, -1, -1):
            sale_time = now - timedelta(days=day_offset, hours=rng.randint(1, 8))
            daily_bills = rng.randint(2, 4)
            for _ in range(daily_bills):
                inv_counter += 1
                chosen = rng.sample(active_sellers, k=rng.randint(2, 4))
                subtotal = Decimal("0.00")
                lines = []
                for p in chosen:
                    q = rng.randint(1, 5)
                    lt = (p.selling_price * q).quantize(Decimal("0.01"))
                    subtotal += lt
                    lines.append((p, q, p.selling_price, lt))

                tax = (subtotal * Decimal("0.05")).quantize(Decimal("0.01"))
                total = (subtotal + tax).quantize(Decimal("0.01"))
                is_credit = (inv_counter % 9 == 0)

                sale = Sale.objects.create(
                    business=business,
                    invoice_no=f"INV-SEED-{inv_counter}",
                    customer=rng.choice(customers),
                    created_by=staff,
                    subtotal=subtotal,
                    discount=Decimal("0.00"),
                    tax=tax,
                    total=total,
                    payment_mode="CREDIT" if is_credit else rng.choice(["UPI", "CASH"]),
                    status=Sale.STATUS_CREDIT if is_credit else Sale.STATUS_PAID,
                )
                Sale.objects.filter(id=sale.id).update(created_at=sale_time)

                for p, q, up, lt in lines:
                    SaleItem.objects.create(
                        sale=sale, product=p, quantity=q, unit_price=up, line_total=lt
                    )

        self.stdout.write(
            self.style.SUCCESS(
                "Seeded Shree Ganesh Kirana & Mart! Logins: owner_demo / manager_demo / staff_demo (password: Password123!)"
            )
        )

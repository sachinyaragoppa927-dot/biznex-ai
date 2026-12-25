export type UserRole = "OWNER" | "MANAGER" | "STAFF";

export interface BusinessInfo {
  id: number;
  name: string;
  gstin: string;
  created_at: string;
}

export interface AuthUser {
  id: number;
  username: string;
  email: string;
  role: UserRole;
  is_active: boolean;
  business: BusinessInfo;
}

export interface AuthSession {
  access: string;
  refresh: string;
  user: AuthUser;
}

export interface Category {
  id: number;
  name: string;
  description: string;
}

export interface Product {
  id: number;
  category: number | null;
  category_name?: string;
  name: string;
  sku: string;
  barcode: string;
  purchase_price?: string;
  selling_price: string;
  unit: string;
  image_url: string;
  status: "active" | "archived";
  current_stock: number;
  low_stock_threshold: number;
}

export interface StockMovement {
  id: number;
  product: number;
  product_name: string;
  sku: string;
  warehouse_id: string;
  type: "purchase_in" | "stock_in" | "sale_out" | "stock_out" | "adjustment";
  quantity_change: number;
  reason: string;
  reference: string;
  created_by_username: string;
  created_at: string;
}

export interface Customer {
  id: number;
  name: string;
  phone: string;
  email: string;
  address: string;
}

export interface Supplier {
  id: number;
  name: string;
  phone: string;
  email: string;
  payment_terms: string;
}

export interface SaleItem {
  id: number;
  product: number;
  product_name: string;
  sku: string;
  quantity: number;
  unit_price: string;
  line_total: string;
}

export interface Sale {
  id: number;
  invoice_no: string;
  customer: number | null;
  customer_name?: string;
  created_by_username?: string;
  subtotal: string;
  discount: string;
  tax: string;
  total: string;
  payment_mode: string;
  status: "PAID" | "CREDIT";
  created_at: string;
  items: SaleItem[];
}

export interface PurchaseItem {
  id: number;
  product: number;
  product_name: string;
  quantity: number;
  unit_cost: string;
}

export interface Purchase {
  created_at?: string;
  id: number;
  supplier: number | null;
  supplier_name?: string;
  reference_no: string;
  total: string;
  status: "DRAFT" | "CONFIRMED";
  received_at: string | null;
  items: PurchaseItem[];
}

export interface TopSellingProduct {
  product_id: number;
  name: string;
  sku: string;
  category: string;
  units_sold: number;
  revenue: number;
}

export interface TopSellingCategory {
  category: string;
  units_sold: number;
  revenue: number;
}

export interface CategoryForecastItem {
  category: string;
  product_count?: number;
  predicted_demand: number;
  current_stock?: number;
  reorder_qty?: number;
  label?: string;
  confidence_level?: string;
}

export interface BusinessSummary {
  range: string;
  sales_count: number;
  total_revenue: number;
  customer_dues: number;
  low_stock_count: number;
  low_stock_items: Array<{
    product_id: number;
    name: string;
    sku: string;
    quantity: number;
    low_stock_threshold: number;
  }>;
  dead_stock_count: number;
  dead_stock_items: Array<{
    product_id: number;
    name: string;
    sku: string;
    quantity: number;
    locked_value: number | null;
  }>;
  top_product?: TopSellingProduct | null;
  top_selling_products?: TopSellingProduct[];
  top_category?: TopSellingCategory | null;
  next_category?: TopSellingCategory | null;
  top_selling_categories?: TopSellingCategory[];
  cogs?: number;
  gross_profit?: number;
  gross_margin_percent?: number;
  dead_stock_locked_value?: number;
}

export interface ForecastItem {
  product_id: number;
  product_name: string;
  sku: string;
  current_stock: number;
  horizon_days: number;
  label: "Estimate";
  predicted_demand: number;
  error_metric_mae: number;
  confidence_level: string;
  history_days: number;
  reorder_qty: number;
}

export interface AssistantResponse {
  question: string;
  provider: string;
  answer: string;
  cited_metrics: {
    weekly_revenue: number;
    monthly_revenue: number;
    low_stock_count: number;
    customer_dues: number;
  };
}
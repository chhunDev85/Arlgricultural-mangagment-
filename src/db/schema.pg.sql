-- Agricultural Medicine POS - PostgreSQL Migration Schema
-- Equivalent to schema.sql for moving from SQLite to PostgreSQL later

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'cashier')),
  password_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY,
  name_en TEXT NOT NULL,
  name_km TEXT NOT NULL,
  is_restricted_default INTEGER NOT NULL DEFAULT 0,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS suppliers (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  name_en TEXT NOT NULL,
  name_km TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES categories(id),
  supplier_id INTEGER REFERENCES suppliers(id),
  unit TEXT NOT NULL CHECK (unit IN ('bottle', 'bag', 'kg', 'litre', 'box')),
  cost_price_usd NUMERIC(12, 4) NOT NULL CHECK (cost_price_usd >= 0),
  selling_price_usd NUMERIC(12, 4) NOT NULL CHECK (selling_price_usd >= 0),
  barcode TEXT UNIQUE,
  reorder_level NUMERIC(12, 3) NOT NULL DEFAULT 5 CHECK (reorder_level >= 0),
  is_restricted INTEGER NOT NULL DEFAULT 0,
  warning_label_en TEXT NOT NULL DEFAULT 'Poisonous: keep away from children and food',
  warning_label_km TEXT NOT NULL DEFAULT 'សារធាតុពុល៖ ទុកឱ្យឆ្ងាយពីកុមារ និងអាហារ',
  active_ingredient TEXT NOT NULL DEFAULT '',
  registration_number TEXT NOT NULL DEFAULT '',
  safe_use_notes_en TEXT NOT NULL DEFAULT '',
  safe_use_notes_km TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS purchases (
  id SERIAL PRIMARY KEY,
  supplier_id INTEGER REFERENCES suppliers(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  invoice_number TEXT NOT NULL DEFAULT '',
  purchase_date TEXT NOT NULL,
  total_cost_usd NUMERIC(12, 4) NOT NULL CHECK (total_cost_usd >= 0),
  exchange_rate NUMERIC(12, 2) NOT NULL CHECK (exchange_rate > 0),
  notes TEXT NOT NULL DEFAULT '',
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id SERIAL PRIMARY KEY,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  batch_number TEXT NOT NULL,
  expiry_date TEXT,
  quantity NUMERIC(12, 3) NOT NULL CHECK (quantity > 0),
  unit_cost_usd NUMERIC(12, 4) NOT NULL CHECK (unit_cost_usd >= 0),
  line_total_usd NUMERIC(12, 4) NOT NULL CHECK (line_total_usd >= 0)
);

CREATE TABLE IF NOT EXISTS stock_batches (
  id SERIAL PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  purchase_item_id INTEGER REFERENCES purchase_items(id),
  batch_number TEXT NOT NULL,
  expiry_date TEXT,
  quantity_received NUMERIC(12, 3) NOT NULL CHECK (quantity_received >= 0),
  quantity_remaining NUMERIC(12, 3) NOT NULL CHECK (quantity_remaining >= 0),
  cost_price_usd NUMERIC(12, 4) NOT NULL CHECK (cost_price_usd >= 0),
  received_at TIMESTAMPTZ NOT NULL,
  is_sample INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  village TEXT NOT NULL DEFAULT '',
  farm_size TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS sales (
  id SERIAL PRIMARY KEY,
  receipt_number TEXT NOT NULL UNIQUE,
  customer_id INTEGER REFERENCES customers(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  buyer_name TEXT NOT NULL DEFAULT '',
  buyer_phone TEXT NOT NULL DEFAULT '',
  has_restricted_items INTEGER NOT NULL DEFAULT 0,
  subtotal_usd NUMERIC(12, 4) NOT NULL CHECK (subtotal_usd >= 0),
  discount_usd NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (discount_usd >= 0),
  total_usd NUMERIC(12, 4) NOT NULL CHECK (total_usd >= 0),
  exchange_rate NUMERIC(12, 2) NOT NULL CHECK (exchange_rate > 0),
  total_khr INTEGER NOT NULL CHECK (total_khr >= 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'aba_qr', 'credit')),
  paid_usd NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (paid_usd >= 0),
  change_usd NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (change_usd >= 0),
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'refunded')),
  refunded_at TIMESTAMPTZ,
  refunded_by INTEGER REFERENCES users(id),
  refund_reason TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS sale_items (
  id SERIAL PRIMARY KEY,
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  batch_id INTEGER NOT NULL REFERENCES stock_batches(id),
  product_name_en TEXT NOT NULL,
  product_name_km TEXT NOT NULL,
  unit TEXT NOT NULL,
  quantity NUMERIC(12, 3) NOT NULL CHECK (quantity > 0),
  unit_price_usd NUMERIC(12, 4) NOT NULL CHECK (unit_price_usd >= 0),
  cost_price_usd NUMERIC(12, 4) NOT NULL CHECK (cost_price_usd >= 0),
  line_total_usd NUMERIC(12, 4) NOT NULL CHECK (line_total_usd >= 0),
  is_restricted INTEGER NOT NULL DEFAULT 0,
  active_ingredient TEXT NOT NULL DEFAULT '',
  registration_number TEXT NOT NULL DEFAULT '',
  safe_use_notes_en TEXT NOT NULL DEFAULT '',
  safe_use_notes_km TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS debts (
  id SERIAL PRIMARY KEY,
  sale_id INTEGER NOT NULL UNIQUE REFERENCES sales(id),
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  original_amount_usd NUMERIC(12, 4) NOT NULL CHECK (original_amount_usd >= 0),
  paid_amount_usd NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (paid_amount_usd >= 0),
  balance_usd NUMERIC(12, 4) NOT NULL CHECK (balance_usd >= 0),
  status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'partial', 'paid', 'cancelled')),
  due_date TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  sale_id INTEGER REFERENCES sales(id),
  customer_id INTEGER REFERENCES customers(id),
  debt_id INTEGER REFERENCES debts(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  amount_usd NUMERIC(12, 4) NOT NULL,
  exchange_rate NUMERIC(12, 2) NOT NULL CHECK (exchange_rate > 0),
  amount_khr INTEGER NOT NULL,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'aba_qr')),
  payment_type TEXT NOT NULL CHECK (payment_type IN ('sale', 'debt_payment', 'refund')),
  notes TEXT NOT NULL DEFAULT '',
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id SERIAL PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  batch_id INTEGER REFERENCES stock_batches(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  movement_type TEXT NOT NULL CHECK (movement_type IN ('purchase', 'sale', 'refund', 'adjustment')),
  quantity_change NUMERIC(12, 3) NOT NULL,
  quantity_before NUMERIC(12, 3) NOT NULL,
  quantity_after NUMERIC(12, 3) NOT NULL,
  reference_type TEXT NOT NULL DEFAULT '',
  reference_id INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
CREATE INDEX IF NOT EXISTS idx_batches_product_expiry ON stock_batches(product_id, expiry_date);
CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at);
CREATE INDEX IF NOT EXISTS idx_debts_customer ON debts(customer_id, status);
CREATE INDEX IF NOT EXISTS idx_movements_product ON stock_movements(product_id, created_at);

import type { DbClient } from '../connection';
import { toISTDateString } from '../../electron/shared/calculations';

export interface DateRangeFilter {
  businessId: number;
  dateFrom: string;
  dateTo: string;
}

export function getDashboardMetrics(db: DbClient, params: DateRangeFilter) {
  const todayStr = toISTDateString();
  const monthStart = `${todayStr.slice(0, 7)}-01`;

  const todaySales = db.get<{ total: number }>(
    `SELECT COALESCE(SUM(total_paise), 0) AS total FROM sales
     WHERE business_id = ? AND status = 'completed' AND substr(sale_date, 1, 10) = ?`,
    params.businessId,
    todayStr
  )?.total ?? 0;

  const todayPurchases = db.get<{ total: number }>(
    `SELECT COALESCE(SUM(total_paise), 0) AS total FROM purchases
     WHERE business_id = ? AND status = 'confirmed' AND substr(purchase_date, 1, 10) = ?`,
    params.businessId,
    todayStr
  )?.total ?? 0;

  const todayCashCollection = db.get<{ total: number }>(
    `SELECT COALESCE(SUM(amount_paise), 0) AS total FROM account_transactions
     WHERE business_id = ? AND direction = 'in' AND tx_type IN ('receipt', 'refund_in')
       AND substr(tx_date, 1, 10) = ?`,
    params.businessId,
    todayStr
  )?.total ?? 0;

  const todayExpenses = db.get<{ total: number }>(
    `SELECT COALESCE(SUM(amount_paise), 0) AS total FROM expenses
     WHERE business_id = ? AND status = 'recorded' AND substr(expense_date, 1, 10) = ?`,
    params.businessId,
    todayStr
  )?.total ?? 0;

  const receivables = db.get<{ total: number }>(
    `SELECT COALESCE(SUM(CASE WHEN current_balance_paise > 0 THEN current_balance_paise ELSE 0 END), 0) AS total
     FROM customers WHERE business_id = ? AND is_active = 1`,
    params.businessId
  )?.total ?? 0;

  const payables = db.get<{ total: number }>(
    `SELECT COALESCE(SUM(CASE WHEN current_balance_paise > 0 THEN current_balance_paise ELSE 0 END), 0) AS total
     FROM suppliers WHERE business_id = ? AND is_active = 1`,
    params.businessId
  )?.total ?? 0;

  const productStats = db.get<{ total: number; low: number; out: number }>(
    `SELECT
       COUNT(*) AS total,
       COALESCE(SUM(CASE WHEN current_stock_milli > 0 AND current_stock_milli <= min_stock_milli THEN 1 ELSE 0 END), 0) AS low,
       COALESCE(SUM(CASE WHEN current_stock_milli <= 0 THEN 1 ELSE 0 END), 0) AS out
     FROM products WHERE business_id = ? AND is_archived = 0`,
    params.businessId
  );

  const totalCustomers = db.get<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM customers WHERE business_id = ? AND is_active = 1 AND is_walk_in = 0`,
    params.businessId
  )?.cnt ?? 0;

  const totalSuppliers = db.get<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM suppliers WHERE business_id = ? AND is_active = 1`,
    params.businessId
  )?.cnt ?? 0;

  // Monthly revenue & profit estimate (Weighted Average Cost snapshot basis minus returns & expenses)
  const monthlySalesAgg = db.get<{ revenue: number; cogs: number }>(
    `SELECT
       COALESCE(SUM(COALESCE(total_paise, 0) - COALESCE(round_off_paise, 0) - COALESCE(total_gst_paise, 0)), 0) AS revenue,
       COALESCE(SUM(COALESCE(total_cost_paise, 0)), 0) AS cogs
     FROM sales
     WHERE business_id = ? AND status = 'completed'
       AND substr(sale_date, 1, 10) >= ? AND substr(sale_date, 1, 10) <= ?`,
    params.businessId,
    monthStart,
    todayStr
  );
  const monthlyReturnsAgg = db.get<{ returns_val: number; restocked_cogs: number }>(
    `SELECT
       COALESCE(SUM(CASE
         WHEN s.total_gst_paise > 0 AND si.line_total_paise > 0
           THEN ROUND(cni.line_total_paise * 1.0 * si.taxable_paise / si.line_total_paise)
         ELSE cni.line_total_paise
       END), 0) AS returns_val,
       COALESCE((
         SELECT SUM(ROUND(cni.quantity_milli * si.cost_price_snapshot_paise / 1000.0))
         FROM credit_note_items cni
         JOIN credit_notes cn2 ON cn2.id = cni.credit_note_id
         JOIN sale_items si ON si.id = cni.sale_item_id
         WHERE cn2.business_id = ? AND cni.is_restockable = 1
           AND substr(cn2.credit_note_date, 1, 10) >= ? AND substr(cn2.credit_note_date, 1, 10) <= ?
       ), 0) AS restocked_cogs
     FROM credit_notes cn
     LEFT JOIN credit_note_items cni ON cni.credit_note_id = cn.id
     LEFT JOIN sale_items si ON si.id = cni.sale_item_id
     LEFT JOIN sales s ON s.id = cn.sale_id
     WHERE cn.business_id = ? AND substr(cn.credit_note_date, 1, 10) >= ? AND substr(cn.credit_note_date, 1, 10) <= ?`,
    params.businessId,
    monthStart,
    todayStr,
    params.businessId,
    monthStart,
    todayStr
  );
  const monthlyExpenses = db.get<{ total: number }>(
    `SELECT COALESCE(SUM(amount_paise), 0) AS total FROM expenses
     WHERE business_id = ? AND status = 'recorded'
       AND substr(expense_date, 1, 10) >= ? AND substr(expense_date, 1, 10) <= ?`,
    params.businessId,
    monthStart,
    todayStr
  )?.total ?? 0;

  const monthlyRevenuePaise = Math.max(0, (monthlySalesAgg?.revenue ?? 0) - (monthlyReturnsAgg?.returns_val ?? 0));
  const monthlyCogsPaise = Math.max(0, (monthlySalesAgg?.cogs ?? 0) - (monthlyReturnsAgg?.restocked_cogs ?? 0));
  const monthlyGrossProfitEstimatePaise = monthlyRevenuePaise - monthlyCogsPaise;
  const monthlyNetProfitEstimatePaise = monthlyGrossProfitEstimatePaise - monthlyExpenses;

  // Filtered range charts
  const dailySalesChart = db.all<{ date: string; sales_paise: number; count: number }>(
    `SELECT substr(sale_date, 1, 10) AS date,
            COALESCE(SUM(COALESCE(total_paise, 0)), 0) AS sales_paise,
            COUNT(*) AS count
     FROM sales
     WHERE business_id = ? AND status = 'completed'
       AND substr(sale_date, 1, 10) BETWEEN ? AND ?
     GROUP BY substr(sale_date, 1, 10)
     ORDER BY date ASC`,
    params.businessId,
    params.dateFrom,
    params.dateTo
  );

  const monthlySalesChart = db.all<{ month: string; sales_paise: number; purchases_paise: number }>(
    `SELECT m AS month,
            COALESCE((SELECT SUM(total_paise) FROM sales WHERE business_id = ? AND status = 'completed' AND substr(sale_date, 1, 7) = m), 0) AS sales_paise,
            COALESCE((SELECT SUM(total_paise) FROM purchases WHERE business_id = ? AND status = 'confirmed' AND substr(purchase_date, 1, 7) = m), 0) AS purchases_paise
     FROM (
       SELECT substr(sale_date, 1, 7) AS m FROM sales WHERE business_id = ? AND status = 'completed'
       UNION
       SELECT substr(purchase_date, 1, 7) AS m FROM purchases WHERE business_id = ? AND status = 'confirmed'
     )
     ORDER BY m DESC LIMIT 12`,
    params.businessId,
    params.businessId,
    params.businessId,
    params.businessId
  ).reverse();

  const paymentMethodsChart = db.all<{ method: string; total_paise: number; count: number }>(
    `SELECT payment_method AS method, COALESCE(SUM(total_paise), 0) AS total_paise, COUNT(*) AS count
     FROM sales
     WHERE business_id = ? AND status = 'completed'
       AND substr(sale_date, 1, 10) BETWEEN ? AND ?
     GROUP BY payment_method
     ORDER BY total_paise DESC`,
    params.businessId,
    params.dateFrom,
    params.dateTo
  );

  const topProductsChart = db.all<{ product_id: number; product_name: string; qty_milli: number; revenue_paise: number }>(
    `SELECT si.product_id, si.product_name,
            COALESCE(SUM(
              si.quantity_milli - COALESCE(si.returned_qty_milli, 0)
            ), 0) AS qty_milli,
            COALESCE(SUM(
              CASE
                WHEN COALESCE(s.total_gst_paise, 0) > 0
                  THEN COALESCE(si.taxable_paise, 0)
                ELSE COALESCE(si.line_total_paise, 0)
              END
            ), 0) AS revenue_paise
     FROM sale_items si
     JOIN sales s ON s.id = si.sale_id
     WHERE s.business_id = ? AND s.status = 'completed'
       AND substr(s.sale_date, 1, 10) BETWEEN ? AND ?
     GROUP BY si.product_id, si.product_name
     ORDER BY revenue_paise DESC
     LIMIT 8`,
    params.businessId,
    params.dateFrom,
    params.dateTo
  );

  const topCategoriesChart = db.all<{ category_name: string; revenue_paise: number }>(
    `SELECT COALESCE(c.name, 'Uncategorized') AS category_name,
            COALESCE(SUM(
              CASE
                WHEN COALESCE(s.total_gst_paise, 0) > 0
                  THEN COALESCE(si.taxable_paise, 0)
                ELSE COALESCE(si.line_total_paise, 0)
              END
            ), 0) AS revenue_paise
     FROM sale_items si
     JOIN sales s ON s.id = si.sale_id
     JOIN products p ON p.id = si.product_id
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE s.business_id = ? AND s.status = 'completed'
       AND substr(s.sale_date, 1, 10) BETWEEN ? AND ?
     GROUP BY COALESCE(c.name, 'Uncategorized')
     ORDER BY revenue_paise DESC
     LIMIT 8`,
    params.businessId,
    params.dateFrom,
    params.dateTo
  );

  const expensesOverviewChart = db.all<{ category_name: string; total_paise: number }>(
    `SELECT ec.name AS category_name, COALESCE(SUM(e.amount_paise), 0) AS total_paise
     FROM expenses e
     JOIN expense_categories ec ON ec.id = e.category_id
     WHERE e.business_id = ? AND e.status = 'recorded'
       AND substr(e.expense_date, 1, 10) BETWEEN ? AND ?
     GROUP BY ec.name
     ORDER BY total_paise DESC`,
    params.businessId,
    params.dateFrom,
    params.dateTo
  );

  const profitTrendChart = db.all<{ date: string; revenue_paise: number; cogs_paise: number; expenses_paise: number }>(
    `SELECT d AS date,
            COALESCE((SELECT SUM(total_paise - round_off_paise - total_gst_paise) FROM sales WHERE business_id = ? AND status = 'completed' AND substr(sale_date, 1, 10) = d), 0) AS revenue_paise,
            COALESCE((SELECT SUM(total_cost_paise) FROM sales WHERE business_id = ? AND status = 'completed' AND substr(sale_date, 1, 10) = d), 0) AS cogs_paise,
            COALESCE((SELECT SUM(amount_paise) FROM expenses WHERE business_id = ? AND status = 'recorded' AND substr(expense_date, 1, 10) = d), 0) AS expenses_paise
     FROM (
       SELECT substr(sale_date, 1, 10) AS d FROM sales WHERE business_id = ? AND status = 'completed' AND substr(sale_date, 1, 10) BETWEEN ? AND ?
       UNION
       SELECT substr(expense_date, 1, 10) AS d FROM expenses WHERE business_id = ? AND status = 'recorded' AND substr(expense_date, 1, 10) BETWEEN ? AND ?
     )
     ORDER BY d ASC`,
    params.businessId,
    params.businessId,
    params.businessId,
    params.businessId, params.dateFrom, params.dateTo,
    params.businessId, params.dateFrom, params.dateTo
  ).map((r) => ({
    date: r.date,
    revenue_paise: r.revenue_paise,
    gross_profit_paise: r.revenue_paise - r.cogs_paise,
    net_profit_estimate_paise: r.revenue_paise - r.cogs_paise - r.expenses_paise,
  }));

  return {
    cards: {
      todaySalesPaise: todaySales,
      todayPurchasesPaise: todayPurchases,
      todayCashCollectionPaise: todayCashCollection,
      todayExpensesPaise: todayExpenses,
      totalReceivablesPaise: receivables,
      totalPayablesPaise: payables,
      totalProducts: productStats?.total ?? 0,
      lowStockProducts: productStats?.low ?? 0,
      outOfStockProducts: productStats?.out ?? 0,
      totalCustomers,
      totalSuppliers,
      monthlyRevenuePaise,
      monthlyGrossProfitEstimatePaise,
      monthlyProfitEstimatePaise: monthlyNetProfitEstimatePaise,
    },
    charts: {
      dailySalesChart,
      monthlySalesChart,
      paymentMethodsChart,
      topProductsChart,
      topCategoriesChart,
      expensesOverviewChart,
      profitTrendChart,
    },
  };
}

export function runReportQuery(
  db: DbClient,
  params: {
    businessId: number;
    reportType: string;
    dateFrom: string;
    dateTo: string;
    search?: string;
    limit?: number;
    offset?: number;
  }
) {
  const { businessId, reportType, dateFrom, dateTo } = params;
  const search = params.search?.trim() ? `%${params.search.trim()}%` : null;
  const limit = Math.min(500, Math.max(1, params.limit ?? 100));
  const offset = Math.max(0, params.offset ?? 0);

  switch (reportType) {
    case 'sales_daily':
      return paginatedReport(
        db,
        `SELECT substr(sale_date, 1, 10) AS period, COUNT(*) AS invoice_count,
                SUM(subtotal_paise) AS subtotal_paise, SUM(item_discount_paise + overall_discount_paise) AS discount_paise,
                SUM(total_paise) AS total_paise, SUM(paid_paise) AS paid_paise, SUM(balance_paise) AS balance_paise
         FROM sales WHERE business_id = ? AND status = 'completed' AND substr(sale_date, 1, 10) BETWEEN ? AND ?
         GROUP BY substr(sale_date, 1, 10) ORDER BY period DESC`,
        [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'sales_weekly':
      return paginatedReport(
        db,
        `SELECT strftime('%Y-W%W', sale_date) AS period, COUNT(*) AS invoice_count,
                SUM(total_paise) AS total_paise, SUM(paid_paise) AS paid_paise, SUM(balance_paise) AS balance_paise
         FROM sales WHERE business_id = ? AND status = 'completed' AND substr(sale_date, 1, 10) BETWEEN ? AND ?
         GROUP BY strftime('%Y-W%W', sale_date) ORDER BY period DESC`,
        [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'sales_monthly':
      return paginatedReport(
        db,
        `SELECT substr(sale_date, 1, 7) AS period, COUNT(*) AS invoice_count,
                SUM(total_paise) AS total_paise, SUM(paid_paise) AS paid_paise, SUM(balance_paise) AS balance_paise
         FROM sales WHERE business_id = ? AND status = 'completed' AND substr(sale_date, 1, 10) BETWEEN ? AND ?
         GROUP BY substr(sale_date, 1, 7) ORDER BY period DESC`,
        [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'sales_yearly':
      return paginatedReport(
        db,
        `SELECT substr(sale_date, 1, 4) AS period, COUNT(*) AS invoice_count,
                SUM(total_paise) AS total_paise, SUM(paid_paise) AS paid_paise, SUM(balance_paise) AS balance_paise
         FROM sales WHERE business_id = ? AND status = 'completed' AND substr(sale_date, 1, 10) BETWEEN ? AND ?
         GROUP BY substr(sale_date, 1, 4) ORDER BY period DESC`,
        [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'sales_by_customer':
      return paginatedReport(
        db,
        `SELECT s.customer_id, s.customer_name, s.customer_phone, COUNT(*) AS invoice_count,
                SUM(s.total_paise) AS total_paise, SUM(s.paid_paise) AS paid_paise, SUM(s.balance_paise) AS balance_paise
         FROM sales s
         WHERE s.business_id = ? AND s.status = 'completed' AND substr(s.sale_date, 1, 10) BETWEEN ? AND ?
           ${search ? 'AND (s.customer_name LIKE ? OR s.customer_phone LIKE ?)' : ''}
         GROUP BY s.customer_id, s.customer_name, s.customer_phone ORDER BY total_paise DESC`,
        search ? [businessId, dateFrom, dateTo, search, search] : [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'sales_by_product':
      return paginatedReport(
        db,
        `SELECT si.product_id, si.product_name, si.sku,
                SUM(si.quantity_milli) AS sold_qty_milli, SUM(si.returned_qty_milli) AS returned_qty_milli,
                SUM(si.line_total_paise) AS revenue_paise, SUM(si.line_cost_paise) AS cost_paise,
                SUM(si.line_total_paise - si.line_cost_paise) AS gross_profit_paise
         FROM sale_items si JOIN sales s ON s.id = si.sale_id
         WHERE s.business_id = ? AND s.status = 'completed' AND substr(s.sale_date, 1, 10) BETWEEN ? AND ?
           ${search ? 'AND (si.product_name LIKE ? OR si.sku LIKE ?)' : ''}
         GROUP BY si.product_id, si.product_name, si.sku ORDER BY revenue_paise DESC`,
        search ? [businessId, dateFrom, dateTo, search, search] : [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'sales_by_category':
      return paginatedReport(
        db,
        `SELECT COALESCE(c.name, 'Uncategorized') AS category_name,
                SUM(si.quantity_milli) AS sold_qty_milli,
                SUM(si.line_total_paise) AS revenue_paise,
                SUM(si.line_total_paise - si.line_cost_paise) AS gross_profit_paise
         FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         JOIN products p ON p.id = si.product_id
         LEFT JOIN categories c ON c.id = p.category_id
         WHERE s.business_id = ? AND s.status = 'completed' AND substr(s.sale_date, 1, 10) BETWEEN ? AND ?
         GROUP BY COALESCE(c.name, 'Uncategorized') ORDER BY revenue_paise DESC`,
        [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'sales_cash':
      return paginatedReport(
        db,
        `SELECT invoice_number, sale_date, customer_name, payment_method, total_paise, paid_paise
         FROM sales WHERE business_id = ? AND status = 'completed' AND payment_method = 'cash'
           AND substr(sale_date, 1, 10) BETWEEN ? AND ?
         ORDER BY sale_date DESC, id DESC`,
        [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'sales_credit':
      return paginatedReport(
        db,
        `SELECT invoice_number, sale_date, customer_name, customer_phone, total_paise, paid_paise, balance_paise, payment_status
         FROM sales WHERE business_id = ? AND status = 'completed' AND (payment_method = 'credit' OR balance_paise > 0)
           AND substr(sale_date, 1, 10) BETWEEN ? AND ?
         ORDER BY balance_paise DESC, sale_date DESC`,
        [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'sales_returns':
      return paginatedReport(
        db,
        `SELECT cn.credit_note_number, cn.original_invoice_number, cn.credit_note_date, cn.customer_name,
                cn.reason, cn.total_paise, cn.refund_action, cn.refund_method, cn.refund_status
         FROM credit_notes cn
         WHERE cn.business_id = ? AND substr(cn.credit_note_date, 1, 10) BETWEEN ? AND ?
         ORDER BY cn.credit_note_date DESC, cn.id DESC`,
        [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'sales_discounts':
      return paginatedReport(
        db,
        `SELECT invoice_number, sale_date, customer_name, subtotal_paise, item_discount_paise,
                overall_discount_paise, (item_discount_paise + overall_discount_paise) AS total_discount_paise, total_paise
         FROM sales WHERE business_id = ? AND status = 'completed'
           AND (item_discount_paise > 0 OR overall_discount_paise > 0)
           AND substr(sale_date, 1, 10) BETWEEN ? AND ?
         ORDER BY total_discount_paise DESC`,
        [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'purchases_daily':
      return paginatedReport(
        db,
        `SELECT substr(purchase_date, 1, 10) AS period, COUNT(*) AS purchase_count,
                SUM(total_paise) AS total_paise, SUM(paid_paise) AS paid_paise, SUM(balance_paise) AS balance_paise
         FROM purchases WHERE business_id = ? AND status = 'confirmed' AND substr(purchase_date, 1, 10) BETWEEN ? AND ?
         GROUP BY substr(purchase_date, 1, 10) ORDER BY period DESC`,
        [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'purchases_monthly':
      return paginatedReport(
        db,
        `SELECT substr(purchase_date, 1, 7) AS period, COUNT(*) AS purchase_count,
                SUM(total_paise) AS total_paise, SUM(paid_paise) AS paid_paise, SUM(balance_paise) AS balance_paise
         FROM purchases WHERE business_id = ? AND status = 'confirmed' AND substr(purchase_date, 1, 10) BETWEEN ? AND ?
         GROUP BY substr(purchase_date, 1, 7) ORDER BY period DESC`,
        [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'purchases_by_supplier':
      return paginatedReport(
        db,
        `SELECT supplier_id, supplier_name, COUNT(*) AS purchase_count,
                SUM(total_paise) AS total_paise, SUM(paid_paise) AS paid_paise, SUM(balance_paise) AS balance_paise
         FROM purchases WHERE business_id = ? AND status = 'confirmed' AND substr(purchase_date, 1, 10) BETWEEN ? AND ?
         GROUP BY supplier_id, supplier_name ORDER BY total_paise DESC`,
        [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'purchases_by_product':
      return paginatedReport(
        db,
        `SELECT pi.product_id, pi.product_name, SUM(pi.quantity_milli) AS purchased_qty_milli,
                SUM(pi.returned_qty_milli) AS returned_qty_milli, SUM(pi.line_total_paise) AS total_paise
         FROM purchase_items pi JOIN purchases p ON p.id = pi.purchase_id
         WHERE p.business_id = ? AND p.status = 'confirmed' AND substr(p.purchase_date, 1, 10) BETWEEN ? AND ?
         GROUP BY pi.product_id, pi.product_name ORDER BY total_paise DESC`,
        [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'purchase_returns':
      return paginatedReport(
        db,
        `SELECT dn.debit_note_number, dn.original_purchase_number, dn.debit_note_date, dn.supplier_name,
                dn.reason, dn.total_paise, dn.settlement_action, dn.refund_method
         FROM debit_notes dn
         WHERE dn.business_id = ? AND substr(dn.debit_note_date, 1, 10) BETWEEN ? AND ?
         ORDER BY dn.debit_note_date DESC`,
        [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'inventory_current':
      return paginatedReport(
        db,
        `SELECT p.id, p.name, p.sku, p.barcode, c.name AS category_name, u.short_name AS unit,
                p.current_stock_milli, p.min_stock_milli, p.avg_cost_paise, p.selling_price_paise,
                ROUND(p.current_stock_milli * p.avg_cost_paise / 1000.0) AS stock_value_paise
         FROM products p
         LEFT JOIN categories c ON c.id = p.category_id
         LEFT JOIN units u ON u.id = p.unit_id
         WHERE p.business_id = ? AND p.is_archived = 0
           ${search ? 'AND (p.name LIKE ? OR p.sku LIKE ? OR p.barcode LIKE ?)' : ''}
         ORDER BY p.name ASC`,
        search ? [businessId, search, search, search] : [businessId],
        limit,
        offset
      );

    case 'inventory_low_stock':
      return paginatedReport(
        db,
        `SELECT p.id, p.name, p.sku, u.short_name AS unit, p.current_stock_milli, p.min_stock_milli, p.purchase_price_paise
         FROM products p LEFT JOIN units u ON u.id = p.unit_id
         WHERE p.business_id = ? AND p.is_archived = 0 AND p.current_stock_milli > 0 AND p.current_stock_milli <= p.min_stock_milli
         ORDER BY p.current_stock_milli ASC`,
        [businessId],
        limit,
        offset
      );

    case 'inventory_out_of_stock':
      return paginatedReport(
        db,
        `SELECT p.id, p.name, p.sku, u.short_name AS unit, p.current_stock_milli, p.min_stock_milli, p.purchase_price_paise
         FROM products p LEFT JOIN units u ON u.id = p.unit_id
         WHERE p.business_id = ? AND p.is_archived = 0 AND p.current_stock_milli <= 0
         ORDER BY p.name ASC`,
        [businessId],
        limit,
        offset
      );

    case 'inventory_valuation': {
      const data = paginatedReport(
        db,
        `SELECT p.id, p.name, p.sku, p.current_stock_milli, p.avg_cost_paise, p.selling_price_paise,
                ROUND(p.current_stock_milli * p.avg_cost_paise / 1000.0) AS cost_valuation_paise,
                ROUND(p.current_stock_milli * p.selling_price_paise / 1000.0) AS retail_valuation_paise
         FROM products p
         WHERE p.business_id = ? AND p.is_archived = 0 AND p.current_stock_milli != 0
         ORDER BY cost_valuation_paise DESC`,
        [businessId],
        limit,
        offset
      );
      const totals = db.get<{ cost_val: number; retail_val: number }>(
        `SELECT COALESCE(SUM(ROUND(current_stock_milli * avg_cost_paise / 1000.0)), 0) AS cost_val,
                COALESCE(SUM(ROUND(current_stock_milli * selling_price_paise / 1000.0)), 0) AS retail_val
         FROM products WHERE business_id = ? AND is_archived = 0 AND current_stock_milli > 0`,
        businessId
      );
      return { ...data, summary: { costValuationPaise: totals?.cost_val ?? 0, retailValuationPaise: totals?.retail_val ?? 0 } };
    }

    case 'inventory_movements':
      return paginatedReport(
        db,
        `SELECT sm.created_at, p.name AS product_name, sm.movement_type, sm.reference_number,
                sm.qty_delta_milli, sm.balance_after_milli, sm.unit_cost_paise, sm.reason
         FROM stock_movements sm JOIN products p ON p.id = sm.product_id
         WHERE sm.business_id = ? AND substr(sm.created_at, 1, 10) BETWEEN ? AND ?
         ORDER BY sm.id DESC`,
        [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'inventory_damaged':
      return paginatedReport(
        db,
        `SELECT sm.created_at, p.name AS product_name, sm.movement_type, sm.reference_number,
                sm.qty_delta_milli, sm.unit_cost_paise,
                ABS(ROUND(sm.qty_delta_milli * sm.unit_cost_paise / 1000.0)) AS estimated_loss_paise, sm.reason
         FROM stock_movements sm JOIN products p ON p.id = sm.product_id
         WHERE sm.business_id = ? AND sm.movement_type IN ('damaged', 'wastage')
           AND substr(sm.created_at, 1, 10) BETWEEN ? AND ?
         ORDER BY sm.id DESC`,
        [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'inventory_adjustments':
      return paginatedReport(
        db,
        `SELECT sa.adjustment_number, sa.adjustment_date, sa.reason_type, p.name AS product_name,
                sai.previous_qty_milli, sai.adjusted_qty_milli, sai.new_qty_milli, sai.notes
         FROM stock_adjustment_items sai
         JOIN stock_adjustments sa ON sa.id = sai.adjustment_id
         JOIN products p ON p.id = sai.product_id
         WHERE sa.business_id = ? AND substr(sa.adjustment_date, 1, 10) BETWEEN ? AND ?
         ORDER BY sa.adjustment_date DESC, sai.id DESC`,
        [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'financial_profit_estimate': {
      const salesAgg = db.get<{
        invoice_count: number;
        gross_sales_paise: number;
        discounts_paise: number;
        gst_collected_paise: number;
        net_sales_paise: number;
        cogs_paise: number;
      }>(
        `SELECT COUNT(*) AS invoice_count,
                COALESCE(SUM(total_paise - round_off_paise), 0) AS gross_sales_paise,
                COALESCE(SUM(item_discount_paise + overall_discount_paise), 0) AS discounts_paise,
                COALESCE(SUM(total_gst_paise), 0) AS gst_collected_paise,
                COALESCE(SUM(total_paise - round_off_paise - total_gst_paise), 0) AS net_sales_paise,
                COALESCE(SUM(total_cost_paise), 0) AS cogs_paise
         FROM sales WHERE business_id = ? AND status = 'completed' AND substr(sale_date, 1, 10) BETWEEN ? AND ?`,
        businessId, dateFrom, dateTo
      );
      const returnsVal = db.get<{ total: number }>(
        `SELECT COALESCE(SUM(CASE
                   WHEN s.total_gst_paise > 0 AND si.line_total_paise > 0
                     THEN ROUND(cni.line_total_paise * 1.0 * si.taxable_paise / si.line_total_paise)
                   ELSE cni.line_total_paise
                 END), 0) AS total
         FROM credit_notes cn
         JOIN sales s ON s.id = cn.sale_id
         JOIN credit_note_items cni ON cni.credit_note_id = cn.id
         JOIN sale_items si ON si.id = cni.sale_item_id
         WHERE cn.business_id = ? AND substr(cn.credit_note_date, 1, 10) BETWEEN ? AND ?`,
        businessId, dateFrom, dateTo
      )?.total ?? 0;
      const restockedCogs = db.get<{ total: number }>(
        `SELECT COALESCE(SUM(ROUND(cni.quantity_milli * si.cost_price_snapshot_paise / 1000.0)), 0) AS total
         FROM credit_note_items cni
         JOIN credit_notes cn ON cn.id = cni.credit_note_id
         JOIN sale_items si ON si.id = cni.sale_item_id
         WHERE cn.business_id = ? AND cni.is_restockable = 1 AND substr(cn.credit_note_date, 1, 10) BETWEEN ? AND ?`,
        businessId, dateFrom, dateTo
      )?.total ?? 0;
      const expensesTotal = db.get<{ total: number }>(
        `SELECT COALESCE(SUM(amount_paise), 0) AS total FROM expenses
         WHERE business_id = ? AND status = 'recorded' AND substr(expense_date, 1, 10) BETWEEN ? AND ?`,
        businessId, dateFrom, dateTo
      )?.total ?? 0;

      const netRevenue = (salesAgg?.net_sales_paise ?? 0) - returnsVal;
      const netCogs = Math.max(0, (salesAgg?.cogs_paise ?? 0) - restockedCogs);
      const estimatedGrossProfit = netRevenue - netCogs;
      const estimatedNetProfit = estimatedGrossProfit - expensesTotal;

      return {
        items: [
          { metric: 'Completed Invoices', amount_paise: 0, display_note: String(salesAgg?.invoice_count ?? 0) },
          { metric: 'Gross Sales (incl. GST)', amount_paise: salesAgg?.gross_sales_paise ?? 0, display_note: 'Completed sales before returns and round-off' },
          { metric: 'Less: GST Collected', amount_paise: -(salesAgg?.gst_collected_paise ?? 0), display_note: 'Tax collected is excluded from business revenue' },
          { metric: 'Less: Sales Returns / Credit Notes', amount_paise: -returnsVal, display_note: 'Returns excluding GST, where applicable' },
          { metric: 'Net Sales Revenue (excl. GST)', amount_paise: netRevenue, display_note: 'Accrual revenue (distinct from cash collected)' },
          { metric: 'Less: Cost of Goods Sold (Weighted Avg Cost)', amount_paise: -netCogs, display_note: 'Uses sale-time cost snapshots minus restocked returns' },
          { metric: 'Estimated Gross Profit', amount_paise: estimatedGrossProfit, display_note: 'Management estimate — not finalized statutory books' },
          { metric: 'Less: Operating Expenses', amount_paise: -expensesTotal, display_note: 'Recorded business expenses in period' },
          { metric: 'Estimated Net Operating Profit', amount_paise: estimatedNetProfit, display_note: 'Management estimate (Weighted Average Cost method)' },
        ],
        total: 9,
      };
    }

    case 'financial_expenses':
      return paginatedReport(
        db,
        `SELECT ec.name AS category_name, COUNT(*) AS entry_count, SUM(e.amount_paise) AS total_paise
         FROM expenses e JOIN expense_categories ec ON ec.id = e.category_id
         WHERE e.business_id = ? AND e.status = 'recorded' AND substr(e.expense_date, 1, 10) BETWEEN ? AND ?
         GROUP BY ec.name ORDER BY total_paise DESC`,
        [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'financial_cash_book':
      return paginatedReport(
        db,
        `SELECT atx.tx_date, a.name AS account_name, atx.tx_type, atx.direction,
                atx.reference_number, atx.amount_paise, atx.balance_after_paise, atx.description
         FROM account_transactions atx JOIN accounts a ON a.id = atx.account_id
         WHERE atx.business_id = ? AND substr(atx.tx_date, 1, 10) BETWEEN ? AND ?
         ORDER BY atx.tx_date DESC, atx.id DESC`,
        [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    case 'financial_customer_outstanding':
      return paginatedReport(
        db,
        `SELECT id, name, phone, credit_limit_paise, current_balance_paise AS outstanding_paise
         FROM customers WHERE business_id = ? AND is_active = 1 AND current_balance_paise > 0
         ORDER BY current_balance_paise DESC`,
        [businessId],
        limit,
        offset
      );

    case 'financial_supplier_outstanding':
      return paginatedReport(
        db,
        `SELECT id, name, contact_person, phone, current_balance_paise AS payable_paise
         FROM suppliers WHERE business_id = ? AND is_active = 1 AND current_balance_paise > 0
         ORDER BY current_balance_paise DESC`,
        [businessId],
        limit,
        offset
      );

    case 'financial_payment_collection':
      return paginatedReport(
        db,
        `SELECT sp.payment_date, c.name AS customer_name, s.invoice_number, sp.payment_method,
                a.name AS account_name, sp.amount_paise, sp.reference_no
         FROM sale_payments sp
         JOIN customers c ON c.id = sp.customer_id
         LEFT JOIN sales s ON s.id = sp.sale_id
         LEFT JOIN accounts a ON a.id = sp.account_id
         WHERE sp.business_id = ? AND sp.status = 'completed' AND substr(sp.payment_date, 1, 10) BETWEEN ? AND ?
         ORDER BY sp.payment_date DESC, sp.id DESC`,
        [businessId, dateFrom, dateTo],
        limit,
        offset
      );

    default:
      return { items: [], total: 0 };
  }
}

function paginatedReport(
  db: DbClient,
  sql: string,
  args: (string | number)[],
  limit: number,
  offset: number
) {
  const countRow = db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM (${sql}) AS sub`, ...args);
  const items = db.all(`${sql} LIMIT ? OFFSET ?`, ...args, limit, offset);
  return { items, total: countRow?.cnt ?? 0 };
}

import { Router, Request, Response } from 'express';
import { pool } from './db.ts';
import { logger } from './utils/logger.ts';
import { validateOrder, ValidationResult } from './utils/validation.ts';
import { validatePagination, validateQuantity } from './middleware/validation.ts';
import { ORDER_STATUS, PAYMENT_METHODS, MESSAGES } from './utils/constants.ts';
import { authenticateUser } from './middleware/auth.ts';
import { cacheMiddleware, invalidateUserCache } from './middleware/cache.ts';
import multer from 'multer';
import csv from 'csv-parser';
import { Readable } from 'stream';

const upload = multer({ storage: multer.memoryStorage() });

const router = Router();

// Get all orders with pagination and filtering
router.get('/', validatePagination, cacheMiddleware(30), async (req: Request, res: Response) => {
  const client = await pool.connect();
  try {
    const { page = 1, limit = 10, status, channel, search } = req.query;
    const offset = (Number(page) - 1) * Number(limit);
    const limitNum = Math.min(Number(limit), 1000); // Allow higher limits for loading all orders, but cap at 1000 for safety
    
    // Get user info from session
    const userResult = await client.query(
      'SELECT merchant_id, role FROM oms.users WHERE user_id = $1',
      [(req as any).session.userId]
    );
    
    if (userResult.rows.length === 0) {
      logger.error('User not found in orders endpoint', {
        userId: (req as any).session.userId,
        sessionId: req.sessionID
      });
      return res.status(401).json({ message: 'User not found' });
    }
    
    const { merchant_id: merchantId, role } = userResult.rows[0];
    
    if (process.env.NODE_ENV === 'development') {
      logger.info('Orders endpoint called', {
        userId: (req as any).session.userId,
        role: role,
        merchantId: merchantId,
        queryParams: { page, limit, status, channel, search }
      });
    }
    
    // Optimized query with selective fields and proper joins
    let query = `
      SELECT o.order_id, o.customer_id, o.order_source, o.total_amount, o.status,
             o.payment_status, o.payment_method, o.created_at, o.updated_at,
             c.name as customer_name, c.phone as customer_phone, c.email as customer_email,
             COALESCE(p.amount, 0.00) as paid_amount,
             COALESCE((
               SELECT SUM(oi.total_price)
               FROM oms.order_items oi
               WHERE oi.order_id = o.order_id
             ), 0.00) as display_amount,
             COUNT(*) OVER() as total_count,
             COALESCE((
               SELECT JSON_AGG(
                 JSON_BUILD_OBJECT(
                   'product_id', oi.product_id,
                   'product_name', pr.product_name,
                   'quantity', oi.quantity,
                   'price_per_unit', oi.price_per_unit,
                   'total_price', oi.total_price,
                   'sku', oi.sku
                 )
               )
               FROM oms.order_items oi
               LEFT JOIN oms.products pr ON oi.product_id = pr.product_id
               WHERE oi.order_id = o.order_id
             ), '[]'::json) as order_items
      FROM oms.orders o
      LEFT JOIN oms.customers c ON o.customer_id = c.customer_id
      LEFT JOIN oms.order_payments p ON o.order_id = p.order_id
      WHERE o.merchant_id = $1
    `;
    const params: any[] = [merchantId];
    let paramIndex = 2;
    
    // If user is not admin, only show their assigned orders
    if (role !== 'admin') {
      query += ` AND o.user_id = $${paramIndex}`;
      params.push((req as any).session.userId);
      paramIndex++;
      
      if (process.env.NODE_ENV === 'development') {
        logger.info('Non-admin user - filtering by user_id', {
          userId: (req as any).session.userId,
          userIdType: typeof (req as any).session.userId,
          role: role
        });
      }
    }

    if (status && status !== 'all') {
      query += ` AND o.status = $${paramIndex}`;
      params.push(status);
      paramIndex++;
    }

    if (channel && channel !== 'all') {
      query += ` AND o.order_source = $${paramIndex}`;
      params.push(channel);
      paramIndex++;
    }

    if (search) {
      query += ` AND o.order_id = $${paramIndex}`;
      params.push(Number(search) || 0);
      paramIndex++;
    }

    query += ` ORDER BY o.order_id DESC LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
    params.push(limitNum, offset);

    if (process.env.NODE_ENV === 'development') {
      logger.info('Executing orders query', {
        query: query.replace(/\s+/g, ' '),
        params: params
      });
    }

    const result = await client.query(query, params);
    
    if (process.env.NODE_ENV === 'development') {
      logger.info('Orders query result', {
        rowCount: result.rows.length,
        totalCount: result.rows[0]?.total_count || 0,
        sampleRow: result.rows[0] ? {
          order_id: result.rows[0].order_id,
          customer_name: result.rows[0].customer_name,
          status: result.rows[0].status,
          total_amount: result.rows[0].total_amount,
          display_amount: result.rows[0].display_amount
        } : null
      });
    }
    
    // Enhanced response with debug info
    const response = {
      orders: result.rows,
      pagination: {
        page: Number(page),
        limit: limitNum,
        total: result.rows[0]?.total_count || 0,
        totalPages: Math.ceil((result.rows[0]?.total_count || 0) / limitNum)
      }
    };

    if (process.env.NODE_ENV === 'development') {
      (response as any).debug = {
        queryParams: { page, limit, status, channel, search },
        userRole: role,
        merchantId,
        userId: (req as any).session.userId,
        userIdType: typeof (req as any).session.userId,
        queryExecuted: query.replace(/\s+/g, ' '),
        params: params,
        resultCount: result.rows.length,
        sampleOrder: result.rows[0] ? {
          order_id: result.rows[0].order_id,
          display_amount: result.rows[0].display_amount,
          total_amount: result.rows[0].total_amount,
          customer_name: result.rows[0].customer_name,
          paid_amount: result.rows[0].paid_amount
        } : null
      };
    }

    // Add cache busting headers
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    res.json(response);
  } catch (error) {
    logger.error('Error fetching orders', {
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      userId: (req as any).session.userId,
      query: req.query,
      path: req.path
    });
    res.status(500).json({ 
      message: 'Failed to fetch orders',
      debug: process.env.NODE_ENV === 'development' ? {
        error: error instanceof Error ? error.message : String(error)
      } : undefined
    });
  } finally {
    client.release();
  }
});

// Add manual order endpoint
router.post('/add-manual', validateQuantity, async (req: Request, res: Response) => {
  logger.info('Manual order creation request', { body: req.body, userId: (req as any).session.userId });
  
  const client = await pool.connect();
  try {
    // Get merchant ID from current user session
    const userResult = await client.query(
      'SELECT merchant_id FROM oms.users WHERE user_id = $1',
      [(req as any).session.userId]
    );
    
    if (userResult.rows.length === 0) {
      logger.error('User not found for manual order', { userId: (req as any).session.userId });
      return res.status(401).json({ message: 'User not found' });
    }
    
    const merchantId = userResult.rows[0].merchant_id;
    
    await client.query('BEGIN');
    
    const { customerName, customerPhone, customerEmail, customerAddress, productName, quantity, unitPrice, orderSource } = req.body;

    // Calculate the correct total amount as quantity * unitPrice
    const calculatedTotalAmount = quantity * unitPrice;

    logger.info('Manual order creation - input validation', {
      quantity: quantity,
      unitPrice: unitPrice,
      calculatedTotal: calculatedTotalAmount,
      note: 'total_amount will be set to quantity * unitPrice'
    });

    // Create or find customer
    let customerId;
    const customerResult = await client.query(
      'SELECT customer_id FROM oms.customers WHERE phone = $1 AND merchant_id = $2',
      [customerPhone, merchantId]
    );
    
    if (customerResult.rows.length > 0) {
      customerId = customerResult.rows[0].customer_id;
    } else {
      const newCustomer = await client.query(
        'INSERT INTO oms.customers (merchant_id, name, phone, email, address) VALUES ($1, $2, $3, $4, $5) RETURNING customer_id',
        [merchantId, customerName, customerPhone, customerEmail, customerAddress]
      );
      customerId = newCustomer.rows[0].customer_id;
    }
    
    // Create order
    const orderResult = await client.query(
      'INSERT INTO oms.orders (merchant_id, customer_id, order_source, total_amount, status) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [merchantId, customerId, orderSource, calculatedTotalAmount, 'pending']
    );
    
    const order = orderResult.rows[0];
    logger.info('Order created in database', {
      orderId: order.order_id,
      orderTotalAmount: order.total_amount,
      expectedTotalAmount: calculatedTotalAmount,
      match: order.total_amount === calculatedTotalAmount
    });
    
    // Check if product exists in inventory
    const inventoryResult = await client.query(
      'SELECT p.product_id, i.quantity_available, i.cost_price FROM oms.products p JOIN oms.inventory i ON p.product_id = i.product_id WHERE p.product_name = $1 AND p.merchant_id = $2',
      [productName, merchantId]
    );
    
    if (inventoryResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: `Product "${productName}" not found in inventory. Please add it to inventory first.` });
    }
    
    const productId = inventoryResult.rows[0].product_id;
    const availableStock = inventoryResult.rows[0].quantity_available;
    const costPrice = inventoryResult.rows[0].cost_price || 0;
    
    if (availableStock < quantity) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: `Insufficient stock for "${productName}". Available: ${availableStock}, Required: ${quantity}` });
    }
    
    // Create order item with user-specified unitPrice (selling price), not inventory cost_price
    const calculatedTotalPrice = quantity * unitPrice;
    await client.query(
      'INSERT INTO oms.order_items (order_id, product_id, sku, quantity, price_per_unit, total_price) VALUES ($1, $2, $3, $4, $5, $6)',
      [order.order_id, productId, `SKU-${productId}`, quantity, unitPrice, calculatedTotalPrice]
    );
    
    logger.info('Order item created in database', {
      orderId: order.order_id,
      productId: productId,
      quantity: quantity,
      unitPrice: unitPrice,
      calculatedTotalPrice: calculatedTotalPrice,
      insertedTotalPrice: calculatedTotalPrice,
      note: 'total_price now calculated as quantity * unitPrice'
    });
    
    // Update inventory - deduct ordered quantity
    await client.query(
      'UPDATE oms.inventory SET quantity_available = quantity_available - $1 WHERE product_id = $2 AND merchant_id = $3',
      [quantity, productId, merchantId]
    );
    
    // Log initial order status to history table
    await client.query(
      'INSERT INTO oms.order_status_history (order_id, old_status, new_status, changed_by) VALUES ($1, $2, $3, $4)',
      [order.order_id, null, 'pending', (req as any).session.userId]
    );
    await client.query('COMMIT');

    // Invalidate cache after creating order
    invalidateUserCache((req as any).session.userId);

    // Get the complete order data with customer info like the orders list API
    const completeOrderResult = await client.query(`
      SELECT o.order_id, o.customer_id, o.order_source, o.total_amount, o.status,
             o.payment_status, o.payment_method, o.created_at, o.updated_at,
             c.name as customer_name, c.phone as customer_phone, c.email as customer_email,
             COALESCE((
               SELECT SUM(oi.total_price)
               FROM oms.order_items oi
               WHERE oi.order_id = o.order_id
             ), 0.00) as display_amount,
             COALESCE((
               SELECT JSON_AGG(
                 JSON_BUILD_OBJECT(
                   'product_id', oi.product_id,
                   'product_name', pr.product_name,
                   'quantity', oi.quantity,
                   'price_per_unit', oi.price_per_unit,
                   'total_price', oi.total_price,
                   'sku', oi.sku
                 )
               )
               FROM oms.order_items oi
               LEFT JOIN oms.products pr ON oi.product_id = pr.product_id
               WHERE oi.order_id = o.order_id
             ), '[]'::json) as order_items
      FROM oms.orders o
      LEFT JOIN oms.customers c ON o.customer_id = c.customer_id
      WHERE o.order_id = $1 AND o.merchant_id = $2
    `, [order.order_id, merchantId]);

    const completeOrder = completeOrderResult.rows[0];

    // Send WebSocket notification for live updates
    if (global.io) {
      global.io.emit('orderCreated', {
        type: 'orderCreated',
        order: completeOrder,
        timestamp: new Date().toISOString()
      });
    }

    logger.info('Manual order created successfully', {
      orderId: order.order_id,
      customerName: completeOrder.customer_name,
      displayAmount: completeOrder.display_amount,
      orderItemsCount: completeOrder.order_items ? completeOrder.order_items.length : 0,
      orderItems: completeOrder.order_items
    });

    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.status(201).json(completeOrder);
  } catch (error) {
    await client.query('ROLLBACK');
    logger.error('Error creating manual order', error instanceof Error ? error.message : String(error));
    res.status(500).json({ message: 'Failed to create order' });
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  } finally {
    client.release();
  }
});

// Create new order
router.post('/', async (req: Request, res: Response) => {
  const client = await pool.connect();
  try {
    // Get merchant ID from current user session
    const userResult = await client.query(
      'SELECT merchant_id FROM oms.users WHERE user_id = $1',
      [(req as any).session.userId]
    );
    
    if (userResult.rows.length === 0) {
      return res.status(401).json({ message: 'User not found' });
    }
    
    const merchantId = userResult.rows[0].merchant_id;
    
    await client.query('BEGIN');
    
    const { channel, items, totalAmount } = req.body;

    // Calculate the correct total amount as sum of all items (quantity * unitPrice)
    const orderTotalAmount = items.reduce((sum, item) => sum + (item.quantity * item.unitPrice), 0);

    logger.info('Bulk order creation - total calculation', {
      itemsCount: items.length,
      items: items.map(item => ({ quantity: item.quantity, unitPrice: item.unitPrice, itemTotal: item.quantity * item.unitPrice })),
      calculatedTotalAmount: orderTotalAmount,
      providedTotalAmount: totalAmount
    });

    // Insert order
    const orderResult = await client.query(`
      INSERT INTO oms.orders (merchant_id, order_source, total_amount, status)
      VALUES ($1, $2, $3, 'pending')
      RETURNING *
    `, [merchantId, channel, orderTotalAmount]);

    const order = orderResult.rows[0];

    // Insert order items
    for (const item of items) {
      const calculatedTotalPrice = item.quantity * item.unitPrice;
      await client.query(`
        INSERT INTO oms.order_items (order_id, product_id, sku, quantity, price_per_unit, total_price)
        VALUES ($1, $2, $3, $4, $5, $6)
      `, [order.order_id, item.productId, item.sku || 'SKU', item.quantity, item.unitPrice, calculatedTotalPrice]);

      // Update inventory
      await client.query(`
        UPDATE oms.inventory 
        SET quantity_available = quantity_available - $1
        WHERE product_id = $2 AND merchant_id = $3
      `, [item.quantity, item.productId, merchantId]);
    }

    // Log initial order status to history table
    await client.query(
      'INSERT INTO oms.order_status_history (order_id, old_status, new_status, changed_by) VALUES ($1, $2, $3, $4)',
      [order.order_id, null, 'pending', (req as any).session.userId]
    );

    await client.query('COMMIT');

    // Invalidate cache after creating order
    invalidateUserCache((req as any).session.userId);

    // Get the complete order data with customer info like the orders list API
    const completeOrderResult = await client.query(`
      SELECT o.order_id, o.customer_id, o.order_source, o.total_amount, o.status,
             o.payment_status, o.payment_method, o.created_at, o.updated_at,
             c.name as customer_name, c.phone as customer_phone, c.email as customer_email,
             COALESCE((
               SELECT SUM(oi.total_price)
               FROM oms.order_items oi
               WHERE oi.order_id = o.order_id
             ), 0.00) as display_amount,
             COALESCE((
               SELECT JSON_AGG(
                 JSON_BUILD_OBJECT(
                   'product_id', oi.product_id,
                   'product_name', pr.product_name,
                   'quantity', oi.quantity,
                   'price_per_unit', oi.price_per_unit,
                   'total_price', oi.total_price,
                   'sku', oi.sku
                 )
               )
               FROM oms.order_items oi
               LEFT JOIN oms.products pr ON oi.product_id = pr.product_id
               WHERE oi.order_id = o.order_id
             ), '[]'::json) as order_items
      FROM oms.orders o
      LEFT JOIN oms.customers c ON o.customer_id = c.customer_id
      WHERE o.order_id = $1 AND o.merchant_id = $2
    `, [order.order_id, merchantId]);

    const completeOrder = completeOrderResult.rows[0];

    // Send WebSocket notification for live updates
    if (global.io) {
      global.io.emit('orderCreated', {
        type: 'orderCreated',
        order: completeOrder,
        timestamp: new Date().toISOString()
      });
    }

    logger.info('Order created successfully', {
      orderId: order.order_id,
      customerName: completeOrder.customer_name,
      displayAmount: completeOrder.display_amount
    });

    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.status(201).json(completeOrder);
  } catch (error) {
    await client.query('ROLLBACK');
    logger.error('Error creating order', error instanceof Error ? error.message : String(error));
    res.status(500).json({ message: 'Failed to create order' });
  } finally {
    client.release();
  }
});



// CSV upload endpoint
router.post('/upload-csv', upload.single('file'), async (req: Request, res: Response) => {
  logger.info('CSV upload started', { fileName: req.file?.originalname, userId: (req as any).session.userId });
  
  const client = await pool.connect();
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }

    // Get merchant ID from current user session
    const userResult = await client.query(
      'SELECT merchant_id FROM oms.users WHERE user_id = $1',
      [(req as any).session.userId]
    );
    
    if (userResult.rows.length === 0) {
      logger.error('User not found for CSV upload', { userId: (req as any).session.userId });
      return res.status(401).json({ message: 'User not found' });
    }
    
    const merchantId = userResult.rows[0].merchant_id;
    logger.info('Processing CSV for merchant', { merchantId, userId: (req as any).session.userId });
    const orders: any[] = [];
    const errors: string[] = [];

    // Parse CSV
    const stream = Readable.from(req.file.buffer.toString());
    
    await new Promise((resolve, reject) => {
      stream
        .pipe(csv())
        .on('data', (row) => {
          try {
            // Expected CSV columns: customer_name, customer_phone, customer_email, customer_address, product_name, quantity, unit_price, order_source
            const order: { [key: string]: any } = {
              customerName: row.customer_name || row['Customer Name'],
              customerPhone: row.customer_phone || row['Customer Phone'],
              customerEmail: row.customer_email || row['Customer Email'],
              customerAddress: row.customer_address || row['Customer Address'],
              productName: row.product_name || row['Product Name'],
              quantity: parseInt(row.quantity || row['Quantity'], 10),
              unitPrice: parseFloat(row.unit_price || row['Unit Price']),
              orderSource: row.order_source || row['Order Source'] || 'CSV'
            };

            // Calculate the correct total amount as quantity * unitPrice
            order.totalAmount = order.quantity * order.unitPrice;
            orders.push(order);
          } catch (error) {
            errors.push(`Error parsing row: ${JSON.stringify(row)} - ${error}`);
          }
        })
        .on('end', resolve)
        .on('error', reject);
    });

    if (orders.length === 0) {
      return res.status(400).json({ message: 'No valid orders found in CSV', errors });
    }

    await client.query('BEGIN');
    
    const createdOrders = [];
    
    for (const orderData of orders) {
      try {
        logger.info('Processing order data', { customerName: orderData.customerName, productName: orderData.productName });
        
        // Create or find customer
        let customerId;
        const customerResult = await client.query(
          'SELECT customer_id FROM oms.customers WHERE phone = $1 AND merchant_id = $2',
          [orderData.customerPhone, merchantId]
        );
        
        if (customerResult.rows.length > 0) {
          customerId = customerResult.rows[0].customer_id;
          logger.info('Found existing customer', { customerId });
        } else {
          const newCustomer = await client.query(
            'INSERT INTO oms.customers (merchant_id, name, phone, email, address) VALUES ($1, $2, $3, $4, $5) RETURNING customer_id',
            [merchantId, orderData.customerName, orderData.customerPhone, orderData.customerEmail, orderData.customerAddress]
          );
          customerId = newCustomer.rows[0].customer_id;
          logger.info('Created new customer', { customerId });
        }
        
        // Create order
        const orderResult = await client.query(
          'INSERT INTO oms.orders (merchant_id, customer_id, order_source, total_amount, status) VALUES ($1, $2, $3, $4, $5) RETURNING *',
          [merchantId, customerId, orderData.orderSource, orderData.totalAmount, 'pending']
        );
        
        const order = orderResult.rows[0];
        logger.info('Created order', { orderId: order.order_id });
        
        // Check if product exists in inventory
        const inventoryResult = await client.query(
          'SELECT p.product_id, i.quantity_available, i.cost_price FROM oms.products p JOIN oms.inventory i ON p.product_id = i.product_id WHERE p.product_name = $1 AND p.merchant_id = $2',
          [orderData.productName, merchantId]
        );
        
        if (inventoryResult.rows.length === 0) {
          errors.push(`Product "${orderData.productName}" not found in inventory. Please add it to inventory first.`);
          continue;
        }
        
        const productId = inventoryResult.rows[0].product_id;
        const availableStock = inventoryResult.rows[0].quantity_available;
        const costPrice = inventoryResult.rows[0].cost_price || 0;
        
        if (availableStock < orderData.quantity) {
          errors.push(`Insufficient stock for "${orderData.productName}". Available: ${availableStock}, Required: ${orderData.quantity}`);
          continue;
        }
        
        logger.info('Product found in inventory', { productId, availableStock, costPrice });
        
        // Create order item with user-specified unitPrice (selling price), not inventory cost_price
        const calculatedTotalPrice = orderData.quantity * orderData.unitPrice;
        await client.query(
          'INSERT INTO oms.order_items (order_id, product_id, sku, quantity, price_per_unit, total_price) VALUES ($1, $2, (SELECT sku FROM oms.products WHERE product_id = $3), $4, $5, $6)',
          [order.order_id, productId, productId, orderData.quantity, orderData.unitPrice, calculatedTotalPrice]
        );
        
        // Update inventory - deduct ordered quantity
        await client.query(
          'UPDATE oms.inventory SET quantity_available = quantity_available - $1 WHERE product_id = $2 AND merchant_id = $3',
          [orderData.quantity, productId, merchantId]
        );
        
        // Log initial order status to history table
        await client.query(
          'INSERT INTO oms.order_status_history (order_id, old_status, new_status, changed_by) VALUES ($1, $2, $3, $4)',
          [order.order_id, null, 'pending', (req as any).session.userId]
        );
        
        logger.info('Created order item', { orderId: order.order_id, productId });
createdOrders.push(order as never);
      } catch (error: any) {
        errors.push(`Error creating order for ${orderData.customerName}: ${String(error)}`);
      }
    }
    
    await client.query('COMMIT');
    
    logger.info('CSV orders processed', { 
      totalRows: orders.length, 
      created: createdOrders.length, 
      errors: errors.length 
    });
    
    // Invalidate user cache after CSV upload to ensure fresh data
    invalidateUserCache((req as any).session.userId);
    
    res.json({
      message: `Successfully processed ${createdOrders.length} orders`,
      created: createdOrders.length,
      errors: errors.length,
      errorDetails: errors
    });
    
  } catch (error) {
    await client.query('ROLLBACK');
    logger.error('Error processing CSV upload', error instanceof Error ? error.message : String(error));
    res.status(500).json({ message: 'Failed to process CSV upload', error: error instanceof Error ? error.message : String(error) });
  } finally {
    client.release();
  }
});

// Create sample data for testing
router.post('/create-sample', async (req: Request, res: Response) => {
  const client = await pool.connect();
  try {
    const userResult = await client.query(
      'SELECT merchant_id FROM oms.users WHERE user_id = $1',
      [(req as any).session.userId]
    );
    
    if (userResult.rows.length === 0) {
      return res.status(401).json({ message: 'User not found' });
    }
    
    const merchantId = userResult.rows[0].merchant_id;
    
    await client.query('BEGIN');
    
    // Create sample customer
    const customerResult = await client.query(
      'INSERT INTO oms.customers (merchant_id, name, phone, email, address) VALUES ($1, $2, $3, $4, $5) RETURNING customer_id',
      [merchantId, 'Sample Customer', '+1234567890', 'customer@example.com', '123 Sample Street']
    );
    
    const customerId = customerResult.rows[0].customer_id;
    
    // Create sample product (database will auto-generate SKU)
    const productResult = await client.query(
      'INSERT INTO oms.products (merchant_id, product_name, category) VALUES ($1, $2, $3) RETURNING product_id, sku',
      [merchantId, 'Sample Product', 'Electronics']
    );
    
    const productId = productResult.rows[0].product_id;
    const sampleSku = productResult.rows[0].sku; // Fetch auto-generated SKU from database
    
    // Create sample inventory
    await client.query(
      'INSERT INTO oms.inventory (merchant_id, product_id, quantity_available, reorder_level) VALUES ($1, $2, $3, $4)',
      [merchantId, productId, 100, 10]
    );
    
    // Create sample order
    const orderResult = await client.query(
      'INSERT INTO oms.orders (merchant_id, customer_id, order_source, total_amount, status) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [merchantId, customerId, 'Manual', 99.99, 'pending']
    );
    
    const orderId = orderResult.rows[0].order_id;
    
    // Create order item
    const sampleTotalPrice = 1 * 99.99; // quantity * unitPrice
    await client.query(
      'INSERT INTO oms.order_items (order_id, product_id, sku, quantity, price_per_unit, total_price) VALUES ($1, $2, $3, $4, $5, $6)',
      [orderId, productId, sampleSku, 1, 99.99, sampleTotalPrice]
    );
    
    await client.query('COMMIT');
    
    res.json({ message: 'Sample data created successfully', orderId, productId, customerId });
  } catch (error) {
    await client.query('ROLLBACK');
    logger.error('Error creating sample data', error instanceof Error ? error.message : String(error));
    res.status(500).json({ message: 'Failed to create sample data' });
  } finally {
    client.release();
  }
});

// Debug endpoint - only available in development
if (process.env.NODE_ENV === 'development') {
  router.get('/debug', async (req: Request, res: Response) => {
    const client = await pool.connect();
    try {
      const userResult = await client.query(
        'SELECT merchant_id, role, username FROM oms.users WHERE user_id = $1',
        [(req as any).session.userId]
      );
      
      if (userResult.rows.length === 0) {
        return res.status(401).json({ message: MESSAGES.USER_NOT_FOUND });
      }
      
      const { merchant_id: merchantId, role, username } = userResult.rows[0];
      
      // Enhanced debug information
      const [ordersCount, assignedCount, usersCount, productsCount, specificAssignedOrders] = await Promise.all([
        client.query('SELECT COUNT(*) as total FROM oms.orders WHERE merchant_id = $1', [merchantId]),
        client.query('SELECT COUNT(*) as assigned FROM oms.orders WHERE merchant_id = $1 AND user_id = $2', [merchantId, (req as any).session.userId]),
        client.query('SELECT user_id, username, role FROM oms.users WHERE merchant_id = $1', [merchantId]),
        client.query('SELECT COUNT(*) as total FROM oms.products WHERE merchant_id = $1', [merchantId]),
        client.query('SELECT o.order_id, o.order_source, o.total_amount, o.status, o.created_at, c.name as customer_name FROM oms.orders o LEFT JOIN oms.customers c ON o.customer_id = c.customer_id WHERE o.merchant_id = $1 AND o.user_id = $2', [merchantId, (req as any).session.userId])
      ]);
      
      res.json({
        user: { role, merchantId, userId: (req as any).session.userId, username },
        data: {
          totalOrders: ordersCount.rows[0].total,
          assignedOrders: assignedCount.rows[0].assigned,
          totalProducts: productsCount.rows[0].total
        },
        assignedOrderDetails: specificAssignedOrders.rows,
        allUsers: usersCount.rows,
        sessionInfo: {
          sessionId: req.sessionID,
          hasSession: !!(req as any).session,
          sessionUserId: (req as any).session?.userId,
          sessionUserIdType: typeof (req as any).session?.userId
        }
      });
    } catch (error) {
      logger.error('Debug endpoint error', error instanceof Error ? error.message : String(error));
      res.status(500).json({ message: 'Debug failed', error: error instanceof Error ? error.message : String(error) });
    } finally {
      client.release();
    }
  });
}

// Update order item prices
router.patch('/:id/price', async (req: Request, res: Response) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const { pricePerUnit } = req.body;

    if (pricePerUnit === undefined || pricePerUnit < 0) {
      return res.status(400).json({ message: 'Valid price_per_unit is required and must be non-negative' });
    }

    // Get user info from session
    const userResult = await client.query(
      'SELECT merchant_id, role FROM oms.users WHERE user_id = $1',
      [(req as any).session.userId]
    );

    if (userResult.rows.length === 0) {
      return res.status(401).json({ message: 'User not found' });
    }

    const { merchant_id: merchantId, role } = userResult.rows[0];

    // Only admins can update prices
    if (role !== 'admin') {
      return res.status(403).json({ message: 'Only admins can update order prices' });
    }

    await client.query('BEGIN');

    // Check if order exists and belongs to merchant
    const orderResult = await client.query(
      'SELECT order_id, total_amount FROM oms.orders WHERE order_id = $1 AND merchant_id = $2',
      [id, merchantId]
    );

    if (orderResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Order not found' });
    }

    const originalOrderAmount = orderResult.rows[0].total_amount;

    logger.info('Updating order item prices', {
      orderId: id,
      newPricePerUnit: pricePerUnit,
      originalOrderAmount: originalOrderAmount
    });

    // Update all order items with new price_per_unit and recalculate totals
    await client.query(
      'UPDATE oms.order_items SET price_per_unit = $1, total_price = (quantity::numeric * $1::numeric) WHERE order_id = $2',
      [pricePerUnit, id]
    );

    // Recalculate order total_amount based on updated order items
    const totalResult = await client.query(
      'SELECT COALESCE(SUM(total_price), 0) as new_total FROM oms.order_items WHERE order_id = $1',
      [id]
    );

    const newTotalAmount = totalResult.rows[0].new_total;

    // Update the order total_amount
    await client.query(
      'UPDATE oms.orders SET total_amount = $1, updated_at = CURRENT_TIMESTAMP WHERE order_id = $2 AND merchant_id = $3',
      [newTotalAmount, id, merchantId]
    );

    await client.query('COMMIT');

    logger.info('Order prices updated successfully', {
      orderId: id,
      newPricePerUnit: pricePerUnit,
      originalOrderAmount: originalOrderAmount,
      newTotalAmount: newTotalAmount,
      note: 'total_price and total_amount recalculated based on new unit price'
    });

    // Invalidate cache after price update
    invalidateUserCache((req as any).session.userId);

    res.json({
      message: 'Order prices updated successfully',
      orderId: id,
      newPricePerUnit: pricePerUnit,
      originalTotalAmount: originalOrderAmount,
      newTotalAmount: newTotalAmount,
      note: 'total_price and total_amount recalculated based on new unit price'
    });
  } catch (error) {
    await client.query('ROLLBACK');
    logger.error('Error updating order prices', error instanceof Error ? error.message : String(error));
    res.status(500).json({ message: 'Failed to update order prices' });
  } finally {
    client.release();
  }
});

// Update payment status
router.patch('/:id/payment', async (req: Request, res: Response) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const orderId = parseInt(id, 10); // Ensure it's a number
    console.log('🔍 Payment update request for order ID:', orderId, 'type:', typeof orderId);

    const { status, paymentMethod, amount, pricePerUnit } = req.body;

    // Get user info from session
    const userResult = await client.query(
      'SELECT merchant_id, role FROM oms.users WHERE user_id = $1',
      [(req as any).session.userId]
    );

    if (userResult.rows.length === 0) {
      return res.status(401).json({ message: 'User not found' });
    }

    const { merchant_id: merchantId } = userResult.rows[0];

    // Validate payment status
    const validPaymentStatuses = ['pending', 'paid', 'failed', 'refunded'];
    if (!validPaymentStatuses.includes(status)) {
      return res.status(400).json({ message: `Invalid payment status. Must be one of: ${validPaymentStatuses.join(', ')}` });
    }

    // Validate payment method if provided
    if (paymentMethod && !Object.values(PAYMENT_METHODS).includes(paymentMethod)) {
      return res.status(400).json({ message: `Invalid payment method. Must be one of: ${Object.values(PAYMENT_METHODS).join(', ')}` });
    }

    await client.query('BEGIN');

    // Check if order exists and belongs to merchant
    const orderResult = await client.query(
      'SELECT order_id, total_amount FROM oms.orders WHERE order_id = $1 AND merchant_id = $2',
      [orderId, merchantId]
    );

    if (orderResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Order not found' });
    }

    const orderAmount = orderResult.rows[0].total_amount;
    const paymentAmount = amount || orderAmount;
    let newTotalAmount = orderAmount; // Default to original amount

    logger.info('Payment update - price_per_unit validation', {
      orderId: orderId,
      originalOrderAmount: orderAmount,
      requestedPaymentAmount: amount,
      finalPaymentAmount: paymentAmount,
      pricePerUnitRequested: pricePerUnit,
      amountsMatch: orderAmount === paymentAmount,
      note: 'price_per_unit changes will be applied to order items when marking as paid'
    });

    // Update price_per_unit for order items if provided and status is paid
    if (pricePerUnit !== undefined && status === 'paid') {
      logger.info('Updating price_per_unit for order items during payment', {
        orderId: orderId,
        newPricePerUnit: pricePerUnit
      });

      // Update all order items with new price_per_unit and recalculate total_price
      await client.query(
        'UPDATE oms.order_items SET price_per_unit = $1, total_price = (quantity::numeric * $1::numeric) WHERE order_id = $2',
        [pricePerUnit, orderId]
      );

      // Recalculate order total_amount based on updated order items
      const totalResult = await client.query(
        'SELECT COALESCE(SUM(total_price), 0) as new_total FROM oms.order_items WHERE order_id = $1',
        [orderId]
      );

      newTotalAmount = totalResult.rows[0].new_total;

      // Update the order total_amount
      await client.query(
        'UPDATE oms.orders SET total_amount = $1, updated_at = CURRENT_TIMESTAMP WHERE order_id = $2 AND merchant_id = $3',
        [newTotalAmount, orderId, merchantId]
      );

      logger.info('Order items price_per_unit and totals updated during payment', {
        orderId: orderId,
        newPricePerUnit: pricePerUnit,
        newTotalAmount: newTotalAmount,
        note: 'total_price and total_amount recalculated based on new unit price'
      });
    }

    // Check if payment record exists
    const existingPayment = await client.query(
      'SELECT payment_id FROM oms.order_payments WHERE order_id = $1',
      [orderId]
    );

    if (existingPayment.rows.length > 0) {
      // Update existing payment
      await client.query(
        'UPDATE oms.order_payments SET status = $1, payment_method = $2, amount = $3, payment_date = CURRENT_TIMESTAMP WHERE order_id = $4',
        [status, paymentMethod || 'cash', paymentAmount, orderId]
      );
    } else {
      // Create new payment record
      await client.query(
        'INSERT INTO oms.order_payments (order_id, status, payment_method, amount, payment_date) VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)',
        [orderId, status, paymentMethod || 'cash', paymentAmount]
      );
    }

    // Update orders table payment_status, payment_method, and total_amount when paid
    if (status === 'paid') {
      // Keep the original total_amount, only update payment status and method
      await client.query(
        'UPDATE oms.orders SET payment_status = $1, payment_method = $2, updated_at = CURRENT_TIMESTAMP WHERE order_id = $3 AND merchant_id = $4',
        [status, paymentMethod || 'cash', orderId, merchantId]
      );

      logger.info('Payment marked as paid - totals updated based on new unit price', {
        orderId: orderId,
        originalOrderAmount: orderAmount,
        paymentAmount: paymentAmount,
        newTotalAmount: newTotalAmount,
        totalAmountUpdated: true,
        pricePerUnitChanged: pricePerUnit !== undefined,
        newPricePerUnit: pricePerUnit
      });
    } else {
      // For non-paid statuses, only update payment_status and payment_method
      await client.query(
        'UPDATE oms.orders SET payment_status = $1, payment_method = $2, updated_at = CURRENT_TIMESTAMP WHERE order_id = $3 AND merchant_id = $4',
        [status, paymentMethod || 'cash', orderId, merchantId]
      );
    }

    await client.query('COMMIT');

    logger.info('Payment status updated', {
      orderId: orderId,
      status,
      paymentMethod,
      amount: paymentAmount,
      totalAmountUpdated: newTotalAmount !== orderAmount,
      originalTotalAmount: orderAmount,
      finalTotalAmount: newTotalAmount,
      pricePerUnitChanged: pricePerUnit !== undefined,
      newPricePerUnit: pricePerUnit
    });
    
    // Invalidate cache after payment status update
    invalidateUserCache((req as any).session.userId);

    res.json({
      message: 'Payment status updated successfully',
      orderId: orderId,
      newTotalAmount: newTotalAmount,
      originalTotalAmount: orderAmount,
      pricePerUnitChanged: pricePerUnit !== undefined,
      newPricePerUnit: pricePerUnit
    });
  } catch (error) {
    await client.query('ROLLBACK');
    logger.error('Error updating payment status', error instanceof Error ? error.message : String(error));
    res.status(500).json({ message: 'Failed to update payment status' });
  } finally {
    client.release();
  }
});

// Assign order to user
router.post('/assign', async (req: Request, res: Response) => {
  const client = await pool.connect();
  try {
    const { orderId, userId, deliveryNotes } = req.body;
    
    // Get admin info from session
    const userResult = await client.query(
      'SELECT merchant_id, role FROM oms.users WHERE user_id = $1',
      [(req as any).session.userId]
    );
    
    if (userResult.rows.length === 0) {
      return res.status(401).json({ message: 'User not found' });
    }
    
    const { merchant_id: merchantId, role } = userResult.rows[0];
    
    if (role !== 'admin') {
      return res.status(403).json({ message: 'Only admins can assign orders' });
    }
    
    await client.query('BEGIN');
    
    // Get current order status
    const currentOrder = await client.query(
      'SELECT status FROM oms.orders WHERE order_id = $1 AND merchant_id = $2',
      [orderId, merchantId]
    );
    
    if (currentOrder.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Order not found' });
    }
    
    const oldStatus = currentOrder.rows[0].status;
    
    // Update order with assigned user
    await client.query(
      'UPDATE oms.orders SET user_id = $1, status = $2, updated_at = CURRENT_TIMESTAMP WHERE order_id = $3 AND merchant_id = $4',
      [userId, 'confirmed', orderId, merchantId]
    );
    
    // Log status change from pending to confirmed
    await client.query(
      'INSERT INTO oms.order_status_history (order_id, old_status, new_status, changed_by) VALUES ($1, $2, $3, $4)',
      [orderId, oldStatus, 'confirmed', (req as any).session.userId]
    );
    
    await client.query('COMMIT');
    
    logger.info('Order assigned to user', { orderId, userId, assignedBy: (req as any).session.userId });
    
    // Invalidate cache after order assignment
    invalidateUserCache((req as any).session.userId);
    
    res.json({ message: 'Order assigned successfully' });
  } catch (error) {
    await client.query('ROLLBACK');
    logger.error('Error assigning order', error instanceof Error ? error.message : String(error));
    res.status(500).json({ message: 'Failed to assign order' });
  } finally {
    client.release();
  }
});

// Admin order status update
router.patch('/:id/status', async (req: Request, res: Response) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const { status } = req.body;
    
    // Get user info from session
    const userResult = await client.query(
      'SELECT merchant_id, role FROM oms.users WHERE user_id = $1',
      [(req as any).session.userId]
    );
    
    if (userResult.rows.length === 0) {
      return res.status(401).json({ message: 'User not found' });
    }
    
    const { merchant_id: merchantId, role } = userResult.rows[0];
    
    // Validate status value using constants
    const validStatuses = Object.values(ORDER_STATUS);
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ message: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
    }
    
    await client.query('BEGIN');
    
    // Get current status
    const currentOrder = await client.query(
      'SELECT status FROM oms.orders WHERE order_id = $1 AND merchant_id = $2',
      [id, merchantId]
    );
    
    if (currentOrder.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Order not found' });
    }
    
    const oldStatus = currentOrder.rows[0].status;
    
    // Update order status
    await client.query(
      'UPDATE oms.orders SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE order_id = $2 AND merchant_id = $3',
      [status, id, merchantId]
    );
    
    // Log status change
    await client.query(
      'INSERT INTO oms.order_status_history (order_id, old_status, new_status, changed_by) VALUES ($1, $2, $3, $4)',
      [id, oldStatus, status, (req as any).session.userId]
    );
    
    await client.query('COMMIT');
    
    // Invalidate cache after status update
    invalidateUserCache((req as any).session.userId);
    
    logger.info('Order status updated by admin', { orderId: id, status, userId: (req as any).session.userId });
    res.json({ message: 'Order status updated successfully' });
  } catch (error) {
    await client.query('ROLLBACK');
    logger.error('Error updating order status', error instanceof Error ? error.message : String(error));
    res.status(500).json({ message: 'Failed to update order status' });
  } finally {
    client.release();
  }
});

export default router;
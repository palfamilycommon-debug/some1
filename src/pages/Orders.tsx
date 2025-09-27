import { useState, useEffect } from "react";
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import FileUpload from '../components/FileUpload';
import DownloadDropdown from '../components/DownloadDropdown';
import { logActivity } from '../utils/activityLogger';
import { formatCurrency } from '../utils/currency';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface Order {
  id: string;
  orderId: string;
  customerId: string;
  customerName: string;
  channel: string;
  type: string;
  customer: string;
  status: string;
  amount: number;
  date: string;
  paymentStatus?: string;
  user_id?: number;
  order_items?: Array<{
    product_id: number;
    product_name: string;
    quantity: number;
    price_per_unit: number;
    total_price: number;
    sku: string;
  }>;
}

export default function Orders() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalOrders, setTotalOrders] = useState(0);
  const [filterType, setFilterType] = useState<'all' | 'pending' | 'assigned' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled'>('all');
  const [sortKey, setSortKey] = useState<keyof Order>('orderId');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [employees, setEmployees] = useState([]);
  const [assignmentData, setAssignmentData] = useState({
    userId: '',
    deliveryNotes: ''
  });
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [selectedPaymentOrder, setSelectedPaymentOrder] = useState<Order | null>(null);
  const [paymentData, setPaymentData] = useState({
    pricePerUnit: 0,
    paymentMethod: 'cash'
  });
  const [isUpdatingPayment, setIsUpdatingPayment] = useState(false);
  const [updatingOrderId, setUpdatingOrderId] = useState<number | null>(null);
  const [showAddOrderModal, setShowAddOrderModal] = useState(false);
  const [newOrder, setNewOrder] = useState({
    customerName: '',
    customerPhone: '',
    customerEmail: '',
    customerAddress: '',
    productName: '',
    quantity: 1,
    unitPrice: 0,
    orderSource: 'Manual'
  });
  const [formErrors, setFormErrors] = useState({
    customerName: '',
    customerPhone: '',
    customerEmail: '',
    productName: ''
  });

  const { user } = useAuth();
  useTheme();
  const userRole = user?.role || 'admin';

  // Phone number validation for Indian phone numbers
  const validatePhoneNumber = (phone: string): boolean => {
    // Remove all non-digit characters
    const digitsOnly = phone.replace(/\D/g, '');

    // Indian phone number patterns:
    // 10 digits: 9876543210
    // 11 digits with country code: 919876543210
    // 12 digits with +91: +919876543210
    // 13 digits with country code: 919876543210 (with extra digit)
    const phoneRegex = /^(?:\+?91)?[6-9]\d{9}$/;

    return phoneRegex.test(digitsOnly) && digitsOnly.length >= 10 && digitsOnly.length <= 13;
  };

  const validateEmail = (email: string): boolean => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  };

  const validateForm = (): boolean => {
    const errors = {
      customerName: '',
      customerPhone: '',
      customerEmail: '',
      productName: ''
    };

    let isValid = true;

    // Validate customer name
    if (!newOrder.customerName.trim()) {
      errors.customerName = 'Customer name is required';
      isValid = false;
    }

    // Validate phone number
    if (!newOrder.customerPhone.trim()) {
      errors.customerPhone = 'Phone number is required';
      isValid = false;
    } else if (!validatePhoneNumber(newOrder.customerPhone)) {
      errors.customerPhone = 'Please enter a valid Indian phone number (10-13 digits)';
      isValid = false;
    }

    // Validate email if provided
    if (newOrder.customerEmail.trim() && !validateEmail(newOrder.customerEmail)) {
      errors.customerEmail = 'Please enter a valid email address';
      isValid = false;
    }

    // Validate product name
    if (!newOrder.productName.trim()) {
      errors.productName = 'Product name is required';
      isValid = false;
    }

    setFormErrors(errors);
    return isValid;
  };

  const handlePhoneChange = (value: string) => {
    setNewOrder({...newOrder, customerPhone: value});

    // Real-time validation
    if (value.trim() && !validatePhoneNumber(value)) {
      setFormErrors({...formErrors, customerPhone: 'Please enter a valid Indian phone number (10-13 digits)'});
    } else {
      setFormErrors({...formErrors, customerPhone: ''});
    }
  };

  const handleEmailChange = (value: string) => {
    setNewOrder({...newOrder, customerEmail: value});

    // Real-time validation
    if (value.trim() && !validateEmail(value)) {
      setFormErrors({...formErrors, customerEmail: 'Please enter a valid email address'});
    } else {
      setFormErrors({...formErrors, customerEmail: ''});
    }
  };

  useEffect(() => {
    loadEmployees();
    loadOrders();
    loadTotalOrders();
  }, [userRole]);

  const loadTotalOrders = async () => {
    try {
      const response = await fetch('/api/orders?limit=1&page=1', {
        credentials: 'include'
      });

      if (response.ok) {
        const data = await response.json();
        if (data.pagination && data.pagination.total) {
          setTotalOrders(data.pagination.total);
        }
      }
    } catch (error) {
      console.error('Failed to load total orders count');
    }
  };

  const loadOrders = async () => {
    try {
      const response = await fetch('/api/orders?limit=1000&page=1', {
        credentials: 'include'
      });

      if (response.ok) {
        const data = await response.json();

        if (data.orders && Array.isArray(data.orders)) {
          const formattedOrders = data.orders.map((order: any) => ({
            id: order.order_id.toString(),
            orderId: `ORD${order.order_id}`,
            customerId: `CUS${order.customer_id}`,
            customerName: order.customer_name || 'Unknown',
            amount: parseFloat(order.display_amount) || 0,
            status: order.status || 'pending',
            date: new Date(order.order_date || order.created_at).toISOString().split('T')[0],
            channel: order.order_source || 'Unknown',
            type: 'Standard',
            customer: order.customer_name || 'Unknown',
            paymentStatus: order.payment_status || 'pending',
            user_id: order.user_id,
            order_items: order.order_items || []
          }));
          setOrders(formattedOrders);

          // Update total count from pagination data
          if (data.pagination && data.pagination.total) {
            setTotalOrders(data.pagination.total);
          }
        } else {
          setOrders([]);
        }
      } else {
        await response.text();
      }
    } catch (error) {
      setOrders([]);
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = async (file: File) => {
    console.log('File uploaded:', file.name);

    const formData = new FormData();
    formData.append('file', file);

    try {
      const response = await fetch('/api/orders/upload-csv', {
        method: 'POST',
        credentials: 'include',
        body: formData
      });

      const result = await response.json();

      if (response.ok) {
        // Reload orders since CSV upload affects multiple orders
        await loadOrders();
        await loadTotalOrders();
        alert(`${result.message}\n\nCreated: ${result.created} orders\nErrors: ${result.errors}`);
      } else {
        alert(`Upload failed: ${result.message}`);
      }
    } catch (error) {
      alert('Upload failed: Network error');
    }

    logActivity("File uploaded", { fileName: file.name, fileSize: file.size });
  };

  const handleDownloadCSV = () => {
    const csvHeaders = ['Order ID', 'Customer ID', 'Customer Name', 'Channel', 'Status', 'Payment Status', 'Unit Price', 'Amount', 'Date'];
    const csvData = filteredOrders.map(order => [
      order.orderId,
      order.customerId,
      order.customerName,
      order.channel,
      order.status,
      order.paymentStatus || 'pending',
      order.order_items && order.order_items.length > 0
        ? order.order_items.map(item => `${formatCurrency(item.price_per_unit)} (${item.quantity}x)`).join('; ')
        : 'N/A',
      order.amount,
      order.date
    ]);

    const csvContent = [csvHeaders, ...csvData]
      .map(row => row.map(field => `"${field}"`).join(','))
      .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `orders_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    logActivity("Orders CSV downloaded", { recordCount: filteredOrders.length });
  };

  const handleDownloadExcel = () => {
    const headers = ['Order ID', 'Customer ID', 'Customer Name', 'Channel', 'Status', 'Payment Status', 'Unit Price', 'Amount', 'Date'];
    const data = filteredOrders.map(order => [
      order.orderId,
      order.customerId,
      order.customerName,
      order.channel,
      order.status,
      order.paymentStatus || 'pending',
      order.order_items && order.order_items.length > 0
        ? order.order_items.map(item => `${formatCurrency(item.price_per_unit)} (${item.quantity}x)`).join('; ')
        : 'N/A',
      order.amount,
      order.date
    ]);

    const ws = XLSX.utils.aoa_to_sheet([headers, ...data]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Orders');
    XLSX.writeFile(wb, `orders_${new Date().toISOString().split('T')[0]}.xlsx`);

    logActivity("Orders Excel downloaded", { recordCount: filteredOrders.length });
  };

  const handleDownloadPDF = () => {
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text('Orders Report', 14, 15);
    doc.setFontSize(10);
    doc.text(`Generated on: ${new Date().toLocaleDateString()}`, 14, 25);

    const headers = [['Order ID', 'Customer ID', 'Customer Name', 'Channel', 'Status', 'Payment Status', 'Unit Price', 'Amount', 'Date']];
    const data = filteredOrders.map(order => [
      order.orderId,
      order.customerId,
      order.customerName,
      order.channel,
      order.status,
      order.paymentStatus || 'pending',
      order.order_items && order.order_items.length > 0
        ? order.order_items.map(item => `${formatCurrency(item.price_per_unit)} (${item.quantity}x)`).join('; ')
        : 'N/A',
      formatCurrency(order.amount),
      order.date
    ]);

    autoTable(doc, {
      head: headers,
      body: data,
      startY: 35,
      styles: { fontSize: 8 },
      headStyles: { fillColor: [66, 139, 202] }
    });

    doc.save(`orders_${new Date().toISOString().split('T')[0]}.pdf`);

    logActivity("Orders PDF downloaded", { recordCount: filteredOrders.length });
  };

  const filteredOrders = orders.filter(order => {
    const matchesSearch = order.customerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          order.orderId.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          order.customerId.toLowerCase().includes(searchTerm.toLowerCase());
    
    const matchesFilter = filterType === 'all' || order.status === filterType;

    return matchesSearch && matchesFilter;
  });

  const sortedOrders = [...filteredOrders].sort((a, b) => {
    const aValue = a[sortKey];
    const bValue = b[sortKey];

    // Special handling for orderId to sort numerically
    if (sortKey === 'orderId') {
      const aStr = typeof aValue === 'string' ? aValue : String(aValue ?? '');
      const bStr = typeof bValue === 'string' ? bValue : String(bValue ?? '');
      const aNum = parseInt(aStr.replace('ORD', '')) || 0;
      const bNum = parseInt(bStr.replace('ORD', '')) || 0;
      return sortOrder === 'asc' ? aNum - bNum : bNum - aNum;
    }
    
    if (typeof aValue === 'string' && typeof bValue === 'string') {
      return sortOrder === 'asc' ? aValue.localeCompare(bValue) : bValue.localeCompare(aValue);
    } else if (typeof aValue === 'number' && typeof bValue === 'number') {
      return sortOrder === 'asc' ? aValue - bValue : bValue - aValue;
    }
    return 0;
  });



  const loadEmployees = async () => {
    // Only load employees if user is admin
    if (userRole !== 'admin') {
      return;
    }
    
    try {
      const response = await fetch('/api/users', {
        credentials: 'include'
      });
      if (response.ok) {
        const data = await response.json();
        setEmployees(data.users.filter((user: any) => user.role !== 'admin'));
      }
    } catch (error) {
      console.error('Failed to load employees');
    }
  };

  const handleAssignOrder = (order: Order) => {
    setSelectedOrder(order);
    setShowAssignModal(true);
  };

  const submitAssignment = async () => {
    if (!selectedOrder || !assignmentData.userId) return;

    try {
      const response = await fetch('/api/orders/assign', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        credentials: 'include',
        body: JSON.stringify({
          orderId: selectedOrder.id,
          userId: assignmentData.userId,
          deliveryNotes: assignmentData.deliveryNotes
        })
      });

      if (response.ok) {
        // Update local state directly instead of reloading all orders
        setOrders(prevOrders =>
          prevOrders.map(order =>
            order.id === selectedOrder.id
              ? { ...order, user_id: parseInt(assignmentData.userId), status: 'assigned' }
              : order
          )
        );
        alert('Order assigned successfully!');
        setShowAssignModal(false);
        setAssignmentData({ userId: '', deliveryNotes: '' });
        setSelectedOrder(null);
      } else {
        alert('Failed to assign order');
      }
    } catch (error) {
      alert('Failed to assign order');
    }
  };

  const handleStatusUpdate = async (orderId: string, newStatus: string) => {
    try {
      const endpoint = userRole === 'admin' 
        ? `/api/orders/${orderId}/status` 
        : `/api/employee/orders/${orderId}/status`;
      
      const method = userRole === 'admin' ? 'PATCH' : 'PUT';
      
      const response = await fetch(endpoint, {
        method: method,
        headers: {
          'Content-Type': 'application/json'
        },
        credentials: 'include',
        body: JSON.stringify({ status: newStatus })
      });
      
      if (response.ok) {
        // Update local state
        setOrders(prevOrders => 
          prevOrders.map(order => 
            order.id === orderId ? { ...order, status: newStatus } : order
          )
        );
      } else {
        alert('Failed to update order status');
      }
    } catch (error) {
      alert('Failed to update order status');
    }
  };

  const handlePaymentUpdate = async (orderId: number, paymentStatus: string, paymentMethod: string = 'cash', amount?: number, pricePerUnit?: number) => {
    console.log('🔄 Starting payment update for order:', orderId, { paymentStatus, paymentMethod, pricePerUnit });

    setUpdatingOrderId(orderId);

    try {
      const response = await fetch(`/api/orders/${orderId}/payment`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json'
        },
        credentials: 'include',
        body: JSON.stringify({
          status: paymentStatus,
          paymentMethod: paymentMethod,
          amount: amount, // Keep for payment record
          pricePerUnit: pricePerUnit // New parameter for updating price_per_unit
        })
      });

      console.log('📡 API Response status:', response.status);

      if (response.ok) {
        const responseData = await response.json();
        console.log('✅ API Response data:', responseData);

        // Update local state with both payment status and price_per_unit if provided
        setOrders(prevOrders => {
          console.log('🔄 Updating orders state, current orders count:', prevOrders.length);

          const updatedOrders = prevOrders.map(order => {
            if (order.id === orderId.toString()) {
              console.log('🎯 Found matching order:', order.id, 'current amount:', order.amount);

              const updatedOrder = {
                ...order,
                paymentStatus: paymentStatus,
                ...(pricePerUnit !== undefined && {
                  order_items: order.order_items?.map(item => ({
                    ...item,
                    price_per_unit: pricePerUnit
                  }))
                }),
                ...(responseData.newTotalAmount !== undefined && {
                  amount: responseData.newTotalAmount
                })
              };

              console.log('✨ Updated order amount:', order.amount, '→', updatedOrder.amount);
              return updatedOrder;
            }
            return order;
          });

          console.log('✅ State update complete, new orders count:', updatedOrders.length);
          return updatedOrders;
        });

        console.log('🎉 Payment update completed successfully');
      } else {
        const errorData = await response.json();
        console.error('❌ API Error:', errorData);
        alert(`Failed to update payment: ${errorData.message}`);
      }
    } catch (error) {
      console.error('💥 Network error:', error);
      alert('Failed to update payment status');
    } finally {
      setUpdatingOrderId(null);
    }
  };
  
  const handlePaymentClick = (order: Order, status: string) => {
    if (status === 'paid') {
      setSelectedPaymentOrder(order);
      // Get current price_per_unit from order items
      const currentPricePerUnit = order.order_items && order.order_items.length > 0
        ? order.order_items[0].price_per_unit
        : 0;
      setPaymentData({ pricePerUnit: currentPricePerUnit, paymentMethod: 'cash' });
      setShowPaymentModal(true);
    } else {
      handlePaymentUpdate(parseInt(order.id, 10), status);
    }
  };
  
  const submitPayment = async () => {
    if (!selectedPaymentOrder) {
      console.log('❌ No selected payment order');
      return;
    }

    console.log('🎯 Selected payment order:', selectedPaymentOrder.id, 'amount:', selectedPaymentOrder.amount);

    setIsUpdatingPayment(true);

    try {
      await handlePaymentUpdate(
        parseInt(selectedPaymentOrder.id, 10), // Convert to number
        'paid',
        paymentData.paymentMethod,
        undefined, // amount parameter (not used anymore)
        paymentData.pricePerUnit // pricePerUnit parameter
      );

      console.log('⏰ Waiting before closing modal...');

      // Small delay to let user see the updated values before closing modal
      setTimeout(() => {
        console.log('🔒 Closing payment modal');
        setShowPaymentModal(false);
        setSelectedPaymentOrder(null);
        setPaymentData({ pricePerUnit: 0, paymentMethod: 'cash' });
        setIsUpdatingPayment(false);
      }, 800); // 800ms delay to show updated values

    } catch (error) {
      console.error('💥 Payment update failed:', error);
      setIsUpdatingPayment(false);
      // Error handling is already done in handlePaymentUpdate
    }
  };

  const handleAddOrder = async () => {
    // Validate form before submission
    if (!validateForm()) {
      return;
    }

    try {
      const response = await fetch('/api/orders/add-manual', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        credentials: 'include',
        body: JSON.stringify(newOrder)
      });

      if (response.ok) {
        const addedOrder = await response.json();

        // Add the new order to local state instead of reloading all orders
        const formattedOrder = {
          id: addedOrder.order_id.toString(),
          orderId: `ORD${addedOrder.order_id}`,
          customerId: `CUS${addedOrder.customer_id}`,
          customerName: addedOrder.customer_name || 'Unknown',
          amount: parseFloat(addedOrder.display_amount) || 0,
          status: addedOrder.status || 'pending',
          date: new Date(addedOrder.order_date || addedOrder.created_at).toISOString().split('T')[0],
          channel: addedOrder.order_source || 'Unknown',
          type: 'Standard',
          customer: addedOrder.customer_name || 'Unknown',
          paymentStatus: addedOrder.payment_status || 'pending',
          user_id: addedOrder.user_id,
          order_items: addedOrder.order_items || [
            // Fallback: construct from available data if backend doesn't provide order_items
            {
              product_id: 0,
              product_name: newOrder.productName,
              quantity: newOrder.quantity,
              price_per_unit: newOrder.unitPrice,
              total_price: newOrder.quantity * newOrder.unitPrice,
              sku: 'SKU'
            }
          ]
        };

        setOrders(prevOrders => [formattedOrder, ...prevOrders]);

        // Close modal first, then show success message
        setShowAddOrderModal(false);
        setNewOrder({
          customerName: '',
          customerPhone: '',
          customerEmail: '',
          customerAddress: '',
          productName: '',
          quantity: 1,
          unitPrice: 0,
          orderSource: 'Manual'
        });

        // Clear form errors
        setFormErrors({
          customerName: '',
          customerPhone: '',
          customerEmail: '',
          productName: ''
        });

        // Refresh total orders count
        await loadTotalOrders();

        // Show success message after modal is closed
        setTimeout(() => {
          alert(`Order added successfully!\n\nOrder ID: ${formattedOrder.orderId}\nCustomer: ${formattedOrder.customerName}\nProduct: ${newOrder.productName}\nTotal: ${formatCurrency(formattedOrder.amount)}`);
        }, 100);
      } else {
        const errorData = await response.json();
        if (response.status === 401) {
          alert('Session expired. Please log in again.');
          window.location.href = '/login';
        } else {
          alert(`Failed to add order: ${errorData.message || 'Unknown error'}`);
        }
      }
    } catch (error) {
      alert('Failed to add order: Network error');
    }
  };





  if (loading) {
    return (
      <div className="p-4 sm:p-6 md:p-8 min-h-screen bg-gray-100 dark:bg-gray-900 text-gray-900 dark:text-white">
        <h1 className="text-2xl sm:text-3xl font-bold mb-6 text-gray-900 dark:text-white">Orders</h1>
        <div className="flex justify-center items-center h-64">
          <div className="text-lg">Loading orders...</div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 md:p-8 min-h-screen bg-light-pink dark:bg-gray-900 text-gray-900 dark:text-white">
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white">Orders</h1>
        <div className="bg-light-pink-100 dark:bg-gray-800 p-4 rounded-lg shadow-md">
          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400">Total Orders</h3>
          <p className="text-2xl font-bold text-blue-600 dark:text-blue-400">
            {totalOrders.toLocaleString()}
          </p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row justify-end items-center mb-6 space-y-4 sm:space-y-0 sm:space-x-4">
        
        <input
          type="text"
          placeholder="Search by customer, customer ID, or order ID..."
          className="p-2 border border-gray-300 dark:border-gray-700 rounded-md w-full sm:w-auto bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />
        <div className="flex space-x-2 w-full sm:w-auto">
          <select
            className="p-2 border border-gray-300 dark:border-gray-700 rounded-md bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
            value={filterType}
            onChange={(e) => setFilterType(e.target.value as 'all' | 'pending' | 'assigned' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled')}
          >
            <option value="all">All Statuses</option>
            <option value="pending">Pending</option>
            <option value="assigned">Assigned</option>
            <option value="confirmed">Confirmed</option>
            <option value="shipped">Shipped</option>
            <option value="delivered">Delivered</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <select
            className="p-2 border border-gray-300 dark:border-gray-700 rounded-md bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as keyof Order)}
          >
            <option value="orderId">Sort by Order ID</option>
            <option value="date">Sort by Date</option>
            <option value="amount">Sort by Amount</option>
            <option value="status">Sort by Status</option>
          </select>
          <button
            onClick={() => setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')}
            className="p-2 bg-blue-500 text-white rounded-md hover:bg-blue-600 transition-colors"
          >
            {sortOrder === 'asc' ? 'Asc' : 'Desc'}
          </button>
        </div>
      </div>

      {userRole === 'admin' && (
        <div className="mb-6">
          <button
            onClick={() => setShowAddOrderModal(true)}
            className="p-2 bg-blue-500 text-white rounded-md hover:bg-blue-600 transition-colors w-full mt-4"
          >
            Add Order Manually
          </button>
          <div className="flex items-center space-x-4 mt-4">
            <FileUpload onFileUpload={handleFileUpload} buttonLabel="Upload CSV" />
            <div className="flex items-center">
              <h3 className="text-sm font-semibold text-blue-800 dark:text-blue-200 mr-2">CSV Upload Format:</h3>
              <div className="relative group">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="1.5" stroke="currentColor" className="w-4 h-4 text-blue-600 dark:text-blue-300 cursor-pointer">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
                </svg>
                <div className="absolute left-1/2 transform -translate-x-1/2 top-full mt-2 w-64 p-3 rounded-lg shadow-lg bg-gray-800 text-white text-xs opacity-0 group-hover:opacity-100 transition-opacity duration-300 z-10">
                  <p className="mb-1">Your CSV file should include these columns (in any order):</p>
                  <p className="font-mono">customer_name, customer_phone, customer_email, customer_address, product_name, quantity, unit_price, order_source</p>
                  <p className="mt-2"><strong>Example:</strong> John Doe, +1234567890, john@email.com, 123 Main St, Product A, 2, 25.50</p>
                  <p className="mt-1"><strong>Note:</strong> You can also use spaces in column names like "Customer Name" instead of "customer_name"</p>
                  <div className="absolute bottom-full left-1/2 transform -translate-x-1/2 w-3 h-3 bg-gray-800 rotate-45"></div>
                </div>
              </div>
            </div>
            <DownloadDropdown
              onDownloadCSV={handleDownloadCSV}
              onDownloadExcel={handleDownloadExcel}
              onDownloadPDF={handleDownloadPDF}
            />
          </div>
        </div>
      )}

      <div className="overflow-x-auto bg-light-pink-100 dark:bg-gray-800 rounded-lg shadow">
        <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
          <thead className="bg-gray-50 dark:bg-gray-700">
            <tr>
              <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Order ID</th>
              <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Customer ID</th>
              <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Customer Name</th>
              <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Channel</th>
              <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Type</th>
              <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Order Status</th>
              <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Payment</th>
              <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Unit Price</th>
              <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Amount</th>
              <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Date</th>
              <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Actions</th>
            </tr>
          </thead>
          <tbody className="bg-light-pink-100 dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
            {sortedOrders.length === 0 ? (
              <tr>
                <td colSpan={11} className="px-6 py-4 text-center text-gray-500 dark:text-gray-400">
                  {(() => {
                    if (loading) return 'Loading orders...';
                    if (userRole === 'admin') return 'No orders found. Upload a CSV file or create orders manually.';
                    return 'No orders assigned to you yet. Contact your admin to assign orders.';
                  })()}
                </td>
              </tr>
            ) : (
              sortedOrders.map((order) => (
              <tr key={order.id}>
                <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900 dark:text-white">{order.orderId}</td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-300">{order.customerId}</td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-300">{order.customerName}</td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-300">{order.channel}</td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-300">{order.type}</td>
                <td className="px-6 py-4 whitespace-nowrap text-sm">
                  <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${
                    order.status === 'delivered' ? 'bg-green-100 text-green-800' :
                    order.status === 'shipped' ? 'bg-blue-100 text-blue-800' :
                    order.status === 'confirmed' ? 'bg-purple-100 text-purple-800' :
                    order.status === 'assigned' ? 'bg-indigo-100 text-indigo-800' :
                    order.status === 'pending' ? 'bg-yellow-100 text-yellow-800' :
                    'bg-red-100 text-red-800'
                  }`}>
                    {order.status}
                  </span>
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm">
                  <div className="flex flex-col space-y-1">
                    <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${
                      order.paymentStatus === 'paid' ? 'bg-green-100 text-green-800' :
                      order.paymentStatus === 'failed' ? 'bg-red-100 text-red-800' :
                      order.paymentStatus === 'refunded' ? 'bg-gray-100 text-gray-800' :
                      'bg-yellow-100 text-yellow-800'
                    }`}>
                      {order.paymentStatus || 'pending'}
                    </span>
                    <div className="flex space-x-1">
                      <button
                        onClick={() => handlePaymentClick(order, 'paid')}
                        disabled={order.paymentStatus === 'paid'}
                        className={`px-2 py-1 text-xs rounded ${
                          order.paymentStatus === 'paid' 
                            ? 'bg-gray-300 text-gray-500 cursor-not-allowed' 
                            : 'bg-green-500 text-white hover:bg-green-600'
                        }`}
                      >
                        Mark Paid
                      </button>
                      <button
                        onClick={() => handlePaymentClick(order, 'pending')}
                        disabled={order.paymentStatus === 'pending'}
                        className={`px-2 py-1 text-xs rounded ${
                          order.paymentStatus === 'pending' 
                            ? 'bg-gray-300 text-gray-500 cursor-not-allowed' 
                            : 'bg-yellow-500 text-white hover:bg-yellow-600'
                        }`}
                      >
                        Mark Pending
                      </button>
                    </div>
                  </div>
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-300">
                  {order.order_items && order.order_items.length > 0 ? (
                    <div className="space-y-1">
                      {order.order_items.map((item, index) => (
                        <div key={index} className="text-xs">
                          {formatCurrency(item.price_per_unit)} ({item.quantity}x)
                        </div>
                      ))}
                    </div>
                  ) : (
                    'N/A'
                  )}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-300">
                  {updatingOrderId === parseInt(order.id, 10) ? (
                    <div className="flex items-center">
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-500 mr-2"></div>
                      <span className="text-blue-500">Updating...</span>
                    </div>
                  ) : (
                    formatCurrency(order.amount)
                  )}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-300">{order.date}</td>
                <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                  {userRole === 'admin' ? (
                    <div className="flex space-x-2">
                      <select
                        value={order.status}
                        onChange={(e) => handleStatusUpdate(order.id, e.target.value)}
                        className="text-xs border border-gray-300 dark:border-gray-600 rounded px-1 py-1 bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                      >
                        <option value="pending">Pending</option>
                        <option value="assigned">Assigned</option>
                        <option value="confirmed">Confirmed</option>
                        <option value="shipped">Shipped</option>
                        <option value="delivered">Delivered</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                      <button
                        onClick={() => handleAssignOrder(order)}
                        disabled={order.status === 'confirmed' || !!order.user_id}
                        className={`text-xs ${
                          order.status === 'confirmed' || !!order.user_id
                            ? 'text-gray-400 cursor-not-allowed'
                            : 'text-green-600 hover:text-green-900 dark:text-green-400 dark:hover:text-green-200'
                        }`}
                      >
                        {order.status === 'confirmed' || !!order.user_id ? 'Assigned' : 'Assign'}
                      </button>
                    </div>
                  ) : (
                    <select
                      value={order.status}
                      onChange={(e) => handleStatusUpdate(order.id, e.target.value)}
                      className="text-sm border border-gray-300 dark:border-gray-600 rounded px-2 py-1 bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                    >
                      <option value="pending">Pending</option>
                      <option value="assigned">Assigned</option>
                      <option value="confirmed">Confirmed</option>
                      <option value="shipped">Shipped</option>
                      <option value="delivered">Delivered</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  )}
                </td>
              </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-6 text-gray-600 dark:text-gray-400">
        <h2 className="text-xl font-semibold mb-2">Additional Features Placeholder:</h2>
        <ul className="list-disc list-inside">
          <li>Detailed order view on click</li>
          <li>Pagination for large datasets</li>
        </ul>
      </div>

      {/* Assignment Modal */}
      {showAssignModal && selectedOrder && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white dark:bg-gray-800 p-6 rounded-lg shadow-lg max-w-md w-full mx-4">
            <h3 className="text-lg font-semibold mb-4 text-gray-900 dark:text-white">Assign Order #{selectedOrder.orderId}</h3>
            
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Assign to Employee:
                </label>
                <select
                  value={assignmentData.userId}
                  onChange={(e) => setAssignmentData({...assignmentData, userId: e.target.value})}
                  className="w-full p-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                >
                  <option value="">Select Employee</option>
                  {employees.map((employee: any) => (
                    <option key={employee.user_id} value={employee.user_id}>
                      {employee.username} ({employee.role})
                    </option>
                  ))}
                </select>
              </div>
              
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Delivery Notes:
                </label>
                <textarea
                  value={assignmentData.deliveryNotes}
                  onChange={(e) => setAssignmentData({...assignmentData, deliveryNotes: e.target.value})}
                  placeholder="Special instructions for delivery..."
                  className="w-full p-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  rows={3}
                />
              </div>
            </div>
            
            <div className="flex justify-end space-x-2 mt-6">
              <button
                onClick={() => setShowAssignModal(false)}
                className="px-4 py-2 bg-gray-500 text-white rounded hover:bg-gray-600"
              >
                Cancel
              </button>
              <button
                onClick={submitAssignment}
                disabled={!assignmentData.userId}
                className="px-4 py-2 bg-blue-500 text-white rounded hover:bg-blue-600 disabled:opacity-50"
              >
                Assign Order
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Order Modal */}
      {showAddOrderModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white dark:bg-gray-800 p-6 rounded-lg shadow-lg max-w-md w-full mx-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-semibold mb-4 text-gray-900 dark:text-white">Add New Order</h3>
            
            <div className="space-y-4">
              <input
                type="text"
                placeholder="Customer Name"
                name="customer_name"
                className={`w-full p-2 border rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white ${
                  formErrors.customerName ? 'border-red-500' : 'border-gray-300 dark:border-gray-600'
                }`}
                value={newOrder.customerName}
                onChange={(e) => setNewOrder({...newOrder, customerName: e.target.value})}
              />
              {formErrors.customerName && (
                <p className="text-red-500 text-sm mt-1">{formErrors.customerName}</p>
              )}
              <input
                type="tel"
                placeholder="Customer Phone"
                name="customer_phone"
                pattern="[6-9][0-9]{9}"
                title="Please enter a valid 10-digit Indian phone number"
                className={`w-full p-2 border rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white ${
                  formErrors.customerPhone ? 'border-red-500' : 'border-gray-300 dark:border-gray-600'
                }`}
                value={newOrder.customerPhone}
                onChange={(e) => handlePhoneChange(e.target.value)}
              />
              {formErrors.customerPhone && (
                <p className="text-red-500 text-sm mt-1">{formErrors.customerPhone}</p>
              )}
              <input
                type="email"
                placeholder="Customer Email"
                name="customer_email"
                className={`w-full p-2 border rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white ${
                  formErrors.customerEmail ? 'border-red-500' : 'border-gray-300 dark:border-gray-600'
                }`}
                value={newOrder.customerEmail}
                onChange={(e) => handleEmailChange(e.target.value)}
              />
              {formErrors.customerEmail && (
                <p className="text-red-500 text-sm mt-1">{formErrors.customerEmail}</p>
              )}
              <textarea
                placeholder="Customer Address"
                name="customer_address"
                className="w-full p-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                rows={2}
                value={newOrder.customerAddress}
                onChange={(e) => setNewOrder({...newOrder, customerAddress: e.target.value})}
              />
              <input
                type="text"
                placeholder="Product Name"
                name="product_name"
                className={`w-full p-2 border rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white ${
                  formErrors.productName ? 'border-red-500' : 'border-gray-300 dark:border-gray-600'
                }`}
                value={newOrder.productName}
                onChange={(e) => setNewOrder({...newOrder, productName: e.target.value})}
              />
              {formErrors.productName && (
                <p className="text-red-500 text-sm mt-1">{formErrors.productName}</p>
              )}
              <input
                type="number"
                placeholder="Quantity"
                name="quantity"
                min="1"
                className="w-full p-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                value={newOrder.quantity === 1 ? '' : newOrder.quantity}
                onChange={(e) => setNewOrder({...newOrder, quantity: parseInt(e.target.value) || 1})}
              />
              <input
                type="number"
                placeholder="Unit Price"
                name="unit_price"
                step="0.01"
                min="0"
                className="w-full p-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                value={newOrder.unitPrice === 0 ? '' : newOrder.unitPrice}
                onChange={(e) => setNewOrder({...newOrder, unitPrice: parseFloat(e.target.value) || 0})}
              />
              <select
                name="order_source"
                className="w-full p-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                value={newOrder.orderSource}
                onChange={(e) => setNewOrder({...newOrder, orderSource: e.target.value})}
              >
                <option value="Manual">Manual</option>
                <option value="Phone">Phone</option>
                <option value="Email">Email</option>
                <option value="Website">Website</option>
                <option value="WhatsApp">WhatsApp</option>
              </select>
            </div>
            
            <div className="flex justify-end space-x-2 mt-6">
              <button
                onClick={() => setShowAddOrderModal(false)}
                className="px-4 py-2 bg-gray-500 text-white rounded hover:bg-gray-600"
              >
                Cancel
              </button>
              <button
                onClick={handleAddOrder}
                disabled={!newOrder.customerName || !newOrder.productName}
                className="px-4 py-2 bg-blue-500 text-white rounded hover:bg-blue-600 disabled:opacity-50"
              >
                Add Order
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Payment Modal */}
      {showPaymentModal && selectedPaymentOrder && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white dark:bg-gray-800 p-6 rounded-lg shadow-lg max-w-md w-full mx-4">
            <h3 className="text-lg font-semibold mb-4 text-gray-900 dark:text-white">Update Unit Price & Mark as Paid - Order #{selectedPaymentOrder.orderId}</h3>
            
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Unit Price:
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={paymentData.pricePerUnit}
                  onChange={(e) => setPaymentData({...paymentData, pricePerUnit: parseFloat(e.target.value) || 0})}
                  className="w-full p-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  placeholder="Enter unit price"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Payment Method:
                </label>
                <select
                  value={paymentData.paymentMethod}
                  onChange={(e) => setPaymentData({...paymentData, paymentMethod: e.target.value})}
                  className="w-full p-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                >
                  <option value="cash">Cash</option>
                  <option value="card">Card</option>
                  <option value="upi">UPI</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cheque">Cheque</option>
                  <option value="other">Other</option>
                </select>
              </div>

              {/* Preview of new total amount */}
              {selectedPaymentOrder && paymentData.pricePerUnit > 0 && (
                <div className="bg-blue-50 dark:bg-blue-900/20 p-3 rounded-md border border-blue-200 dark:border-blue-800">
                  <div className="text-sm text-blue-800 dark:text-blue-200">
                    <strong>Preview:</strong>
                  </div>
                  <div className="text-sm text-blue-700 dark:text-blue-300">
                    Current Total: {formatCurrency(selectedPaymentOrder.amount)}
                  </div>
                  {(() => {
                    const totalQuantity = selectedPaymentOrder.order_items?.reduce((sum, item) => sum + item.quantity, 0) || 0;
                    const newTotal = totalQuantity * paymentData.pricePerUnit;
                    return (
                      <div className="text-sm font-semibold text-green-700 dark:text-green-300">
                        New Total: {formatCurrency(newTotal)}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
            
            <div className="flex justify-end space-x-2 mt-6">
              <button
                onClick={() => setShowPaymentModal(false)}
                className="px-4 py-2 bg-gray-500 text-white rounded hover:bg-gray-600"
              >
                Cancel
              </button>
              <button
                onClick={submitPayment}
                disabled={paymentData.pricePerUnit <= 0 || isUpdatingPayment}
                className="px-4 py-2 bg-green-500 text-white rounded hover:bg-green-600 disabled:opacity-50"
              >
                {isUpdatingPayment ? 'Updating...' : 'Mark as Paid & Update Price'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

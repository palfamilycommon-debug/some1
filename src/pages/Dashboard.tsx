import { useState, useEffect, useMemo, useCallback, memo } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, BarChart, Bar } from 'recharts';
import { formatCurrency } from '../utils/currency';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';

interface ChartData {
  name: string;
  sales: number;
  revenue: number;
  channel?: string;
}

interface DashboardMetrics {
  todayOrders: number;
  todayRevenue: number;
  pendingOrders: number;
  lowStockProducts: number;
  totalOrders: number;
  totalRevenue: number;
  totalProducts: number;
  totalStock: number;
}

const Dashboard = memo(() => {
  const [chartData, setChartData] = useState<ChartData[]>([]);
  const [metrics, setMetrics] = useState<DashboardMetrics>({
    todayOrders: 0,
    todayRevenue: 0,
    pendingOrders: 0,
    lowStockProducts: 0,
    totalOrders: 0,
    totalRevenue: 0,
    totalProducts: 0,
    totalStock: 0
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedChannel] = useState('All');
  const { isDarkMode } = useTheme();
  const { user } = useAuth();

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadDashboardData();
    setRefreshing(false);
  };

  const loadDashboardData = useCallback(async () => {
    try {
      // Load dashboard metrics from the dedicated dashboard endpoint
      const dashboardResponse = await fetch('/api/reports/dashboard', {
        credentials: 'include',
        headers: {
          'Cache-Control': 'no-cache',
          'Pragma': 'no-cache'
        }
      });

      if (dashboardResponse.ok) {
        const dashboardData = await dashboardResponse.json();

        // Set metrics from the dashboard API response
        setMetrics({
          todayOrders: dashboardData.todayOrders || 0,
          todayRevenue: dashboardData.todayRevenue || 0,
          pendingOrders: dashboardData.pendingOrders || 0,
          lowStockProducts: dashboardData.lowStockProducts || 0,
          totalOrders: dashboardData.totalOrders || 0,
          totalRevenue: dashboardData.totalRevenue || 0,
          totalProducts: dashboardData.totalProducts || 0,
          totalStock: dashboardData.totalStock || 0
        });

        // Format chart data from monthly revenue data
        if (dashboardData.monthlyRevenue && Array.isArray(dashboardData.monthlyRevenue)) {
          const formattedData = dashboardData.monthlyRevenue.map((item: any) => ({
            name: new Date(item.month).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
            sales: item.orders || 0,
            revenue: item.revenue || 0,
            channel: 'All'
          }));
          setChartData(formattedData);
        } else {
          // Load monthly chart data as fallback if dashboard endpoint doesn't provide it
          await loadMonthlyData();
        }
      } else {
        // Fallback: try to get basic data from orders endpoint
        await loadFallbackData();
        // Also try to load monthly data
        await loadMonthlyData();
      }

    } catch (error) {
      // Try fallback data loading
      await loadMonthlyData();
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user]);

  const loadFallbackData = async () => {
    try {
      // Load basic orders data as fallback
      const ordersResponse = await fetch('/api/orders', {
        credentials: 'include',
        headers: {
          'Cache-Control': 'no-cache',
          'Pragma': 'no-cache'
        }
      });

      const inventoryResponse = await fetch('/api/inventory?limit=1000', {
        credentials: 'include',
        headers: {
          'Cache-Control': 'no-cache',
          'Pragma': 'no-cache'
        }
      });

      if (ordersResponse.ok) {
        const ordersData = await ordersResponse.json();
        const orders = ordersData.orders || [];

        const today = new Date().toISOString().split('T')[0];
        const todayOrders = orders.filter((order: any) =>
          order.order_date?.startsWith(today) || order.created_at?.startsWith(today)
        );
        const pendingOrders = orders.filter((order: any) => order.status === 'pending');

        const totalRevenue = orders.reduce((sum: number, order: any) =>
          sum + (parseFloat(order.total_amount) || parseFloat(order.display_amount) || 0), 0
        );
        const todayRevenue = todayOrders.reduce((sum: number, order: any) =>
          sum + (parseFloat(order.total_amount) || parseFloat(order.display_amount) || 0), 0
        );

        let lowStockCount = 0;
        let totalProducts = 0;
        let totalStock = 0;

        if (inventoryResponse.ok) {
          const inventoryData = await inventoryResponse.json();
          const products = inventoryData.products || [];
          totalProducts = products.length;
          totalStock = products.reduce((sum: number, product: any) => sum + (product.quantity_available || 0), 0);
          lowStockCount = products.filter((product: any) => 
            product.quantity_available <= product.reorder_level
          ).length;
        }

        setMetrics({
          todayOrders: todayOrders.length,
          todayRevenue,
          pendingOrders: pendingOrders.length,
          lowStockProducts: lowStockCount,
          totalOrders: orders.length,
          totalRevenue,
          totalProducts,
          totalStock
        });
      }
    } catch (error) {
      // Silent error handling for fallback
    }
  };

  const loadMonthlyData = async () => {
    try {
      // Load monthly reports data for charts
      const reportsResponse = await fetch('/api/reports?type=monthly', {
        credentials: 'include',
        headers: {
          'Cache-Control': 'no-cache',
          'Pragma': 'no-cache'
        }
      });

      if (reportsResponse.ok) {
        const reportsData = await reportsResponse.json();
        if (reportsData.data && Array.isArray(reportsData.data)) {
          const formattedData = reportsData.data.map((item: any) => ({
            name: item.date || item.period_label || 'Unknown',
            sales: item.sales || item.orders || 0,
            revenue: item.revenue || 0,
            channel: 'All'
          }));
          setChartData(formattedData);
        }
      }
    } catch (error) {
      // Silent error handling for monthly data
    }
  };

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  const filteredData = useMemo(() => {
    return selectedChannel === 'All'
      ? chartData
      : chartData.filter(data => data.channel === selectedChannel);
  }, [selectedChannel, chartData]);

  return (
    <div className={`p-4 sm:p-6 md:p-8 min-h-screen ${isDarkMode ? 'bg-gray-900 text-white' : 'bg-light-pink text-gray-900'}`}>
      <div className="flex flex-col sm:flex-row justify-between items-center mb-6 sm:mb-8">
        <h1 className="text-2xl sm:text-3xl font-bold mb-4 sm:mb-0 text-gray-900 dark:text-white">Dashboard</h1>
        <button
          onClick={handleRefresh}
          disabled={refreshing}
          className="px-4 py-2 bg-blue-500 text-white rounded-md hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {refreshing ? 'Refreshing...' : '🔄 Refresh'}
        </button>
      </div>

      {/* Dashboard Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-6 mb-8">
        <div className="bg-light-pink-100 dark:bg-gray-800 p-6 rounded-lg shadow-md">
          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400">Today's Orders</h3>
          <p className="text-2xl font-bold text-blue-600 dark:text-blue-400">
            {loading ? (
              <span className="animate-pulse">...</span>
            ) : (
              metrics.todayOrders.toLocaleString()
            )}
          </p>
        </div>
        <div className="bg-light-pink-100 dark:bg-gray-800 p-6 rounded-lg shadow-md">
          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400">Today's Revenue</h3>
          <p className="text-2xl font-bold text-green-600 dark:text-green-400">
            {loading ? (
              <span className="animate-pulse">...</span>
            ) : (
              formatCurrency(metrics.todayRevenue)
            )}
          </p>
        </div>
        <div className="bg-light-pink-100 dark:bg-gray-800 p-6 rounded-lg shadow-md">
          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400">Pending Orders</h3>
          <p className="text-2xl font-bold text-yellow-600 dark:text-yellow-400">
            {loading ? (
              <span className="animate-pulse">...</span>
            ) : (
              metrics.pendingOrders.toLocaleString()
            )}
          </p>
        </div>
        <div className="bg-light-pink-100 dark:bg-gray-800 p-6 rounded-lg shadow-md">
          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400">Low Stock Items</h3>
          <p className="text-2xl font-bold text-red-600 dark:text-red-400">
            {loading ? (
              <span className="animate-pulse">...</span>
            ) : (
              metrics.lowStockProducts.toLocaleString()
            )}
          </p>
        </div>
        <div className="bg-light-pink-100 dark:bg-gray-800 p-6 rounded-lg shadow-md">
          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400">Total Products</h3>
          <p className="text-2xl font-bold text-purple-600 dark:text-purple-400">
            {loading ? (
              <span className="animate-pulse">...</span>
            ) : (
              metrics.totalProducts.toLocaleString()
            )}
          </p>
        </div>
        <div className="bg-light-pink-100 dark:bg-gray-800 p-6 rounded-lg shadow-md">
          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400">Total Stock</h3>
          <p className="text-2xl font-bold text-indigo-600 dark:text-indigo-400">
            {loading ? (
              <span className="animate-pulse">...</span>
            ) : (
              metrics.totalStock.toLocaleString()
            )}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 gap-6 sm:gap-8">
        <div className="bg-light-pink-100 dark:bg-gray-800 p-4 sm:p-6 rounded-lg shadow-md">
          <h2 className="text-lg sm:text-xl font-semibold mb-4">Monthly Sales Performance</h2>
          {loading ? (
            <div className="flex justify-center items-center h-64">
              <div className="text-lg">Loading chart data...</div>
            </div>
          ) : filteredData.length === 0 ? (
            <div className="flex justify-center items-center h-64">
              <div className="text-lg text-gray-500">No sales data available</div>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={filteredData}>
                <CartesianGrid strokeDasharray="3 3" stroke={isDarkMode ? '#4B5563' : '#E5E7EB'} />
                <XAxis dataKey="name" stroke={isDarkMode ? '#D1D5DB' : '#4B5563'} />
                <YAxis stroke={isDarkMode ? '#D1D5DB' : '#4B5563'} />
                <Tooltip 
                  contentStyle={{ backgroundColor: isDarkMode ? '#374151' : '#FFFFFF', border: 'none' }} 
                  itemStyle={{ color: isDarkMode ? '#FFFFFF' : '#1F2937' }}
                />
                <Legend />
                <Line type="monotone" dataKey="sales" stroke={isDarkMode ? '#818CF8' : '#8884d8'} activeDot={{ r: 8 }} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>

        <div className="bg-light-pink-100 dark:bg-gray-800 p-4 sm:p-6 rounded-lg shadow-md">
          <h2 className="text-lg sm:text-xl font-semibold mb-4">Monthly Revenue Breakdown</h2>
          {loading ? (
            <div className="flex justify-center items-center h-64">
              <div className="text-lg">Loading chart data...</div>
            </div>
          ) : filteredData.length === 0 ? (
            <div className="flex justify-center items-center h-64">
              <div className="text-lg text-gray-500">No revenue data available</div>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={filteredData}>
                <CartesianGrid strokeDasharray="3 3" stroke={isDarkMode ? '#4B5563' : '#E5E7EB'} />
                <XAxis dataKey="name" stroke={isDarkMode ? '#D1D5DB' : '#4B5563'} />
                <YAxis stroke={isDarkMode ? '#D1D5DB' : '#4B5563'} />
                <Tooltip 
                  contentStyle={{ backgroundColor: isDarkMode ? '#374151' : '#FFFFFF', border: 'none' }} 
                  itemStyle={{ color: isDarkMode ? '#FFFFFF' : '#1F2937' }}
                  formatter={(value: number) => [formatCurrency(value), 'Revenue']}
                />
                <Legend />
                <Bar dataKey="revenue" fill={isDarkMode ? '#34D399' : '#82ca9d'} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  );
});

export default Dashboard;
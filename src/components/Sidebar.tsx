import React, { useMemo, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { Moon, Sun, LayoutDashboard, ShoppingCart, Package, BarChart, FileText, Settings, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

const Sidebar: React.FC = () => {
  const { user, logout } = useAuth();
  const { isDarkMode, toggleDarkMode } = useTheme();
  const [isOpen, setIsOpen] = useState(false); // State to manage sidebar open/close
  const [location] = useLocation(); // Get current location

  const isAdmin = useMemo(() => user?.role === 'admin', [user?.role]);

  const handleLogout = async () => {
    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        credentials: 'include'
      });

      if (response.ok) {
        logout(); // Call the AuthContext logout to clear local state
      } else {
        // If backend logout fails, still clear local state
        logout();
      }
    } catch (error) {
      // If network error, still clear local state
      logout();
    }
  };

  if (!user) {
    return null; // Don't render sidebar if user is not logged in
  }

  const getLinkClass = (path: string) => {
    const baseClasses = "flex items-center py-2.5 px-4 rounded transition duration-200 hover:bg-gray-700";
    return location === path ? `${baseClasses} bg-gray-700` : baseClasses;
  };

  return (
    <div
      className={`h-screen flex-shrink-0 transition-all duration-300 ease-in-out ${isOpen ? 'w-64' : 'w-20'}\
       bg-gray-800 dark:bg-gray-900 text-white p-4 space-y-4 overflow-hidden`}
      onMouseEnter={() => setIsOpen(true)}
      onMouseLeave={() => setIsOpen(false)}
    >
      <h2 className={`text-2xl font-bold mb-6 ${!isOpen && 'hidden'}`}>{isAdmin ? 'Merchant Portal' : 'User Portal'}</h2>
      <nav>
        <ul>
          {isAdmin ? (
            // Admin Navigation
            <>
              <li>
                <Link href="/dashboard" className={getLinkClass("/dashboard")}>
                  <LayoutDashboard size={20} />
                  <span className={`ml-2 ${!isOpen && 'hidden'}`}>Dashboard</span>
                </Link>
              </li>
              <li>
                <Link href="/orders" className={getLinkClass("/orders")}>
                  <ShoppingCart size={20} />
                  <span className={`ml-2 ${!isOpen && 'hidden'}`}>Orders</span>
                </Link>
              </li>
              <li>
                <Link href="/inventory" className={getLinkClass("/inventory")}>
                  <Package size={20} />
                  <span className={`ml-2 ${!isOpen && 'hidden'}`}>Inventory</span>
                </Link>
              </li>
              <li>
                <Link href="/reports" className={getLinkClass("/reports")}>
                  <BarChart size={20} />
                  <span className={`ml-2 ${!isOpen && 'hidden'}`}>Reports</span>
                </Link>
              </li>
              <li>
                <Link href="/invoices" className={getLinkClass("/invoices")}>
                  <FileText size={20} />
                  <span className={`ml-2 ${!isOpen && 'hidden'}`}>Invoices</span>
                </Link>
              </li>
              <li>
                <Link href="/settings" className={getLinkClass("/settings")}>
                  <Settings size={20} />
                  <span className={`ml-2 ${!isOpen && 'hidden'}`}>Settings</span>
                </Link>
              </li>
            </>
          ) : (
            // User Navigation (Limited Access)
            <>
              <li>
                <Link href="/employee-dashboard" className={getLinkClass("/employee-dashboard")}>
                  <LayoutDashboard size={20} />
                  <span className={`ml-2 ${!isOpen && 'hidden'}`}>Dashboard</span>
                </Link>
              </li>
              <li>
                <Link href="/employee-orders" className={getLinkClass("/employee-orders")}>
                  <ShoppingCart size={20} />
                  <span className={`ml-2 ${!isOpen && 'hidden'}`}>Orders</span>
                </Link>
              </li>
              <li>
                <Link href="/employee-inventory" className={getLinkClass("/employee-inventory")}>
                  <Package size={20} />
                  <span className={`ml-2 ${!isOpen && 'hidden'}`}>Inventory</span>
                </Link>
              </li>
              <li>
                <Link href="/settings" className={getLinkClass("/settings")}>
                  <Settings size={20} />
                  <span className={`ml-2 ${!isOpen && 'hidden'}`}>Settings</span>
                </Link>
              </li>
            </>
          )}
        </ul>
      </nav>
      
      {/* Dark Mode Toggle and Logout */}
      <div className="mt-auto pt-4 border-t border-gray-700 space-y-2">
        <button
          onClick={toggleDarkMode}
          className="w-full flex items-center justify-center py-2 px-4 rounded transition duration-200 hover:bg-gray-700 dark:hover:bg-gray-800"
        >
          {isDarkMode ? <Sun size={20} /> : <Moon size={20} />}
          <span className={`ml-2 ${!isOpen && 'hidden'}`}>{isDarkMode ? 'Light Mode' : 'Dark Mode'}</span>
        </button>
        <button
          onClick={handleLogout}
          className="w-full flex items-center justify-center py-2 px-4 bg-red-600 hover:bg-red-700 rounded transition duration-200"
        >
          <Users size={20} />
          <span className="ml-2">Logout</span>
        </button>
      </div>
    </div>
  );
};

export default Sidebar;
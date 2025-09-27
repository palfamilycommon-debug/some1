import React, { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react';
import { io, Socket } from 'socket.io-client';

interface WebSocketContextType {
  isConnected: boolean;
  lastMessage: string | null;
  sendMessage: (message: string) => void;
}

const WebSocketContext = createContext<WebSocketContextType | undefined>(undefined);

interface WebSocketProviderProps {
  children: ReactNode;
  url: string;
}

export const WebSocketProvider: React.FC<WebSocketProviderProps> = ({ children, url }) => {
  const [isConnected, setIsConnected] = useState(false);
  const [lastMessage, setLastMessage] = useState<string | null>(null);
  const socket = useRef<Socket | null>(null);

  useEffect(() => {
    // Initialize Socket.IO connection
    socket.current = io(url, {
      transports: ['websocket', 'polling'],
      upgrade: true,
      rememberUpgrade: true,
      timeout: 5000, // 5 second timeout
      forceNew: true // Force a new connection
    });

    socket.current.on('connect', () => {
      console.log('Socket.IO connected successfully');
      setIsConnected(true);
    });

    socket.current.on('disconnect', (reason) => {
      console.log('Socket.IO disconnected:', reason);
      setIsConnected(false);
    });

    socket.current.on('connect_error', (error) => {
      console.error('Socket.IO connection error:', error);
      setIsConnected(false);
    });

    socket.current.on('reconnect', (attemptNumber) => {
      console.log('Socket.IO reconnected after', attemptNumber, 'attempts');
      setIsConnected(true);
    });

    socket.current.on('reconnect_error', (error) => {
      console.error('Socket.IO reconnection failed:', error);
    });

    socket.current.on('welcome', (data) => {
      console.log('Welcome message from server:', data);
    });

    // Listen for any message events
    socket.current.onAny((eventName, ...args) => {
      console.log('Socket.IO message received:', eventName, args);
      if (eventName !== 'connect' && eventName !== 'disconnect' && eventName !== 'connect_error') {
        setLastMessage(JSON.stringify({ event: eventName, data: args }));
      }
    });

    return () => {
      socket.current?.disconnect();
    };
  }, [url]);

  const sendMessage = (message: string) => {
    if (socket.current && socket.current.connected) {
      try {
        const parsedMessage = JSON.parse(message);
        socket.current.emit(parsedMessage.event || 'message', parsedMessage.data || parsedMessage);
      } catch (error) {
        // If it's not JSON, send as a plain message
        socket.current.emit('message', message);
      }
    } else {
      console.warn('Socket.IO not connected. Message not sent:', message);
    }
  };

  return (
    <WebSocketContext.Provider value={{ isConnected, lastMessage, sendMessage }}>
      {children}
    </WebSocketContext.Provider>
  );
};

export const useWebSocket = () => {
  const context = useContext(WebSocketContext);
  if (context === undefined) {
    throw new Error('useWebSocket must be used within a WebSocketProvider');
  }
  return context;
};
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { SocketProvider } from './realtime';
import { AuthProvider } from './store';
import { ToastProvider } from './toast';
import './styles/base.css';
import './styles/components.css';
import './styles/app.css';

// iOS Safari ignores `user-scalable=no` in the viewport meta tag. Blocking the
// WebKit gesture events keeps the app at the device scale there as well.
for (const eventName of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(eventName, (event) => event.preventDefault(), { passive: false });
}

// PWA: кэш для офлайна. В APK страница открывается с file://, там сервис-воркер
// не нужен и не работает; на http:// по локальной сети браузер его тоже не
// зарегистрирует — нужен https или localhost.
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* офлайн-режим просто не включится */
    });
  });
}

const container = document.getElementById('root');
if (!container) throw new Error('Не найден корневой элемент #root');

createRoot(container).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <SocketProvider>
            <App />
          </SocketProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);

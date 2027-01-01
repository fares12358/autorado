import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import './index.css';
import App from './App.jsx';
import { startUpdates } from './lib/updates.js';

startUpdates();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
      <Toaster position="top-right" toastOptions={{ style: { background: 'var(--color-card)', color: 'var(--color-tx)', border: '1px solid var(--color-line)' } }} />
    </BrowserRouter>
  </StrictMode>,
);

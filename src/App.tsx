import React from 'react';
import { ToastProvider } from './components/common/ToastContext';
import { StudioApp } from './components/StudioApp';

export function App() {
  return (
    <ToastProvider>
      <StudioApp />
    </ToastProvider>
  );
}

export default App;

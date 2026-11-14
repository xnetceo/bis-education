// ============================================================================
// BIS Staff — Universal Modal Hook
// ============================================================================

import { createContext, useContext, useState, useCallback } from 'react';

const ModalContext = createContext(null);

export function ModalProvider({ children }) {
  const [modals, setModals] = useState([]);

  const openModal = useCallback((config) => {
    // config = { id, title, content (React element), size, onClose }
    const id = config.id || 'modal-' + Date.now();
    setModals(prev => [...prev.filter(m => m.id !== id), { ...config, id, isOpen: true }]);
    return id;
  }, []);

  const closeModal = useCallback((id) => {
    if (id) {
      setModals(prev => prev.filter(m => m.id !== id));
    } else {
      // Oxirgi modalni yopish
      setModals(prev => prev.slice(0, -1));
    }
  }, []);

  const closeAllModals = useCallback(() => {
    setModals([]);
  }, []);

  return (
    <ModalContext.Provider value={{ modals, openModal, closeModal, closeAllModals }}>
      {children}
    </ModalContext.Provider>
  );
}

export function useModal() {
  const context = useContext(ModalContext);
  if (!context) {
    throw new Error('useModal must be used within a ModalProvider');
  }
  return context;
}

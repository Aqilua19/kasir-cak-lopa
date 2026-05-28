import React from 'react';
import { 
  collection, 
  onSnapshot, 
  updateDoc, 
  deleteDoc, 
  doc, 
  setDoc,
  query,
  orderBy,
  getDoc
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { Product, Transaction } from '../types';

interface FirebaseContextType {
  loading: boolean;
  products: Product[];
  materials: any[];
  transactions: Transaction[];
  profile: any;
  updateProfile: (data: any) => Promise<void>;
  addProduct: (product: Product) => Promise<void>;
  addMaterial: (material: any) => Promise<void>;
  deleteProduct: (id: string) => Promise<void>;
  deleteMaterial: (id: string) => Promise<void>;
  updateStock: (id: string, stock: number) => Promise<void>;
  createTransaction: (tx: Transaction & { cartItems: any[] }) => Promise<void>;
}

const FirebaseContext = React.createContext<FirebaseContextType | null>(null);

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = React.useState(true);
  const [products, setProducts] = React.useState<Product[]>([]);
  const [materials, setMaterials] = React.useState<any[]>([]);
  const [transactions, setTransactions] = React.useState<Transaction[]>([]);
  const [profile, setProfile] = React.useState<any>(null);

  // Sync Data (Always sync in background)
  React.useEffect(() => {
    const q = query(collection(db, 'products'), orderBy('name'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => {
        const d = doc.data();
        return {
          id: doc.id,
          ...d
        } as Product;
      });
      setProducts(data);
      setLoading(false);
    }, (err) => console.warn("Sync products error:", err));
    return unsubscribe;
  }, []);

  React.useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, 'materials'), (snapshot) => {
      const data = snapshot.docs.map(doc => {
        const d = doc.data();
        return {
          id: doc.id,
          ...d
        };
      });
      setMaterials(data);
    }, (err) => console.warn("Sync materials error:", err));
    return unsubscribe;
  }, []);

  React.useEffect(() => {
    const q = query(collection(db, 'transactions'), orderBy('date', 'desc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => {
        const d = doc.data();
        return {
          id: doc.id,
          ...d
        } as Transaction;
      });
      setTransactions(data);
    }, (err) => console.warn("Sync transactions error:", err));
    return unsubscribe;
  }, []);

  React.useEffect(() => {
    const unsubscribe = onSnapshot(doc(db, 'settings', 'profile'), (snapshot) => {
      if (snapshot.exists()) {
        setProfile(snapshot.data());
      }
    }, (err) => console.warn("Sync profile error:", err));
    return unsubscribe;
  }, []);

  const addProduct = async (product: Product) => {
    try {
      await setDoc(doc(db, 'products', product.id), product);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `products/${product.id}`);
    }
  };

  const addMaterial = async (material: any) => {
    try {
      await setDoc(doc(db, 'materials', material.id), material);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `materials/${material.id}`);
    }
  };

  const deleteProduct = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'products', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `products/${id}`);
    }
  };

  const deleteMaterial = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'materials', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `materials/${id}`);
    }
  };

  const updateStock = async (id: string, stock: number) => {
    try {
      await updateDoc(doc(db, 'products', id), { stock });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `products/${id}`);
    }
  };

  const createTransaction = async (tx: Transaction & { cartItems: any[] }) => {
    try {
      // Fix: strip '#' prefix from tx.id if it exists to prevent browser URL-fragment routing issues in Firestore SDK
      const safeTxId = tx.id.startsWith('#') ? tx.id.substring(1) : tx.id;
      
      // Let's copy tx and update its ID to have no '#' prefix
      const dbTx = { ...tx, id: safeTxId };

      console.log("[FirebaseContext] Initiating non-blocking write to Firestore for safe ID:", safeTxId);
      
      // Perform setDoc asynchronously in background (do not await)
      setDoc(doc(db, 'transactions', safeTxId), dbTx)
        .then(() => {
          console.log("[FirebaseContext] Transaction saved successfully to Firestore in background.");
        })
        .catch(dbErr => {
          console.error("[FirebaseContext Warning] setDoc failed in background:", dbErr);
        });
      
      // Batch stock updates using locally synced products state to ensure offline resilience and fast response time
      if (tx.cartItems && Array.isArray(tx.cartItems)) {
        for (const item of tx.cartItems) {
          if (item && item.id) {
            try {
              const product = products.find(p => p.id === item.id);
              if (product) {
                const currentStock = product.stock || 0;
                const newQuantity = item.quantity || 0;
                const newStock = Math.max(0, currentStock - newQuantity);
                const productRef = doc(db, 'products', item.id);
                
                // Perform updateDoc asynchronously in background (do not await)
                updateDoc(productRef, { stock: newStock })
                  .then(() => {
                    console.log(`[FirebaseContext] Updated stock for product ${item.id} to ${newStock} in background.`);
                  })
                  .catch(stockErr => {
                    console.error(`[FirebaseContext Warning] Stock update failed for product ${item.id}:`, stockErr);
                  });
              } else {
                console.warn(`[FirebaseContext] Product with ID ${item.id} not found locally in products state, skipping stock update.`);
              }
            } catch (stockErr) {
              console.error(`[FirebaseContext Warning] Stock update failed for product ${item.id}:`, stockErr);
            }
          } else {
            console.error("[FirebaseContext Warning] Cart item is missing an ID:", item);
          }
        }
      }
    } catch (err) {
      console.error("[FirebaseContext Error] Failed during createTransaction routine:", err);
    }
  };

  const updateProfile = async (data: any) => {
    try {
      await setDoc(doc(db, 'settings', 'profile'), data);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/profile');
    }
  };

  return (
    <FirebaseContext.Provider value={{
      loading,
      products, materials, transactions, profile,
      updateProfile, addProduct, addMaterial,
      deleteProduct, deleteMaterial, updateStock, createTransaction
    }}>
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebase() {
  const context = React.useContext(FirebaseContext);
  if (!context) throw new Error('useFirebase must be used within FirebaseProvider');
  return context;
}

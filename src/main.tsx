import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {AuthBridgeScreen} from './components/AuthBridgeScreen.tsx';
import './index.css';

const isElectronAuthBridge =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('ideal_auth_bridge') === '1';

createRoot(document.getElementById('root')!).render(
  isElectronAuthBridge ? <AuthBridgeScreen /> : <App />
);

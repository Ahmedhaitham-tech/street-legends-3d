import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './styles.css';
import { initPwa } from './ui/pwa';

initPwa();

createRoot(document.getElementById('root')!).render(<App />);

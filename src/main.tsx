import { createRoot } from 'react-dom/client';
import './styles.css';
import App from './App';
import { adoptUrlToken } from './auth';

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('#root element not found');

/* Sign-in from a `?token=` link, before React mounts: App reads the session in its
   first render to choose between the login screen and the dashboard, so a token
   adopted any later would arrive after that decision was already made. */
adoptUrlToken();

createRoot(rootEl).render(<App />);
